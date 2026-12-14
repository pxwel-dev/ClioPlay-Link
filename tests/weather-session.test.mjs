import test from 'node:test';
import assert from 'node:assert/strict';
import {WeatherSession} from '../weather-session.js';
import {encodeH2,decodeH2} from '../forecast-h2.js';
import {planH2Banks} from '../forecast-banks.js';
const NOW=1800000000,START=NOW-NOW%3600,empty=()=>encodeH2([]);
const same=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
function mock(){const data=new Map();let calls=0,sends=0,checks=0,lastURL=null,live=empty(),lose=false,allow=true,store=true;
 const storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
 const transport={confirmH2ForecastInventory:async b=>{checks++;return same(b,live)?{ok:true,status:'ack'}:{ok:false,status:'nack'};},sendDurableH2ForecastSnapshot:async (b,{replace}={})=>{sends++;live=replace?b:planH2Banks(live,b,{now:NOW,replaceDynamic:replace}).snapshot;return lose?{ok:false,status:'timeout'}:{ok:true,status:'ack'};},clearH2ForecastCache:async()=>{live=empty();return {ok:true,status:'ack'};}};
 const fetcher=async url=>{calls++;lastURL=url;const u=new URL(url),lat=u.searchParams.get('latitude').split(',').map(Number),lon=u.searchParams.get('longitude').split(',').map(Number);const time=Array.from({length:73},(_,i)=>START+i*3600),hourly={time},hourly_units={time:'unixtime'};for(const [f,unit,v] of [['temperature_2m','°C',5.3],['wind_speed_10m','km/h',11],['wind_gusts_10m','km/h',20],['visibility','m',1800],['precipitation','mm',1],['precipitation_probability','%',32],['weather_code','wmo code',3]]){hourly[f]=time.map(()=>v);hourly_units[f]=unit;}return {ok:true,json:async()=>lat.map((latitude,i)=>({latitude,longitude:lon[i],utc_offset_seconds:0,hourly,hourly_units}))};};
 const create=()=>new WeatherSession({transport,storage,isAllowed:()=>allow,isStorageAllowed:()=>store,isOnlineAllowed:()=>allow,now:()=>NOW,fetcher});
 return {create,data,transport,get calls(){return calls;},get lastURL(){return lastURL;},get sends(){return sends;},get checks(){return checks;},get live(){return live;},set live(v){live=v;},set lose(v){lose=v;},set allow(v){allow=v;},set store(v){store=v;}};
}
test('first refresh + restart reuse actually confirms expected receiver before skipping data',async()=>{const m=mock(),a=await m.create().refresh([[0,0]]);assert.equal(a.status,'committed');assert.equal(m.calls,1);assert.equal(m.sends,1);assert.equal(m.data.size,1);const b=await m.create().refresh([[0,0]]);assert.equal(b.status,'confirmed-reuse');assert.equal(m.calls,1);assert.equal(m.sends,1);assert.equal(m.checks,3);assert.equal(decodeH2(m.live).length,1);});
test('lost commit ACK is recovered after restart by checking proposed inventory',async()=>{const m=mock();m.lose=true;assert.equal((await m.create().refresh([[0,0]])).status,'timeout');m.lose=false;assert.equal((await m.create().refresh([[0,0]])).status,'confirmed-reuse');assert.equal(m.sends,1);assert.equal(m.calls,1);});
test('unrecognised inventory never triggers fetch or overwrite; explicit clear restores',async()=>{const m=mock();await m.create().refresh([[0,0]]);m.data.clear();const s=m.create();assert.equal((await s.refresh([[0,0]])).status,'inventory-unknown');assert.equal(m.calls,1);assert.equal(m.sends,1);assert.equal((await s.clear()).status,'denied');assert.equal((await s.clear({isClearAllowed:()=>true})).ok,true);assert.equal(decodeH2(m.live).length,0);assert.equal((await s.refresh([[0,0]])).status,'committed');});
test('storage opt-in and revocation are independent of network and remote clearing',async()=>{const m=mock();m.store=false;const s=m.create();assert.equal((await s.refresh([[0,0]])).ok,true);assert.equal(m.data.size,0);m.store=true;assert.equal((await s.refresh([[0,0]])).status,'confirmed-reuse');assert.equal(m.data.size,1);m.allow=false;assert.equal((await s.refresh([[0,0]])).status,'denied');assert.equal(m.data.size,0);assert.equal(decodeH2(m.live).length,1);assert.equal((await s.clear({isClearAllowed:()=>true})).ok,true);});
test('malformed persisted memo and unsupported inventory fail closed',async()=>{const m=mock();await m.create().refresh([[0,0]]);const key=[...m.data.keys()][0];m.data.set(key,'{"version":1,"evidence":"zz","expected":[]}');assert.equal((await m.create().refresh([[0,0]])).status,'inventory-unknown');m.transport.confirmH2ForecastInventory=async()=>({ok:false,status:'timeout'});assert.equal((await m.create().refresh([[0,0]])).status,'timeout');assert.equal(m.calls,1);assert.equal(m.sends,1);});

test('full confirmed cache requires explicit replacement; lost ACK recovers new inventory',async()=>{
 const m=mock();await m.create().refresh([[0,0]]);const r=decodeH2(m.live)[0];
 const records=Array.from({length:16},(_,i)=>{const x=r.slice(),v=new DataView(x.buffer);v.setUint32(0,i+1,true);v.setInt32(4,200000+i*10000,true);v.setInt32(8,200000,true);return x;});
 m.live=encodeH2(records);const key=[...m.data.keys()][0];const memo=JSON.parse(m.data.get(key));memo.expected=[Buffer.from(m.live).toString('hex')];m.data.set(key,JSON.stringify(memo));
 const s=m.create();let prompts=0;const a=await s.refresh([[0,0]],{confirmReplacement:()=>{prompts++;return false;}});assert.equal(a.status,'receiver-capacity');assert.equal(prompts,1);assert.equal(decodeH2(m.live).length,16);assert.equal(m.sends,1);
 m.lose=true;const b=await s.refresh([[0,0]],{confirmReplacement:()=>true});assert.equal(b.status,'timeout');assert.equal(decodeH2(m.live).length,1);m.lose=false;
 assert.equal((await m.create().refresh([[0,0]])).status,'confirmed-reuse');assert.equal(m.sends,2);
});

test('operational session sends identical public request for distinct points in same privacy cell',async()=>{
 const a=mock(),b=mock();assert.equal((await a.create().refresh([[.001,.002]])).ok,true);assert.equal((await b.create().refresh([[.01,.015]])).ok,true);assert.equal(a.lastURL,b.lastURL);assert.equal(new URL(a.lastURL).searchParams.get('latitude').split(',').length,5);assert.equal(decodeH2(a.live).length,1);
});

test('generic commit ACK does not prove final inventory',async()=>{const m=mock();m.transport.sendDurableH2ForecastSnapshot=async()=>({ok:true,status:'ack'});const r=await m.create().refresh([[0,0]]);assert.equal(r.status,'commit-unverified');assert.equal(r.stage,'readback');assert.equal(r.ok,false);assert.equal(m.checks,2);});
