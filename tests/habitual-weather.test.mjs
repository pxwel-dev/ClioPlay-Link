import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {decodeSyncBundle} from '../qr-sync.js';
import {habitualForecastAreas,refreshHabitualWeather} from '../habitual-weather.js';
import {decodeH2,encodeH2,encodeH2Record} from '../forecast-h2.js';
import {ClioTransport} from '../transport.js';
import {mountWeatherControls} from '../weather-controls.js';
const NOW=1800000000000,now=()=>NOW,yes=()=>true;
const points=[[0,0]];
const units={time:'unixtime',temperature_2m:'°C',wind_speed_10m:'km/h',wind_gusts_10m:'km/h',visibility:'m',precipitation:'mm',precipitation_probability:'%',weather_code:'wmo code'};
function response(lat,lon){const start=NOW/1000-(NOW/1000)%3600,time=Array.from({length:73},(_,i)=>start+i*3600),hourly={time};Object.keys(units).slice(1).forEach((k,i)=>hourly[k]=time.map(()=>[5.3,11,20,1800,0,32,0][i]));return {latitude:lat,longitude:lon,utc_offset_seconds:0,hourly_units:units,hourly};}
function mock(){let granted=true,allowed=true,calls=0,sends=0;const transport={confirmHabitualWeather:async({isAllowed})=>{assert.ok(isAllowed());return {ok:granted};},sendDurableH2ForecastSnapshot:async(b,o)=>{sends++;assert.ok(decodeH2(b).every(r=>r[24]===2));assert.ok(o.habitualAllowed());return {ok:true};}};const fetcher=async(url,o)=>{calls++;assert.equal(o.cache,'no-store');const u=new URL(url),lats=u.searchParams.get('latitude').split(',').map(Number),lons=u.searchParams.get('longitude').split(',').map(Number);return {ok:true,json:async()=>lats.map((x,i)=>response(x,lons[i]))};};return {options:{transport,now,fetcher,isAllowed:()=>allowed,isOnlineAllowed:yes},get calls(){return calls;},get sends(){return sends;},set granted(v){granted=v;},set allowed(v){allowed=v;}};}
test('legacy QR frames remain readable by the general snapshot decoder',async()=>{
 const b=new Uint8Array(await readFile(new URL('./fixtures/habitual-tlv0c-v1.cs1',import.meta.url)));
 const out=decodeSyncBundle(b);
 assert.equal(out.habitualWeather.epoch,1);
 assert.equal(out.habitualWeather.points.length,1);
});
test('forecast areas can be selected from Link alone, with one visit per day and a 30-day window',()=>{
 const day=86400000,today=Math.floor(NOW/day);
 const home={role:'home',lat:54.98,lon:-1.72};
 const repeat={lat:53.1,lon:-1.7,routeDays:[today,today-1]};
 const sameDay={lat:53.1004,lon:-1.699,hasCoords:true,whenMs:(today-1)*day};
 const expired={...sameDay,whenMs:(today-31)*day};
 const future={...sameDay,whenMs:NOW+day};
 const noCoords={...sameDay,whenMs:(today-3)*day,hasCoords:false};
 const recent={...sameDay,whenMs:(today-2)*day};
 assert.equal(habitualForecastAreas({saved:[home],recents:[repeat],drives:[sameDay,expired,future,noCoords],now:NOW}).length,1);
 const areas=habitualForecastAreas({saved:[home,home],recents:[repeat],drives:[sameDay,recent],now:NOW});
 assert.equal(areas.length,2);
 assert.deepEqual(areas[1],habitualForecastAreas({saved:[{...repeat,role:'work'}],now:NOW})[0]);
});
test('a positive car grant precedes provider requests and empty areas are a no-op',async()=>{
 const m=mock();
 assert.equal((await refreshHabitualWeather([],m.options)).status,'no-areas');
 m.granted=false;
 assert.equal((await refreshHabitualWeather(points,m.options)).status,'habitual-disabled');
 assert.equal(m.calls,0);
 m.granted=true;
 assert.equal((await refreshHabitualWeather(points,m.options)).status,'committed');
 assert.equal(m.calls,1);
 assert.equal(m.sends,1);
});
test('withdrawal during provider response prevents a habitual send',async()=>{
 const m=mock(),base=m.options.fetcher;
 m.options.fetcher=async(...a)=>{const r=await base(...a);m.allowed=false;return r;};
 assert.equal((await refreshHabitualWeather(points,m.options)).status,'denied');
 assert.equal(m.calls,1);assert.equal(m.sends,0);
});
const rec=bank=>encodeH2Record({id:bank,lat_e4:bank,lon_e4:0,fetched:NOW/1000,start:NOW/1000-NOW/1000%3600,issue:0,bank},Array.from({length:25},()=>[10,20,40,1000,0,25,0]));
function transportMock(replies=[]){
 let seq=0;
 const t=new ClioTransport({nextSeq:()=>++seq}),packets=[];
 t._openSession=async()=>{};t.closeSession=()=>{};
 t._sendOne=async(p)=>{packets.push(p.title);return {status:replies.shift()??'ack'};};
 return {t,packets};
}
test('habitual transfer renews the Link grant after clock confirmation and rejects mixed banks',async()=>{
 const {t,packets}=transportMock();
 const sample=encodeH2([rec(2)]),opts={isAllowed:yes,habitualAllowed:yes,now:()=>NOW/1000};
 assert.equal((await t.sendDurableH2ForecastSnapshot(encodeH2([rec(1),rec(2)]),opts)).status,'habitual-disabled');
 assert.equal((await t.sendDurableH2ForecastSnapshot(sample,{...opts,replace:true})).status,'habitual-disabled');
 assert.equal((await t.sendDurableH2ForecastSnapshot(sample,{...opts,habitualAllowed:()=>false})).status,'habitual-disabled');
 assert.equal(packets.length,0);
 assert.equal((await t.confirmHabitualWeather()).status,'denied');
 assert.ok((await t.confirmHabitualWeather({isAllowed:yes})).ok);
 assert.ok((await t.sendDurableH2ForecastSnapshot(sample,opts)).ok);
 assert.match(packets[1],/^CLP3:V:L2:/);
 assert.match(packets[3],/^CLP3:V:T2:/);
 assert.match(packets[4],/^CLP3:V:L2:/);
 assert.match(packets[5],/^CLP3:V:B3:/);
 const m=transportMock(['ack','ack','nack']);
 assert.equal((await m.t.sendDurableH2ForecastSnapshot(sample,opts)).status,'habitual-disabled');
 assert.ok(!m.packets.some(s=>s.startsWith('CLP3:V:B3:')));
});
test('switching off in Link performs no receiver operation and preserves regular sync',async()=>{
 const nodes=new Map(),storage=new Map();
 let grants=0,regular=0,localClears=0;
 const root={querySelector:id=>{
  if(!nodes.has(id)){
   const events={};
   nodes.set(id,{setAttribute(k,v){this[k]=v;},addEventListener:(e,f)=>events[e]=f,fire:()=>events.click()});
  }
  return nodes.get(id);
 }};
 const transport={busy:false,sessionOpen:false,withWeatherForeground:fn=>fn(),confirmHabitualWeather:async()=>{
  grants++;return {ok:false,status:'nack'};
 },sendDurableH2ForecastSnapshot:async()=>assert.fail('habitual transfer without a grant')};
 const make=()=>mountWeatherControls({root,transport,
  storage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)},
  getStops:()=>[{lat:0,lon:0}],getHabitualAreas:()=>points,onHabitualOff:()=>localClears++,
  isOnlineAllowed:yes,isOtherBusy:()=>false,isVisible:yes,now,
  sessionFactory:()=>({forget(){},refresh:async()=>{regular++;return {ok:true,status:'committed'};}})
 });
 let c=make();
 const toggle=root.querySelector('#habitualWeatherEnable');
 assert.equal(c.habitualEnabled,false);
 toggle.fire();
 assert.equal(c.habitualEnabled,true);
 assert.equal(c.pending,true);
 assert.equal(grants,0);
 assert.equal((await c.sync()).ok,false);
 assert.equal(grants,1);
 toggle.fire();
 assert.equal(localClears,1);
 assert.equal(c.pending,false);
 assert.equal(storage.get('clp-habitual-link-state'),'off');
 c=make();
 assert.equal(c.habitualEnabled,false);
 assert.equal((await c.sync()).ok,true);
 assert.equal(grants,1);
 assert.equal(regular,2);
 storage.set('clp-habitual-link-state','revoke');
 assert.equal(make().pending,false,'legacy queued revokes now expire normally');
});
