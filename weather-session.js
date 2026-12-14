/** Foreground Adaptive75 refresh, called by the manual and post-send controls.
 * No background location, habitual bank, or implicit valid dynamic eviction. Storage is opt-in;
 * a persisted inventory is only a hypothesis until the receiver confirms it. */
import {acquirePrivateBatchedForecast} from './batched-weather.js';
import {guardedWeatherFetch} from './weather-network.js';
import {decodeH2,encodeH2,sameH2Bytes as same,h2Expiry} from './forecast-h2.js';
import {planH2Banks} from './forecast-banks.js';
const RETIRED_KEY='clioplay.weather.session.v1';
const H2_KEY='clioplay.weather.session.v3', H2_MEMO_VERSION=3;
function removeMemos(storage,includeCurrent=false){
 // Try each key independently: an error removing a retired key must not
 // prevent an attempted removal of the current consent-controlled memo.
 for(const key of includeCurrent?[RETIRED_KEY,H2_KEY]:[RETIRED_KEY]){
  try{storage?.removeItem(key);}catch{/* No claim of physical erasure. */}
 }
}
const toHex=b=>Array.from(b,v=>v.toString(16).padStart(2,'0')).join('');
function validDynamic(b){const rows=decodeH2(b);if(rows.some(r=>r[24]!==1))throw Error('Habitual forecast disabled');return rows;}
function fromHex(s){if(typeof s!=='string'||s.length<32||s.length>2976||s.length%2||!/^[0-9a-f]+$/.test(s))throw Error('Invalid forecast memo');const b=Uint8Array.from({length:s.length/2},(_,i)=>parseInt(s.slice(2*i,2*i+2),16));validDynamic(b);return b;}
export class WeatherSession {
 constructor({transport,storage=null,isAllowed=()=>false,isStorageAllowed=()=>false,isOnlineAllowed=()=>false,now=()=>Math.floor(Date.now()/1000),fetcher=guardedWeatherFetch}={}){
  if(!transport)throw Error('Transport required');Object.assign(this,{transport,storage,isAllowed,isStorageAllowed,isOnlineAllowed,now,fetcher});removeMemos(storage);this.evidence=null;this.expected=[];this.loaded=false;this.busy=false;
 }
 allowed(){return this.isAllowed()===true;}
 forget(){this.evidence=null;this.expected=[];this.loaded=true;removeMemos(this.storage,true);}
 load(){removeMemos(this.storage);if(!this.allowed()){this.forget();return;}if(this.isStorageAllowed()!==true){removeMemos(this.storage,true);return;}if(this.loaded)return;this.loaded=true;try{const raw=this.storage?.getItem(H2_KEY);if(!raw||raw.length>9100)return;const v=JSON.parse(raw);if(v.version!==H2_MEMO_VERSION||!Array.isArray(v.expected)||v.expected.length>2)return;this.evidence=v.evidence===null?null:fromHex(v.evidence);this.expected=v.expected.map(fromHex);}catch{this.evidence=null;this.expected=[];}}
 save(){if(!this.allowed()){this.forget();return false;}if(this.isStorageAllowed()!==true){removeMemos(this.storage,true);return false;}try{if(!this.storage)return false;this.storage.setItem(H2_KEY,JSON.stringify({version:H2_MEMO_VERSION,evidence:this.evidence===null?null:toHex(this.evidence),expected:this.expected.map(toHex)}));return true;}catch{return false;}}
 async _refresh(points,{journeySeconds=0,signal,onProgress,allowReplacement=false,confirmReplacement=()=>false,confirmUnknownReplacement=()=>false}={}){
  if(this.busy)return {ok:false,status:'busy'};
  if(!this.allowed()||signal?.aborted){if(!this.allowed())this.forget();return {ok:false,status:'denied'};}
  this.busy=true;const allowed=()=>this.allowed()&&!signal?.aborted;
  const denied=()=>{if(!this.allowed())this.forget();return {ok:false,status:'denied'};};
  try{
   this.load();let confirmed=null,inventoryChecks=0;
   const hypotheses=[...this.expected];const e=encodeH2([]);if(!hypotheses.some(x=>same(x,e)))hypotheses.push(e);
   for(const candidate of hypotheses){if(!allowed())return denied();inventoryChecks++;const result=await this.transport.confirmH2ForecastInventory(candidate,{isAllowed:allowed});if(!allowed())return denied();if(result.ok){confirmed=candidate;break;}if(result.status!=='nack')return {ok:false,status:result.status,inventoryChecks,inventoryOnly:true,stage:"inventory",transferStatus:result.status};}
   // Unknown receiver contents must never be mistaken for an empty cache.
   let recovering=false;
   if(confirmed===null){
    if(typeof this.transport.confirmH2Recovery!=='function')return {ok:false,status:'inventory-unknown',inventoryChecks,inventoryOnly:true,stage:'inventory'};
    const capability=await this.transport.confirmH2Recovery({isAllowed:allowed});
    if(!allowed())return denied();
    if(!capability.ok)return {ok:false,status:'inventory-unknown',inventoryChecks,inventoryOnly:true,stage:'inventory'};
    if(confirmUnknownReplacement()!==true)return {ok:false,status:'inventory-unknown',inventoryChecks,inventoryOnly:false,stage:'inventory'};
    if(!allowed())return denied();
    recovering=true;confirmed=e;
   }
   if(!recovering)this.expected=[confirmed];
   const plan=await acquirePrivateBatchedForecast(points,{policy:'dense',bank:1,confirmed,previousEvidence:recovering?null:this.evidence,journeySeconds,isOnlineAllowed:()=>allowed()&&this.isOnlineAllowed()===true,now:this.now,fetcher:this.fetcher,signal});
   if(!allowed()||plan.status==='denied')return denied();
   this.evidence=plan.evidence;const memoSaved=this.save();
   // Only an explicitly authorised capacity recovery may replace the known cache.
   const replace=!recovering&&plan.transferStatus==='receiver-capacity'&&decodeH2(plan.snapshot).length>0&&(allowReplacement===true||confirmReplacement()===true);
   if(!allowed())return denied();
   const payload=replace||recovering?plan.snapshot:plan.delta;
   if(recovering&&(!payload||!decodeH2(payload).length))return {ok:false,status:'no-usable-forecast',stage:'acquisition',plan,inventoryChecks,memoSaved};
   if(payload===null)return {ok:false,status:plan.transferStatus,stage:'plan',plan,inventoryChecks,memoSaved};
   if(!replace&&!recovering&&plan.transferStatus!=='delta-planned')return {ok:plan.transferStatus==='confirmed-reuse',status:plan.transferStatus,stage:plan.transferStatus==='no-usable-forecast'?'acquisition':'plan',plan,inventoryChecks,memoSaved};
   let next;
   {
    const now=this.now(),p=planH2Banks(confirmed,payload,{now,replaceDynamic:replace});
    if(p.status!=='ok'||(!replace&&!same(p.snapshot,plan.expected)))return {ok:false,status:'receiver-conflict',plan,inventoryChecks,memoSaved};
    // A receiver clock can differ by 120 s and the burst can take 180 s.
    // Avoid an ambiguous predicted inventory around expiry boundaries;
    // recheck on a later refresh rather than assuming pruning succeeded.
    if([...decodeH2(confirmed),...decodeH2(payload)].some(r=>Math.abs(h2Expiry(r)-now)<=360))return {ok:false,status:'expiry-boundary',plan,inventoryChecks,memoSaved};
    next=p.snapshot;
   }
   // Keep both possibilities before sending, so a lost final ACK is recoverable
   // after restart. Neither hypothesis is treated as confirmed without a probe.
   this.expected=recovering?[next]:same(next,confirmed)?[confirmed]:[next,confirmed];this.save();
   const result=await this.transport.sendDurableH2ForecastSnapshot(payload,{isAllowed:allowed,now:this.now,onProgress,replace,recoverDynamic:recovering});
   if(!allowed())return denied();
   // Confirm the committed dynamic inventory, not just a generic media ACK.
   // The expected and prior snapshots remain recovery hypotheses if this fails.
   let verifiedCommit=result.ok===true;
   if(verifiedCommit||(result.stage==='commit'&&result.status==='timeout')){
    inventoryChecks++;
    const verified=await this.transport.confirmH2ForecastInventory(next,{isAllowed:allowed});
    if(!allowed())return denied();
    if(!verified.ok)return {ok:false,status:'commit-unverified',stage:'readback',transferStatus:verified.status,plan,inventoryChecks,memoSaved:this.save()};
    this.expected=[next];verifiedCommit=true;
   }
   return {ok:verifiedCommit,status:verifiedCommit?(replace||recovering?'replaced':'committed'):result.status,stage:result.stage,transferStatus:result.transferStatus,done:result.done,total:result.total,plan,inventoryChecks,memoSaved:this.save()};
  }finally{this.busy=false;}
 }
 async refresh(points,options={}){
  if(!this.allowed()){this.forget();return {ok:false,status:'denied',format:3};}
  if(typeof this.transport.confirmH2ForecastInventory!=='function'||typeof this.transport.sendDurableH2ForecastSnapshot!=='function')return {ok:false,status:'unsupported',format:3};
  return {...await this._refresh(points,options),format:3};
 }
 /** User explicitly authorises clearing even when weather fetching is off. */
 async clear({isClearAllowed=()=>false}={}){
  if(this.busy)return {ok:false,status:'busy'};if(isClearAllowed()!==true)return {ok:false,status:'denied'};
  this.busy=true;try{this.forget();if(typeof this.transport.clearH2ForecastCache!=='function')return {ok:false,status:'unsupported'};return await this.transport.clearH2ForecastCache({isAllowed:isClearAllowed});}finally{this.busy=false;}
 }
}
