import test from 'node:test';import assert from 'node:assert/strict';
import {fetchOpenMeteoWeather,currentWeatherRegion} from '../weather.js';
import {weatherFetchGuard} from '../weather-network.js';
import {decodeSyncBundle} from '../qr-sync.js';
import {DEFAULT_CAR_PREFS,packCarPrefs,crc16CcittBytes} from '../protocol.js';
import {ClioTransport} from '../transport.js';
const current={temperature_2m:4,weather_code:65,wind_speed_10m:35,wind_gusts_10m:50,visibility:4000,precipitation:6.2};
const response=(lat,lon,cur=current)=>Response.json({latitude:lat,longitude:lon,current:cur});
test('legacy weather coarsens before URL construction; same-cell request equivalence',async()=>{
 const calls=[],fetcher=async(url,opt)=>{calls.push({url,opt});const q=new URL(url).searchParams;return response(Number(q.get('latitude')),Number(q.get('longitude')));};
 const a=[.001,.002],b=[.01,.015];assert.deepEqual(currentWeatherRegion(...a),currentWeatherRegion(...b));
 assert.ok(await fetchOpenMeteoWeather(...a,fetcher));assert.ok(await fetchOpenMeteoWeather(...b,fetcher));assert.equal(calls.length,2);assert.equal(calls[0].url,calls[1].url);
 const u=new URL(calls[0].url);assert.equal(u.searchParams.get('latitude'),'0.00');assert.equal(u.searchParams.get('longitude'),'0.00');
 for(const {opt} of calls){assert.equal(opt.cache,'no-store');assert.equal(opt.credentials,'omit');assert.equal(opt.redirect,'error');assert.equal(opt.referrerPolicy,'no-referrer');}
 assert.deepEqual(currentWeatherRegion(0,180),currentWeatherRegion(0,-180));
});
test('legacy denied or aborted never calls provider; revoke during response cannot publish',async()=>{
 let n=0,allowed=true;const fetcher=async()=>{n++;allowed=false;return response(0,0);};const ac=new AbortController();ac.abort();
 assert.equal(await fetchOpenMeteoWeather(0,0,fetcher,{signal:ac.signal}),null);assert.equal(await fetchOpenMeteoWeather(0,0,fetcher,{isAllowed:()=>false}),null);assert.equal(n,0);
 assert.equal(await fetchOpenMeteoWeather(0,0,fetcher,{isAllowed:()=>allowed}),null);assert.equal(n,1);
 assert.equal(await fetchOpenMeteoWeather(91,0,fetcher),null);assert.equal(n,1);
});
test('legacy rejects missing/remote model location and incomplete current readings rather than inventing clear conditions',async()=>{
 for(const r of [Response.json({current}),response(20,20),response(0,0,{...current,visibility:null}),response(0,0,{...current,weather_code:null})])assert.equal(await fetchOpenMeteoWeather(0,0,async()=>r),null);
});
test('shared provider guard honours 429/503 Retry-After, does not retry and cannot call during cooldown',async()=>{
 let t=1000,n=0,status=429;const f=weatherFetchGuard(async()=>{n++;return new Response(null,{status,headers:{'Retry-After':'120'}});},()=>t);
 assert.equal((await f('https://api.open-meteo.com/')).status,429);await assert.rejects(f('https://api.open-meteo.com/'));assert.equal(n,1);t+=120000;status=200;assert.equal((await f('https://api.open-meteo.com/')).status,200);assert.equal(n,2);
 status=503;await f('https://api.open-meteo.com/');await assert.rejects(f('https://api.open-meteo.com/'));assert.equal(n,3);
});
test('legacy send-time gate prevents stale prepared W packet after user opts out',async()=>{
 let sent=0;const tx={cancelled:false,clp3Confirmed:true,isWeatherAllowed:()=>false,nextSeq:()=>1,_sendOne:async()=>{sent++;}};
 await ClioTransport.prototype._sendWeatherInOpenSession.call(tx,{cond:0,tempC:12,windKmh:0,visKm:10,hazMask:0,ttlMin:60,summary:'Clear'});assert.equal(sent,0);
});
function bundle(cells){const sec=new Uint8Array(2+4*cells.length),v=new DataView(sec.buffer);sec[0]=1;sec[1]=cells.length;cells.forEach(([a,b],i)=>{v.setInt16(2+i*4,a,true);v.setInt16(4+i*4,b,true);});const b=new Uint8Array(29+3+sec.length+2);b.set([67,83,1,0,5,0,0,45,45]);b.set(packCarPrefs(DEFAULT_CAR_PREFS),17);b.set([9,sec.length,0],29);b.set(sec,32);new DataView(b.buffer).setUint16(b.length-2,crc16CcittBytes(b.subarray(0,-2)),true);return b;}
test('optional native current-road-leg cell summary is canonical, bounded and not raw route order',()=>{
 assert.deepEqual(decodeSyncBundle(bundle([[0,-18000],[1,2],[9000,0]])).weatherRouteRegions,[[0,-180],[.01,.02],[90,0]]);
 for(const cells of [[[0,18000]],[[9001,0]],[[1,2],[1,2]],[[1,2],[0,0]],Array.from({length:17},(_,i)=>[i,0])])assert.equal(decodeSyncBundle(bundle(cells)).weatherRouteRegions,null);
});

test('weather setting QR TLV is versioned, optional and rejects duplicate',()=>{
 const base=bundle([[0,0]]);
 function append(...sections){const p=Uint8Array.from(sections.flat()),b=new Uint8Array(base.length+p.length);b.set(base.subarray(0,-2));b.set(p,base.length-2);new DataView(b.buffer).setUint16(b.length-2,crc16CcittBytes(b.subarray(0,-2)),true);return b;}
 assert.equal(decodeSyncBundle(base).weatherEnabled,null);assert.equal(decodeSyncBundle(append([10,2,0,1,0])).weatherEnabled,false);assert.equal(decodeSyncBundle(append([10,2,0,1,1])).weatherEnabled,true);assert.equal(decodeSyncBundle(append([10,2,0,2,1])).weatherEnabled,null);assert.equal(decodeSyncBundle(append([10,2,0,1,2])).weatherEnabled,null);assert.equal(decodeSyncBundle(append([10,2,0,1,1],[10,2,0,1,0])),null);
 assert.deepEqual(decodeSyncBundle(append([10,2,0,1,0])).weatherRouteRegions,[[0,0]]);
});
test('Bluetooth preference read requires positive ACK, timeout or two NACKs never infer disabled',async()=>{
 const proto=ClioTransport.prototype;let seen=[],statuses=['nack','ack'];const tx={cancelled:false,getForceLegacy:()=>false,nextSeq:()=>1,_sendOne:async pkt=>{seen.push(pkt.title);return {status:statuses.shift()};}};
 assert.equal(await proto._readWeatherPreferenceInOpenSession.call(tx),false);assert.equal(seen.length,2);statuses=['timeout'];assert.equal(await proto._readWeatherPreferenceInOpenSession.call(tx),null);statuses=['nack','nack'];assert.equal(await proto._readWeatherPreferenceInOpenSession.call(tx),null);statuses=['ack'];assert.equal(await proto._readWeatherPreferenceInOpenSession.call(tx),true);
});
test('lazy legacy request runs only after positive preference reconciliation; navigation survives weather failure',async()=>{
 let fetched=0,sent=0,allowed=false;const tx={cancelled:false,clp3Confirmed:true,isWeatherAllowed:()=>allowed,nextSeq:()=>1,_weatherPreferenceIO:()=>({}),reconcileWeatherPreference:async()=>allowed,_sendOne:async()=>{sent++;}};
 const get=async()=>{fetched++;return {cond:0,tempC:12,windKmh:0,visKm:10,hazMask:0,ttlMin:60,summary:'Clear'};};
 await ClioTransport.prototype._sendWeatherInOpenSession.call(tx,get);assert.equal(fetched,0);allowed=true;await ClioTransport.prototype._sendWeatherInOpenSession.call(tx,get);assert.equal(fetched,1);assert.equal(sent,1);
 await ClioTransport.prototype._sendWeatherInOpenSession.call(tx,async()=>{throw Error('network');});assert.equal(sent,1);
});
