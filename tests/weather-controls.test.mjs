import test from 'node:test';
import assert from 'node:assert/strict';
import {forecastCorridor,mountWeatherControls} from '../weather-controls.js';
import {distanceKm} from '../adaptive-weather.js';
import {weatherText as t} from '../weather-controls.js';
function fake(initial=[],scanned=null){
 const nodes=new Map(),values=new Map(initial);let options,usedPoints,calls=0,clears=0,forgot=0,cancelled=0,confirm=false,visible=true,result={ok:true,status:'committed',plan:{selectedAnchors:1}},pending=null,passed;
 const root={querySelector:id=>{if(!nodes.has(id)){const events={};nodes.set(id,{checked:false,disabled:false,setAttribute(k,v){this[k]=v;},textContent:'',addEventListener:(e,f)=>events[e]=f,fire:e=>events[e]()});}return nodes.get(id);}};
 const transport={busy:false,sessionOpen:false,cancel(){cancelled++;},withWeatherForeground:fn=>fn()};
 const controls=mountWeatherControls({root,transport,storage:{getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)},getStops:()=>[{lat:0,lon:0}],getScannedRegions:()=>scanned,isOnlineAllowed:()=>true,isOtherBusy:()=>false,isVisible:()=>visible,confirmAction:()=>confirm,sessionFactory:o=>{options=o;return {forget(){forgot++;},async refresh(points,opts){calls++;usedPoints=points;passed=opts;return pending?await pending:result;},async clear(){clears++;return {ok:true};}};}});
 return {controls,transport,options,values,node:id=>root.querySelector('#adaptiveWeather'+id),habitToggle:root.querySelector('#habitualWeatherEnable'),get calls(){return calls;},get clears(){return clears;},get forgot(){return forgot;},get cancelled(){return cancelled;},get passed(){return passed;},get usedPoints(){return usedPoints;},set confirm(v){confirm=v;},set visible(v){visible=v;},set pending(v){pending=v;},set result(v){result=v;}};
}
test('corridor is bounded, dateline safe and preserves one-point urban forecast',()=>{
 assert.deepEqual(forecastCorridor([{lat:54.9,lon:-1.6}]),[[54.9,-1.6]]);
 const p=forecastCorridor([{lat:10,lon:179},{lat:10,lon:-179}]);assert.ok(p.length>10);assert.ok(p.every(q=>Math.abs(q[1])>178));for(let i=1;i<p.length;i++)assert.ok(distanceKm(p[i-1],p[i])<=10.001);
 assert.throws(()=>forecastCorridor([]));assert.throws(()=>forecastCorridor([{lat:91,lon:0}]));
});
test('default on, no implicit phone storage and cache clear waits for Sync to Car',async()=>{
 const f=fake();assert.equal(f.calls,0);assert.equal(f.options.isAllowed(),true);assert.equal(f.options.isStorageAllowed(),false);
 const old=fake([['clp-adaptive-weather-optin','0']]);assert.equal(old.options.isAllowed(),false);
 const prior=fake([['clp-adaptive-weather-storage','1']]);assert.equal(prior.options.isStorageAllowed(),true);
 await f.controls.sync();assert.equal(f.calls,1);assert.equal(f.node('Status').textContent,'');
 f.node('Clear').fire('click');assert.equal(f.controls.pending,false);
 f.confirm=true;f.node('Clear').fire('click');
 assert.equal(f.clears,0);assert.equal(f.controls.pending,true);
 await f.controls.sync();assert.equal(f.clears,1);assert.equal(f.calls,1);
 assert.equal(f.values.get('clp-weather-clear-pending'),'0');
 f.node('Enable').fire('click');assert.equal(f.options.isAllowed(),false);
 assert.equal(f.options.isStorageAllowed(),false);assert.equal(f.controls.preferencePending,true);
 assert.equal(f.clears,1);assert.ok(f.forgot>=1);
});
test('turning off phone storage forgets forecasts without touching the car',async()=>{
 const f=fake([['clp-adaptive-weather-storage','1']]);
 assert.equal(f.node('Storage')['aria-checked'],'true');
 await f.node('Storage').fire('click');
 assert.equal(f.node('Storage')['aria-checked'],'false');
 assert.equal(f.options.isStorageAllowed(),false);
 assert.equal(f.forgot,1);
 assert.equal(f.clears,0);
});
test('a cache clear takes priority over sending new habitual forecasts',async()=>{
 const f=fake();
 f.confirm=true;
 f.node('Clear').fire('click');
 f.habitToggle.fire('click');
 f.transport.confirmHabitualWeather=async()=>assert.fail('a cache clear must not request forecasts');
 assert.equal((await f.controls.sync()).ok,true);
 assert.equal(f.values.get('clp-habitual-link-state'),'on');
 assert.equal(f.controls.pending,true);
 assert.equal(f.clears,1);
 assert.equal(f.calls,0,'a clear stays clear for that sync');
});
test('explicit Sync to Car uses its itinerary and refuses background work',async()=>{
 const cells=[[0,0],[.1,.4],[.3,-.5]];
 const f=fake([],cells);
 await f.controls.sync([{lat:1,lon:2}]);assert.deepEqual(f.usedPoints,[[1,2]]);
 await f.controls.sync();assert.deepEqual(f.usedPoints,cells);
 f.visible=false;await f.controls.sync([{lat:3,lon:4}]);assert.equal(f.calls,2);
});
test('cancel or hiding aborts a refresh without revoking persistent opt-in',async()=>{
 const f=fake();let resolve;f.pending=new Promise(r=>resolve=r);
 const run=f.controls.sync();await new Promise(setImmediate);
 assert.equal(f.controls.busy,true);assert.equal(f.node('Cancel').hidden,false);assert.equal(f.passed.signal.aborted,false);
 f.visible=false;f.controls.stop();
 assert.equal(f.passed.signal.aborted,true);assert.equal(f.options.isAllowed(),true);assert.equal(f.cancelled,1);
 resolve({status:'denied'});await run;
 assert.equal(f.controls.busy,false);assert.equal(f.node('Cancel').hidden,true);assert.equal(f.node('Status').textContent,'');
});
test('a local weather change waits for Sync to Car and cancels in-flight acquisition',async()=>{
 const f=fake();let remote=true,writes=0,finish,reads=0;
 f.transport.syncWeatherPreference=fn=>fn({read:async()=>{reads++;return remote;},write:async(_,to)=>{writes++;remote=to;return true;}});
 f.pending=new Promise(resolve=>{finish=resolve;});
 const task=f.controls.sync();await new Promise(setImmediate);
 f.node('Enable').fire('click');
 assert.equal(f.passed.signal.aborted,true);assert.equal(f.controls.preferencePending,true);
 assert.equal(writes,0);assert.equal(reads,1);
 finish({status:'denied'});await task;
 assert.equal(f.node('Status').textContent,'');assert.equal(f.controls.preferencePending,true);
 await f.controls.sync();
 assert.equal(remote,false);assert.equal(writes,1);assert.equal(f.clears,1);
 assert.equal(f.controls.preferencePending,false);
});
test('replacement during Sync to Car is authorised automatically in foreground and denied when hidden',async()=>{
 const f=fake();await f.controls.sync();
 assert.equal(f.passed.confirmReplacement(),true);
 assert.equal(f.passed.confirmUnknownReplacement(),true);
 f.visible=false;
 assert.equal(f.passed.confirmReplacement(),false);
 assert.equal(f.passed.confirmUnknownReplacement(),false);
});

test('native off adopted from QR, local opt-out persists against stale QR and restarts',async()=>{
 const f=fake();assert.equal(f.controls.acceptCarPreference(false),true);assert.equal(f.controls.enabled,false);assert.equal(f.options.isAllowed(),false);assert.equal(f.values.get('clp-adaptive-weather-optin'),'0');assert.equal(f.controls.preferencePending,false);
 assert.equal(f.controls.acceptCarPreference(true),true);assert.equal(f.controls.enabled,true);
 f.node('Enable').fire('click');assert.equal(f.controls.preferencePending,true);assert.equal(f.controls.acceptCarPreference(true),false);assert.equal(f.controls.enabled,false);
 const restarted=fake([...f.values]);assert.equal(restarted.controls.preferencePending,true);assert.equal(restarted.controls.enabled,false);
 let remote=true,writes=0;const io={read:async()=>remote,write:async(a,b)=>{assert.equal(a,remote);remote=b;writes++;return true;}};
 assert.equal(await restarted.controls.reconcilePreference(io),false);assert.equal(remote,false);assert.equal(writes,1);assert.equal(restarted.controls.preferencePending,false);
});
test('pending explicit enable survives failed write and lost ACK; no overwrite without positive readback',async()=>{
 const f=fake([['clp-adaptive-weather-optin','0'],['clp-weather-pref-pending','0']]);f.node('Enable').fire('click');assert.equal(f.controls.enabled,true);let remote=false;
 assert.equal(await f.controls.reconcilePreference({read:async()=>null,write:async()=>{throw Error('must not write');}}),false);assert.equal(f.controls.preferencePending,true);
 assert.equal(await f.controls.reconcilePreference({read:async()=>remote,write:async(a,b)=>{remote=b;return false;}}),false);assert.equal(f.controls.preferencePending,true);
 assert.equal(await f.controls.reconcilePreference({read:async()=>remote,write:async()=>{throw Error('duplicate write');}}),true);assert.equal(f.controls.preferencePending,false);
});
test('Sync to Car honours native setting before any provider work',async()=>{
 const f=fake();let remote=false,read=0;
 f.transport.syncWeatherPreference=fn=>fn({read:async()=>{read++;return remote;},write:async()=>{throw Error('unexpected write');}});
 await f.controls.sync([{lat:1,lon:2}]);assert.equal(read,1);assert.equal(f.calls,0);assert.equal(f.controls.enabled,false);assert.equal(f.clears,1);
 remote=true;assert.equal(await f.controls.reconcilePreference({read:async()=>remote,write:async()=>false}),true);await f.controls.sync([{lat:1,lon:2}]);assert.equal(f.calls,1);
 remote=null;await f.controls.sync();assert.equal(f.calls,1);
});
test('in-flight preference read cannot overwrite newer local opt-out',async()=>{
 const f=fake();let resolve;const task=f.controls.reconcilePreference({read:()=>new Promise(r=>resolve=r),write:async()=>{throw Error('stale write');}});f.node('Enable').fire('click');resolve(true);assert.equal(await task,false);assert.equal(f.controls.enabled,false);assert.equal(f.controls.preferencePending,true);
});

test('an immediate explicit retry is allowed after a failed transfer',async()=>{
 const f=fake();
 f.result={ok:false,status:'timeout'};
 assert.equal((await f.controls.sync([{lat:1,lon:2}])).ok,false);
 f.result={ok:true,status:'committed',plan:{selectedAnchors:1}};
 assert.equal((await f.controls.sync([{lat:1,lon:2}])).ok,true);
 assert.equal(f.calls,2);
});
test('Sync to Car keeps local hourly coverage with no destination or a scanned route',async()=>{
 const f=fake(),origin={lat:53.4,lon:-2.3},regions=[[54,-3],[55,-2]];
 const result=await f.controls.sync([],{requestOrigin:async()=>origin});
 assert.equal(result.dynamic.status,'committed');
 assert.deepEqual(f.usedPoints,[[53.4,-2.3]]);
 await f.controls.sync([],{origin,regions});
 assert.deepEqual(f.usedPoints,[[53.4,-2.3],[54,-3],[55,-2]]);
 const stops=[{lat:53.6,lon:-2.2}];
 await f.controls.sync(stops,{origin});
 assert.deepEqual(f.usedPoints,forecastCorridor([origin,...stops]));
 assert.equal(stops.length,1);
 assert.equal((await f.controls.sync([],{requestOrigin:async()=>null})).ok,false);
 assert.equal(f.calls,3);
});
test('unconfirmed preference or backgrounding during location lookup stops forecast sync',async()=>{
 const f=fake();
 f.transport.syncWeatherPreference=async()=>false;
 assert.equal((await f.controls.sync([],{requestOrigin:()=>assert.fail()})).ok,false);
 delete f.transport.syncWeatherPreference;
 const result=await f.controls.sync([],{requestOrigin:()=>{f.visible=false;return {lat:1,lon:2};}});
 assert.equal(result.status,'cancelled');
 assert.equal(f.calls,0);
});
