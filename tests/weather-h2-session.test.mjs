import test from 'node:test';
import assert from 'node:assert/strict';
import {WeatherSession} from '../weather-session.js';
import {encodeH2,decodeH2,encodeH2Record,unpackH2} from '../forecast-h2.js';
import {planH2Banks} from '../forecast-banks.js';
import {fetchForecastBank} from '../adaptive-weather.js';
import {selectSpatialH2Forecast} from '../spatial-weather.js';
const NOW=1800000000, same=(a,b)=>Buffer.from(a).equals(Buffer.from(b));
const empty2=()=>encodeCompactRecords([]),empty3=()=>encodeH2([]);
const rec=(id,fetched=NOW,bank=1)=>encodeH2Record({id,lat_e4:200000+id*100,lon_e4:200000,fetched,issue:0,start:fetched-fetched%3600,bank},Array.from({length:25},()=>[10,20,40,1000,0,25,0]));
const units={time:'unixtime',temperature_2m:'°C',wind_speed_10m:'km/h',wind_gusts_10m:'km/h',visibility:'m',precipitation:'mm',precipitation_probability:'%',weather_code:'wmo code'};
function response(lat,lon,t=NOW){const start=t-t%3600,time=Array.from({length:73},(_,i)=>start+i*3600),hourly={time};Object.keys(units).slice(1).forEach((k,i)=>hourly[k]=time.map(()=>[5.3,11,20,1800,0,32,0][i]));hourly.precipitation[8]=10;hourly.weather_code[8]=95;return {latitude:lat,longitude:lon,utc_offset_seconds:0,hourly_units:units,hourly};}
function mock(){
 const m={data:new Map(),live:empty3(),now:NOW,allowed:true,online:true,store:true,support3:true,lose:false,calls:0,sends:[],checks:[],clears:[],afterFetch:()=>{}};
 const storage={getItem:k=>m.data.get(k)??null,setItem:(k,v)=>m.data.set(k,v),removeItem:k=>m.data.delete(k)};
 const status=(ok)=>({ok,status:ok?'ack':'nack'});
 const confirm=(b,f)=>{m.checks.push(f);if(f===3&&!m.support3)return {ok:false,status:'unsupported'};return status(same(b,m.live)||!b[5]&&!m.live[5]);};
 const send=(b,opts,f)=>{m.sends.push({f,b:b.slice(),replace:opts.replace,recoverDynamic:opts.recoverDynamic});if(m.live[5]&&m.live[4]!==f)return status(false);if(f===3){const p=planH2Banks(opts.recoverDynamic?empty3():m.live[4]===3?m.live:empty3(),b,{now:m.now,replaceDynamic:opts.replace});if(p.status!=='ok')return status(false);m.live=p.snapshot;}else throw Error("Retired WFC2 sender called");return m.lose?{ok:false,status:'timeout'}:status(true);};
 const clear=f=>{m.clears.push(f);if(f===3&&!m.support3)return {ok:false,status:'unsupported'};m.live=empty3();return status(true);};
 const transport={confirmCompactForecastInventory:async b=>confirm(b,2),confirmH2ForecastInventory:async b=>confirm(b,3),sendDurableCompactForecastSnapshot:async(b,o)=>send(b,o,2),sendDurableH2ForecastSnapshot:async(b,o)=>send(b,o,3),clearCompactForecastCache:async()=>clear(2),clearH2ForecastCache:async()=>clear(3)};
 const fetcher=async url=>{m.calls++;const u=new URL(url),lats=u.searchParams.get('latitude').split(',').map(Number),lons=u.searchParams.get('longitude').split(',').map(Number);m.url=url;m.afterFetch();return {ok:true,json:async()=>lats.map((x,i)=>response(x,lons[i],m.now))};};
 m.transport=transport;m.create=()=>new WeatherSession({transport,storage,isAllowed:()=>m.allowed,isStorageAllowed:()=>m.store,isOnlineAllowed:()=>m.online,now:()=>m.now,fetcher});
 m.memo=()=>m.data.get('clioplay.weather.session.v3');m.seed=b=>{m.live=b;m.data.set('clioplay.weather.session.v3',JSON.stringify({version:3,evidence:null,expected:[Buffer.from(b).toString('hex')]}));};return m;
}
test('empty capable receiver prefers H2 from original hourly provider, repeats confirmed without data or HTTP',async()=>{const m=mock(),r=await m.create().refresh([[0,0]]);assert.equal(r.status,'committed');assert.equal(r.format,3);assert.equal(m.calls,1);assert.equal(m.sends.length,1);const s=unpackH2(decodeH2(m.live)[0]);assert.equal(s[7][8],9);assert.equal(s[7][7],0);assert.equal(s[7][9],0);assert.equal(decodeH2(m.live).length,1);assert.equal((await m.create().refresh([[0,0]])).status,'confirmed-reuse');assert.equal(m.calls,1);assert.equal(m.sends.length,1);assert.ok(m.memo());assert.equal(m.data.size,1);});
test('old receiver is unsupported without a WFC2 fallback, no fetch or write',async()=>{const m=mock();m.support3=false;const s=m.create();m.data.set('clioplay.weather.session.v1','obsolete');const a=await s.refresh([[0,0]]);assert.equal(a.status,'unsupported');assert.equal(a.format,3);assert.equal(m.calls,0);assert.equal(m.sends.length,0);assert.deepEqual(m.checks,[3]);assert.equal(m.data.size,0);m.support3=true;assert.equal((await s.refresh([[0,0]])).status,'committed');assert.equal(m.sends.length,1);});
test('unknown H2 inventory never triggers fetching or overwrite; timeout after WFC3 commit never falls back',async()=>{const m=mock();m.lose=true;assert.equal((await m.create().refresh([[0,0]])).status,'timeout');assert.equal(m.sends.length,1);assert.deepEqual(m.checks,[3]);m.lose=false;assert.equal((await m.create().refresh([[0,0]])).status,'confirmed-reuse');assert.equal(m.calls,1);m.data.clear();assert.equal((await m.create().refresh([[0,0]])).status,'inventory-unknown');assert.equal(m.calls,1);assert.equal(m.sends.length,1);});
test('inventory transport failure is not a fallback reason',async()=>{const m=mock();m.transport.confirmH2ForecastInventory=async()=>({ok:false,status:'timeout'});assert.equal((await m.create().refresh([[0,0]])).status,'timeout');assert.equal(m.calls,0);assert.deepEqual(m.checks,[]);});
test('dynamic cache capacity requires explicit replacement; unacknowledged sorted cache recovered on restart',async()=>{const m=mock();m.seed(encodeH2(Array.from({length:16},(_,i)=>rec(16-i))));const s=m.create();const a=await s.refresh([[0,0]]);assert.equal(a.status,'receiver-capacity');assert.equal(m.sends.length,0);assert.equal(decodeH2(m.live).length,16);m.lose=true;const b=await s.refresh([[0,0]],{confirmReplacement:()=>true});assert.equal(b.status,'timeout');assert.equal(m.sends[0].replace,true);assert.equal(decodeH2(m.live).length,1);m.lose=false;assert.equal((await m.create().refresh([[0,0]])).status,'confirmed-reuse');assert.equal(m.sends.length,1);});
test('H2 prunes expired inventory with a clock-gated empty update, never replaces valid unrelated rows',async()=>{const m=mock();const live=encodeH2([rec(3,NOW-90000),rec(2),rec(1)]);m.seed(live);m.online=false;const a=await m.create().refresh([[0,0]]);assert.equal(a.status,'committed');assert.equal(m.calls,0);assert.equal(m.sends[0].b.length,16);assert.deepEqual(decodeH2(m.live),[rec(1),rec(2)]);assert.equal((await m.create().refresh([[0,0]])).status,'no-usable-forecast');assert.equal(m.sends.length,1);});
test('clock uncertainty near expiry blocks ambiguous inventory mutation',async()=>{const m=mock();m.seed(encodeH2([rec(1,NOW-86400)]));m.online=false;m.now+=60;const r=await m.create().refresh([[0,0]]);assert.equal(r.status,'expiry-boundary');assert.equal(m.sends.length,0);m.now+=400;assert.equal((await m.create().refresh([[0,0]])).status,'committed');assert.equal(m.live[5],0);});
test('revoked permission stops fetch and both stored memos are forgotten; authorised clear works while off',async()=>{const m=mock();m.data.set('clioplay.weather.session.v1','old');m.afterFetch=()=>m.allowed=false;const s=m.create();assert.equal((await s.refresh([[0,0]])).status,'denied');assert.equal(m.sends.length,0);assert.equal(m.data.size,0);assert.equal((await s.clear()).status,'denied');assert.equal((await s.clear({isClearAllowed:()=>true})).ok,true);assert.deepEqual(m.clears,[3]);});
test('storage opt-out clears both format memos, and old peer clear is unsupported',async()=>{const m=mock();m.data.set('clioplay.weather.session.v1','old');m.data.set('clioplay.weather.session.v3','old');m.store=false;const s=m.create();assert.equal((await s.refresh([[0,0]])).status,'committed');assert.equal(m.data.size,0);m.support3=false;assert.equal((await s.clear({isClearAllowed:()=>true})).status,'unsupported');assert.deepEqual(m.clears,[3]);});
test('public request coordinates identical for distinct locations in same cell',async()=>{const a=mock(),b=mock();await a.create().refresh([[.001,.002]]);await b.create().refresh([[.01,.015]]);assert.equal(a.url,b.url);assert.equal(a.live[4],3);});
test('duplicate grid with differing original hourly observations is rejected, not silently collapsed',async()=>{const a=response(0,0),b=response(0,0);b.hourly.visibility[8]=1900;const r=await fetchForecastBank([[0,0],[.01,.01]],{includeHourly:true,now:()=>NOW,isOnlineAllowed:()=>true,fetcher:async()=>({ok:true,json:async()=>[a,b]})});assert.equal(r.status,'failed');assert.equal(r.anchors.length,0);assert.equal(r.hourly.size,0);});
test('H2 spatial selector preserves differing refined bands and hourly hazard timing',()=>{const a=rec(1),b=rec(2);const v=new DataView(b.buffer);v.setInt32(4,200010,true);const simple=encodeH2([a,b]);assert.equal(decodeH2(selectSpatialH2Forecast(simple,[[20,20]],{radiusKm:75,adaptive:true}).snapshot).length,1);const rows=Array.from({length:25},()=>[10,20,40,1000,0,25,0]);rows[8][4]=10;const other=encodeH2Record({id:2,lat_e4:200010,lon_e4:200000,fetched:NOW,issue:0,start:NOW,bank:1},rows);assert.equal(decodeH2(selectSpatialH2Forecast(encodeH2([a,other]),[[20,20]],{radiusKm:75,adaptive:true}).snapshot).length,2);rows[8][4]=0;rows[9][3]=900;const fog=encodeH2Record({id:2,lat_e4:200010,lon_e4:200000,fetched:NOW,issue:0,start:NOW,bank:1},rows);assert.equal(decodeH2(selectSpatialH2Forecast(encodeH2([a,fog]),[[20,20]],{radiusKm:75,adaptive:true}).snapshot).length,2);});

test('unknown dynamic inventory requires new capability and explicit consent; successful recovery verifies exact replacement',async()=>{const m=mock();m.live=encodeH2([rec(77)]);m.transport.confirmH2Recovery=async()=>({ok:true,status:'ack'});const s=m.create();assert.equal((await s.refresh([[0,0]])).status,'inventory-unknown');assert.equal(m.calls,0);assert.equal(m.sends.length,0);const r=await s.refresh([[0,0]],{confirmUnknownReplacement:()=>true});assert.equal(r.status,'replaced');assert.equal(m.sends[0].recoverDynamic,true);assert.equal(m.clears.length,0);assert.equal(decodeH2(m.live).length,1);assert.equal((await s.refresh([[0,0]])).status,'confirmed-reuse');});
test('failed acquisition after consent preserves unknown receiver inventory',async()=>{const m=mock();const old=encodeH2([rec(77)]);m.live=old;m.online=false;m.transport.confirmH2Recovery=async()=>({ok:true,status:'ack'});assert.equal((await m.create().refresh([[0,0]],{confirmUnknownReplacement:()=>true})).status,'no-usable-forecast');assert.equal(m.sends.length,0);assert.ok(same(m.live,old));});
test('total stencil failure retries once with fewer public sites',async()=>{const m=mock();const {acquirePrivateBatchedForecast}=await import('../batched-weather.js');let calls=[];const r=await acquirePrivateBatchedForecast([[0.001,0.002]],{bank:1,now:()=>NOW,isOnlineAllowed:()=>true,fetcher:async url=>{const u=new URL(url),a=u.searchParams.get('latitude').split(',').map(Number),b=u.searchParams.get('longitude').split(',').map(Number);calls.push(a.length);if(calls.length===1)return {ok:true,json:async()=>[]};return {ok:true,json:async()=>a.map((x,i)=>response(x,b[i]))};}});assert.equal(calls.length,2);assert.ok(calls[1]<calls[0]);assert.ok(r.selectedAnchors>0);assert.equal(r.providerDiagnostics.recoveryFrom,'response-count');});

test('retired memo removal failure cannot skip the active H2 memo removal on opt-out',()=>{
 const keys=new Map([['clioplay.weather.session.v1','retired'],['clioplay.weather.session.v3','active']]);
 const storage={getItem:k=>keys.get(k),removeItem:k=>{if(k.endsWith('.v1'))throw Error('retired key removal failed');keys.delete(k);}};
 const s=new WeatherSession({transport:{},storage,isAllowed:()=>false});s.forget();
 assert.equal(keys.has('clioplay.weather.session.v3'),false);assert.equal(keys.has('clioplay.weather.session.v1'),true);
});

test('destination-free foreground sync commits the 24-hour local H2 record',async()=>{
 const {mountWeatherControls}=await import('../weather-controls.js');
 const m=mock();
 const transport={...m.transport,withWeatherForeground:fn=>fn(),
  syncWeatherPreference:reconcile=>reconcile({read:async()=>true})};
 const controls=mountWeatherControls({
  root:{querySelector:()=>({addEventListener(){},setAttribute(){}})},
  transport,storage:{getItem:()=>null,setItem(){}},
  isOnlineAllowed:()=>true,isVisible:()=>true,isOtherBusy:()=>false,
  sessionFactory:()=>m.create()
 });
 const result=await controls.sync([],{requestOrigin:async()=>({lat:53.48,lon:-2.24})});
 assert.equal(result.dynamic.status,'committed');
 assert.equal(m.sends.length,1);
 const rows=decodeH2(m.live);
 assert.ok(rows.length>0);
 const streams=unpackH2(rows[0]);
 assert.equal(streams[7].length,25);
 assert.equal(streams[7][8],9);
 assert.equal(streams[0].at(-1),streams[0][0]);
});
