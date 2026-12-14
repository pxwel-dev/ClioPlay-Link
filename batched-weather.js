/** W07: one foreground provider request per bank, then Adaptive75 compression.
 * Candidate density is independent of the Bluetooth budget. No storage, live
 * dispatch, background activity, or inferred receiver acknowledgement. */
import {distanceKm,fetchForecastBank,forecastUtc as utc} from './adaptive-weather.js';
import {selectSpatialH2Forecast,LOCAL_SUPPORT_KM} from './spatial-weather.js';
import {encodeH2Record,encodeH2,decodeH2,h2Uint as u32,h2Coordinates as coord,sameH2Bytes as same,h2Identity as identity} from './forecast-h2.js';
import {planH2Banks} from './forecast-banks.js';
const check=(ok,msg)=>{if(!ok)throw new RangeError(msg);};
const nearest=(p,ps)=>ps.reduce((m,q)=>Math.min(m,distanceKm(p,q)),Infinity);
const fresh=(r,t,end)=>u32(r,12)<=t&&t-(u32(r,16)||u32(r,12))<=21600&&end<=u32(r,20)+86400;
const grid=p=>{distanceKm(p,p);const q=p.map(x=>{const y=x*100,i=Math.floor(y);return(y-i===.5?i+(i%2!==0):Math.round(y))/100;});if(q[1]===180)q[1]=-180;return q;};
const uniq=ps=>[...new Map(ps.map(p=>[String(p),p])).values()];
/** Derive a bounded candidate pool from supplied route samples. The caller must
 * densify actual route geometry first; gaps between samples are not covered. */
function progressiveCandidates(points,cap=16){
 check(Array.isArray(points)&&points.length>=1&&points.length<=4096&&Number.isInteger(cap)&&cap>=1&&cap<=16,'candidate limits');
 const pool=uniq(points.map(grid));const chosen=[];
 // Start with a minimax central candidate (one urban region, not two endpoints).
 let best=0,cost=Infinity;const probes=Math.min(32,pool.length);for(let k=0;k<probes;k++){const i=probes===1?0:Math.round(k*(pool.length-1)/(probes-1));const m=Math.max(...pool.map(p=>distanceKm(p,pool[i])));if(m<cost){best=i;cost=m;}}
 chosen.push(pool[best]);const ds=pool.map(p=>distanceKm(p,chosen[0]));
 while(chosen.length<cap&&chosen.length<pool.length){const i=ds.indexOf(Math.max(...ds));if(ds[i]===0)break;chosen.push(pool[i]);for(let j=0;j<ds.length;j++)ds[j]=Math.min(ds[j],distanceKm(pool[j],pool[i]));}
 return chosen;
}

/** Public latitude bands with approximately equal kilometre-width longitude
 * cells. Deterministic coarsening, NOT anonymity or differential privacy.
 * Round only the public centre to provider precision; never round raw private
 * coordinates first. Latitude bands cover the poles; longitude wraps.
 */
export function privacyCell(point,km){
 distanceKm(point,point);check([5,10,20,25,50].includes(km),'privacy cell width');
 const rad=Math.PI/180,R=6371;
 let bands=Math.ceil(Math.PI*R/km);if(bands%2===0)bands++;
 const step=180/bands,i=Math.min(bands-1,Math.max(0,Math.floor((point[0]+90)/step)));
 const lat=(i-(bands-1)/2)*step;
 const cols=Math.max(1,Math.ceil(2*Math.PI*R*Math.cos(lat*rad)/km));
 const width=360/cols,lon=point[0]===90||point[0]===-90?0:point[1]===180?-180:point[1];
 const j=((Math.floor(lon/width+.5)%cols)+cols)%cols;
 return grid([lat,((j*width+180)%360)-180]);
}
export function publicForecastSites(points,km){
 check(Array.isArray(points)&&points.length>=1&&points.length<=4096,'privacy point limits');
 return [...new Map(points.map(p=>{const q=privacyCell(p,km);return [String(q),q];})).values()].sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
}
/** The stencil is a public function of a disclosed cell, never the original
 * position. Spend spare provider capacity on fixed interior sampling points.
 * A caller with the cell list can reproduce every requested coordinate. */
function publicStencil(sites,km,cap){
 const rad=Math.PI/180,step=km/111.19492664456/4;
 const pool=sites.flatMap(([lat,lon])=>{
  const dx=step/Math.max(.01,Math.cos(lat*rad));
  return [[lat-step,lon-dx],[lat-step,lon+dx],[lat+step,lon-dx],[lat+step,lon+dx]].map(([y,x])=>grid([Math.max(-90,Math.min(90,y)),((x+180)%360+360)%360-180]));
 });
 const result=sites.slice(),remaining=[...new Map(pool.map(p=>[String(p),p])).values()].filter(p=>!result.some(q=>String(p)===String(q))).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
 while(result.length<cap&&remaining.length){let best=0,d=-1;for(let i=0;i<remaining.length;i++){const score=nearest(remaining[i],result);if(score>d){best=i;d=score;}}result.push(remaining.splice(best,1)[0]);}
 return result;
}
export const ACTIVE_PRIVACY_KM=5;
const HABITUAL_PRIVACY_KM=20;
/** Selected operational path: no raw-coordinate escape option. Habitual use
 * remains separately gated by the caller and native bank permission. */
export function acquirePrivateBatchedForecast(points,options={}){
 return acquireBatchedForecast(points,{...options,privacyKm:options.bank===2?HABITUAL_PRIVACY_KM:ACTIVE_PRIVACY_KM,privacyStencil:true});
}
/** Extent is a two-sweep sampled diameter estimate, not route length or a
 * guaranteed diameter on arbitrary shapes. All sites derived from samples.
 * Explicit pool is for controlled replay; no site outside the supplied pool. */
export function batchCandidates(points,{policy='dense',candidates,bank=1,privacyKm=0,privacyStencil=false}={}){
 check(Array.isArray(points)&&points.length>=1&&points.length<=4096&&['dense','bands','conservative'].includes(policy)&&[1,2].includes(bank),'candidate limits');
 points.forEach(p=>distanceKm(p,p));check([0,5,10,20,25,50].includes(privacyKm)&&typeof privacyStencil==='boolean'&&(!privacyStencil||privacyKm>0),'privacy mode');
 check(candidates===undefined||Array.isArray(candidates)&&candidates.length>=1&&candidates.length<=16,'candidate pool');
 // Coarsen before candidate selection, so membership and ordering depend
 // on public cells, not precise positions inside them. Explicit replay pools
 // are coarsened too. Actual route coordinates remain local for evaluation.
 const cap=bank===2?8:16,planning=privacyKm?publicForecastSites(points,privacyKm):points;
 const pool=candidates===undefined?progressiveCandidates(planning,16):privacyKm?publicForecastSites(candidates,privacyKm):[...new Map(candidates.map(p=>{const q=grid(p);return[String(q),q];})).values()];
 const canonical=sites=>privacyKm?(privacyStencil?publicStencil(sites,privacyKm,cap):sites.slice()).sort((a,b)=>a[0]-b[0]||a[1]-b[1]):sites;
 const far=p=>planning.reduce((best,q)=>distanceKm(p,q)>distanceKm(p,best)?q:best,planning[0]);const a=far(planning[0]),extent=distanceKm(a,far(a));
 // Bands proposal: use upper end of budget; conservative keeps denser local samples.
 const budget=policy==='dense'?16:policy==='bands'?(extent<=10?2:extent<=25?4:extent<=75?6:extent<=150?8:extent<=300.000001?12:16):(extent<=10?4:extent<=25?8:extent<=75?12:16);
 const n=Math.min(budget,cap,pool.length);if(n===pool.length){const sites=canonical(pool);return {sites,extentKm:extent,budget:sites.length};}
 let best=pool[0],cost=Infinity;for(const p of pool){const d=Math.max(...planning.map(q=>distanceKm(p,q)));if(d<cost){best=p;cost=d;}}
 const sites=[best];while(sites.length<n){let next=null,d=-1;for(const p of pool){if(sites.includes(p))continue;const s=nearest(p,sites);if(s>d){next=p;d=s;}}sites.push(next);}
 const selected=canonical(sites);return {sites:selected,extentKm:extent,budget:selected.length};
}
/** Returns canonical evidence and a delta PLAN, never proof of persistence.
 * If a single candidate is missing, refetch the requested bank in one batch
 * rather than mixing model runs or issuing sequential calls. On partial or
 * failed requests preserve useful fresh old records; mixed batches are not
 * compressed. The bounded phone memo is for this bank/route, caller-managed. */
export async function acquireBatchedForecast(points,{policy='dense',candidates,privacyKm=0,privacyStencil=false,confirmed=null,previousEvidence=null,bank=1,journeySeconds=0,isOnlineAllowed=()=>false,isHabitualAllowed=()=>false,now=()=>Math.floor(Date.now()/1000),fetcher=globalThis.fetch,signal}={}){

 const {sites,extentKm}=batchCandidates(points,{policy,candidates,bank,privacyKm,privacyStencil});
 check(Number.isInteger(journeySeconds)&&journeySeconds>=0&&journeySeconds<=86400,'journey horizon');
 const t0=now(),end=t0+journeySeconds;check(utc(t0)&&utc(end),'clock');
 const prior=confirmed===null?[]:decodeH2(confirmed),memo=previousEvidence===null?[]:decodeH2(previousEvidence),empty=encodeH2([]);
 let providerCalls=0,providerLocations=0,status='cache-reuse',t=t0,conflicts=0,providerDiagnostics=null;
 const consent=()=>bank===1||isHabitualAllowed()===true,online=()=>consent()&&isOnlineAllowed()===true&&!signal?.aborted;
 const denied=()=>({status:'denied',snapshot:empty,evidence:empty,delta:null,providerCalls,providerLocations,transferPackets:null,transferStatus:'denied',selectedAnchors:0,uncoveredQueries:points.length});
 if(!consent()||signal?.aborted)return denied();
 // Returned provider grid points need not equal requested sites. 1.5km is
 // only a memo matching heuristic; displaced grids may cause a repeat fetch.
 const relevant=(r,time)=>r[24]===bank&&fresh(r,time,time+journeySeconds)&&nearest(coord(r),sites)<=75;
 let rows=[];const blocked=[];const add=r=>{if(blocked.some(x=>identity(x,r)))return;const i=rows.findIndex(x=>identity(x,r));if(i<0){if(rows.length<16)rows.push(r);return;}const old=rows[i];if(same(old,r))return;if(!same(old.subarray(0,12),r.subarray(0,12))||old[24]!==r[24]||u32(old,12)===u32(r,12)){rows.splice(i,1);blocked.push(old,r);conflicts++;return;}if(u32(r,12)>u32(old,12)&&(!u32(old,16)||u32(r,16)>=u32(old,16)))rows[i]=r;};
 for(const r of [...memo,...prior])if(relevant(r,t))add(r);
 const allSites=()=>sites.every(p=>nearest(p,rows.map(coord))<=1.5);
 if(!allSites()||conflicts){
  if(end>t-t%3600+86400)status='horizon-unavailable';
  else if(!online())status='offline';
  else{
   const fetchSites=ps=>fetchForecastBank(ps,{bank,isOnlineAllowed,isHabitualAllowed,now,signal,includeHourly:true,fetcher:(...args)=>{providerCalls++;providerLocations+=ps.length;return fetcher(...args);}});
   let result=await fetchSites(sites);
   if(!online()||result.status==='denied')return denied();
   // Do not repeat a rate-limited request, or mix model runs. A complete
   // failure on the larger public stencil may recover using a bounded subset
   // of public cell centres (especially duplicate provider-grid conflicts).
   const first=result.diagnostics;
   if(privacyStencil&&!result.anchors.length&&sites.length>1&&first&&first.reason!=='cooldown'&&![429,503].includes(first.httpStatus)&&(['timeout','network','response-count'].includes(first.reason)||first.duplicateConflicts||[400,413,414].includes(first.httpStatus))){
    const reduced=batchCandidates(points,{policy,candidates,bank,privacyKm,privacyStencil:false}).sites;
    // Limit the retry to four distributed centres, never the raw positions.
    const n=Math.min(4,reduced.length,Math.max(1,Math.floor(sites.length/2)));
    const retrySites=Array.from({length:n},(_,i)=>reduced[n===1?0:Math.round(i*(reduced.length-1)/(n-1))]);
    if(online()&&retrySites.length){result=await fetchSites(retrySites);if(!online()||result.status==='denied')return denied();if(result.diagnostics)result.diagnostics={...result.diagnostics,recoveryFrom:first.reason,recoveryHttp:first.httpStatus,initialRequested:first.requested,initialGridConflicts:first.duplicateConflicts,elapsedMs:first.elapsedMs+result.diagnostics.elapsedMs};}
   }
   providerDiagnostics=result.diagnostics??null;
   t=now();if(!utc(t)||t<t0||!utc(t+journeySeconds))return denied();
   let incoming=[];for(const a of result.anchors){try{incoming.push(encodeH2Record(a,result.hourly.get(a.id)));}catch{/* Reject missing or invalid H2 evidence. */}}if(incoming.length!==result.anchors.length){result.status=incoming.length?'partial':'failed';if(providerDiagnostics)providerDiagnostics={...providerDiagnostics,encodingRejected:result.anchors.length-incoming.length};}
   incoming=incoming.filter(r=>relevant(r,t));
   const old=rows.filter(r=>relevant(r,t));rows=[];blocked.length=0;
   // Prefer fresh batch, then fill uncovered candidate sites using older fresh
   // evidence on partial failure. Reject identity collisions in delta later.
   for(const r of incoming){const prev=old.find(x=>identity(x,r));if(prev&&(!same(prev.subarray(0,12),r.subarray(0,12))||prev[24]!==r[24]||u32(prev,12)===u32(r,12)&&!same(prev,r))){conflicts++;blocked.push(prev,r);continue;}if(prev&&(u32(prev,12)>u32(r,12)||u32(prev,16)&&u32(r,16)<u32(prev,16)))add(prev);else add(r);}
   for(const r of old)if(!rows.some(x=>identity(x,r))&&(result.status!=='ok'||!incoming.length)&&nearest(coord(r),sites)<=75)add(r);
   status=result.status;
  }
 }
 if(!consent()||signal?.aborted||providerCalls&&!online())return denied();
 const final=now();if(!utc(final)||final<t||!utc(final+journeySeconds))return denied();t=final;rows=rows.filter(r=>relevant(r,t));
 const evidence=encodeH2(rows);let snapshot=evidence,selection='all-observed';
 if(rows.length&&rows.every(r=>[12,16,20].every(o=>u32(r,o)===u32(rows[0],o)))){snapshot=selectSpatialH2Forecast(evidence,points,{radiusKm:bank===2?75:50,adaptive:true,habitualAllowed:bank===2}).snapshot;selection='same-batch-compressed';}
 const selected=decodeH2(snapshot),ds=points.map(p=>nearest(p,selected.map(coord)));
 let delta=null,transferPackets=null,transferStatus='inventory-unknown',expected=null;
 if(confirmed!==null){
  // Native WFC3 applies sorted elastic arbitration, even for empty updates.
  // Send only changed records normally; explicit capacity replacement uses
  // the complete selected set so requested existing records are retained.
  const updates=selected.filter(r=>!prior.some(x=>same(x,r)));
  const d=encodeH2(updates),p=planH2Banks(confirmed,d,{now:t,habitualAllowed:isHabitualAllowed()===true});
  if(p.status==='dynamic-capacity')transferStatus='receiver-capacity';
  else if(p.status!=='ok'||selected.some(r=>!decodeH2(p.snapshot).some(x=>same(x,r))))transferStatus='receiver-conflict';
  else{delta=d;expected=p.snapshot;const changed=!same(confirmed,expected);transferPackets=changed?Math.ceil(d.length/60)+3:0;transferStatus=changed?'delta-planned':selected.length?'confirmed-reuse':'no-usable-forecast';}
 }
 return {status,snapshot,evidence,delta,expected,format:3,providerDiagnostics,transferStatus,transferPackets,selection,providerLocations,providerCalls,extentKm,candidateSites:sites.length,observedAnchors:rows.length,selectedAnchors:selected.length,unmatchedSites:sites.filter(p=>nearest(p,rows.map(coord))>1.5).length,uncoveredQueries:ds.filter(d=>d>75).length,localSupport:LOCAL_SUPPORT_KM.map(d=>ds.filter(x=>x<=d).length/points.length),maxDistanceKm:rows.length?Math.max(...ds):null,conflicts};
}
