import test from 'node:test';
import assert from 'node:assert/strict';
import {sampleForecastRoute,distanceKm,normalizeForecast,crc32,fetchForecastBank} from '../adaptive-weather.js';
import * as protocol from '../protocol.js';
import {ClioTransport} from '../transport.js';
const NOW=1800000000, START=NOW-NOW%3600;
const fields=['temperature_2m','wind_speed_10m','wind_gusts_10m','visibility','precipitation','precipitation_probability','weather_code'];
const units=['°C','km/h','km/h','m','mm','%','wmo code'];
function provider(lat=0,lon=0){const h={time:Array.from({length:73},(_,i)=>START+i*3600)},u={time:'unixtime'};fields.forEach((f,i)=>{h[f]=h.time.map(()=>[5,10,20,2000,1,30,3][i]);u[f]=units[i];});return {latitude:lat,longitude:lon,utc_offset_seconds:0,hourly:h,hourly_units:u};}
const accept=()=>true;
const options={isOnlineAllowed:accept,now:()=>NOW};
const response=x=>({ok:true,json:async()=>x});
test('shared CRC and route sampling preserve dateline, bounds and geometry',()=>{assert.equal(crc32(new TextEncoder().encode('123456789')),0xcbf43926);const samples=sampleForecastRoute([[0,179.9],[0,-179.9]]);assert.ok(samples.every(p=>Math.abs(p[1])>179));assert.ok(samples.every((p,i)=>!i||distanceKm(samples[i-1],p)<=10.000001));assert.throws(()=>sampleForecastRoute([[0,0],[0,180]]));});
test('provider units, interval mean, severe omission and missing',()=>{const p=provider();p.hourly.precipitation[7]=null;p.hourly.weather_code[8]=95;p.hourly.temperature_2m[0]=null;const {anchor:a,skippedSevere}=normalizeForecast(p,[0,0],NOW);assert.equal(a.knots[0][0],null);assert.equal(a.knots[0][4],null);assert.equal(a.knots[7][4],null);assert.equal(skippedSevere,1);assert.equal(a.issue,0);p.hourly_units.visibility='km';assert.throws(()=>normalizeForecast(p,[0,0],NOW));assert.throws(()=>normalizeForecast(provider(),[50,50],NOW));});
test('explicit consent blocks requests, including habitual before inspecting data',async()=>{const points=new Proxy([],{get(){throw Error('inspected');}});const no=async()=>{throw Error('called');};assert.equal((await fetchForecastBank(points,{fetcher:no})).status,'denied');assert.equal((await fetchForecastBank(points,{...options,bank:2,fetcher:no})).status,'denied');});
test('one batch with explicit UTC and units, partial errors, deduplication',async()=>{let calls=0;const r=await fetchForecastBank([[0,0],[0,.01],[0,1]],{...options,fetcher:async(url,opt)=>{calls++;const u=new URL(url);assert.equal(u.searchParams.get('latitude'),'0.00,0.00,0.00');assert.equal(u.searchParams.get('timeformat'),'unixtime');assert.equal(u.searchParams.get('forecast_days'),'3');assert.equal(opt.cache,'no-store');assert.equal(opt.credentials,'omit');return response([provider(),provider(),{error:true}]);}});assert.equal(calls,1);assert.equal(r.status,'partial');assert.equal(r.anchors.length,1);assert.equal(r.failed,1);assert.equal(r.anchors[0].fetched,NOW);});
test('duplicate provider grid with conflicting data is rejected',async()=>{const p=provider();p.hourly.temperature_2m[0]=8;const r=await fetchForecastBank([[0,0],[0,.01]],{...options,fetcher:async()=>response([provider(),p])});assert.equal(r.status,'failed');assert.equal(r.failed,2);});
test('revocation during fetch, network failure, malformed count and regressing clock',async()=>{let consent=true;const r=await fetchForecastBank([[0,0]],{...options,isOnlineAllowed:()=>consent,fetcher:async()=>{consent=false;return response(provider());}});assert.equal(r.status,'denied');for(const f of [async()=>{throw Error('network');},async()=>response([])])assert.equal((await fetchForecastBank([[0,0]],{...options,fetcher:f})).status,'failed');let count=0;assert.equal((await fetchForecastBank([[0,0]],{...options,now:()=>NOW-(count++),fetcher:async()=>response(provider())})).status,'failed');});
test('unpublished WFC1 wire sender and packet builders are retired',()=>{
  assert.equal(typeof ClioTransport.prototype.sendForecastSnapshot,'undefined');
  for(const name of ['buildForecastProbe','buildForecastBegin','buildForecastChunk','buildForecastCommit'])assert.equal(typeof protocol[name],'undefined');
});

test('same grid with conflicting retained 48-hour validation evidence is rejected',async()=>{const p=provider();p.hourly.temperature_2m[48]=8;const r=await fetchForecastBank([[0,0],[0,.01]],{...options,includeHourly:true,fetcher:async()=>response([provider(),p])});assert.equal(r.status,'failed');assert.equal(r.failed,2);});
