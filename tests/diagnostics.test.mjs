import test from 'node:test';
import assert from 'node:assert/strict';
import {LocalDiagnostics} from '../diagnostics.js';
import {ClioTransport} from '../transport.js';
test('opt-in bounded local diagnostics never copy payloads, names, coordinates or unknown strings',()=>{
 const d=new LocalDiagnostics();d.record('burst',{status:'ack'});assert.equal(d.snapshot().events.length,0);d.enable(true);
 for(let i=0;i<140;i++)d.record('packet',{status:'ack',stage:'chunk',done:i,lat:54.98,name:'secret',title:'private',rttMs:42});
 const x=d.snapshot();assert.equal(x.events.length,128);assert.equal(x.events[0].sequence,13);assert.ok(!JSON.stringify(x).includes('secret'));assert.equal(x.events[0].lat,undefined);
 d.record('burst',{status:'secret',stage:'private'});assert.equal(d.snapshot().events.at(-1).status,'other');d.enable(false);assert.equal(d.snapshot().events.length,0);
});
test('actual burst records allowlisted outcome and diagnostic failures do not change transport',async()=>{
 const d=new LocalDiagnostics();d.enable(true);const t=new ClioTransport({audioEl:{pause(){}},nextSeq:()=>1,diagnostics:d});
 const r=await t._runBurst(async()=>({ok:true,status:'ack',name:'private'}));assert.equal(r.ok,true);assert.equal(d.snapshot().events[0].status,'ack');assert.equal(d.snapshot().events[0].name,undefined);
 t.diagnostics={record(){throw Error('diagnostic failure')}};assert.equal((await t._runBurst(async()=>({ok:true,status:'ack'}))).ok,true);
});
