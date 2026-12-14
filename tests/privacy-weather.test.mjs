import test from 'node:test';import assert from 'node:assert/strict';
import {privacyCell,publicForecastSites,batchCandidates,acquirePrivateBatchedForecast,ACTIVE_PRIVACY_KM} from '../batched-weather.js';
import {distanceKm} from '../adaptive-weather.js';
const points=Array.from({length:100},(_,i)=>[54+i*.01,-1+i*.012]);
test('deterministic public cell centres; dateline, poles and invalid values',()=>{
 for(const w of [5,10,20,25,50]){assert.deepEqual(privacyCell([0,180],w),privacyCell([0,-180],w));assert.deepEqual(privacyCell([90,150],w),privacyCell([90,-150],w));assert.deepEqual(privacyCell([-90,30],w),privacyCell([-90,-30],w));}
 assert.throws(()=>privacyCell([91,0],5));assert.throws(()=>privacyCell([0,0],0));assert.throws(()=>privacyCell([NaN,0],5));
});
test('sampled global displacement bounded by nominal half-diagonal plus rounding margin',()=>{
 let seed=42;const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
 for(const w of [5,10,20,25,50])for(let i=0;i<5000;i++){const p=[rnd()*180-90,rnd()*360-180],c=privacyCell(p,w);assert.ok(distanceKm(p,c)<=w/Math.sqrt(2)+1,`${p}: ${w}`);assert.ok(Math.abs(c[0])<=90&&c[1]>=-180&&c[1]<180);}
});
test('provider candidate set is independent of point order and duplicates even when over budget',()=>{
 const o={privacyKm:5,privacyStencil:true};const a=batchCandidates(points,o).sites,b=batchCandidates([...points].reverse().concat([points[0]]),o).sites;assert.deepEqual(a,b);assert.equal(a.length,16);assert.deepEqual(a,a.slice().sort((x,y)=>x[0]-y[0]||x[1]-y[1]));
});
test('distinct precise points in same cell have same stencil; fixed 16/8 cap',()=>{
 const a=[[.001,.002]],b=[[.01,.015]],o={privacyKm:5,privacyStencil:true};assert.deepEqual(publicForecastSites(a,5),publicForecastSites(b,5));assert.deepEqual(batchCandidates(a,o),batchCandidates(b,o));assert.equal(batchCandidates(a,o).sites.length,5);assert.equal(batchCandidates(points,{...o,bank:2}).sites.length,8);assert.throws(()=>batchCandidates(a,{privacyKm:0,privacyStencil:true}));
});
test('operational wrapper cannot be overridden to request precise coordinates; fail closed on denied or aborted',async()=>{
 const urls=[],fetcher=async(url,options)=>{urls.push({url,options});return {ok:false};},p=[[54.123456,-1.234567]],o={fetcher,isOnlineAllowed:()=>true,privacyKm:0,privacyStencil:false,now:()=>1800000000};
 await acquirePrivateBatchedForecast(p,o);assert.equal(urls.length,1);const q=new URL(urls[0].url).searchParams,expected=batchCandidates(p,{privacyKm:ACTIVE_PRIVACY_KM,privacyStencil:true}).sites;assert.deepEqual(q.get('latitude').split(',').map(Number),expected.map(x=>x[0]));assert.deepEqual(q.get('longitude').split(',').map(Number),expected.map(x=>x[1]));assert.equal(urls[0].options.credentials,'omit');assert.equal(urls[0].options.referrerPolicy,'no-referrer');assert.equal(urls[0].options.redirect,'error');
 await acquirePrivateBatchedForecast(p,{...o,isOnlineAllowed:()=>false});await acquirePrivateBatchedForecast(p,{...o,bank:2});const ac=new AbortController();ac.abort();await acquirePrivateBatchedForecast(p,{...o,signal:ac.signal});assert.equal(urls.length,1);
});
