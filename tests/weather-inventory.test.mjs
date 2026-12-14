import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {decodeSyncBundle} from '../qr-sync.js';
import {crc16CcittBytes} from '../protocol.js';
const native=new Uint8Array(readFileSync(new URL('./fixtures/weather-inventory-v1.cs1',import.meta.url)));
const crc=b=>{new DataView(b.buffer).setUint16(b.length-2,crc16CcittBytes(b.subarray(0,-2)),true);return b;};
const sections=[];for(let p=29;p+3<=native.length-2;){const n=native[p+1]+256*native[p+2];sections.push({tag:native[p],p,n});p+=3+n;}
const inv=sections.find(x=>x.tag===13),weather=sections.find(x=>x.tag===10);
test('native weather inventory is a coordinate-free snapshot with actual route rain coverage',()=>{
 assert.deepEqual(decodeSyncBundle(native).weatherInventory,{format:3,ready:true,clock:true,activeRoute:true,habitual:false,dynamic:1,habits:0,freshDynamic:1,freshHabitual:0,coverage:100,newestMinutes:1,oldestMinutes:1});
 assert.equal(inv.n,12);assert.ok(inv.p<sections.find(x=>x.tag===2).p);
});
test('unknown or inconsistent inventory is ignored, and duplicate/opt-out clears it',()=>{
 for(const [offset,value] of [[0,2],[1,5],[3,17],[5,2],[7,101],[8,255]]){const b=native.slice();b[inv.p+3+offset]=value;assert.equal(decodeSyncBundle(crc(b)).weatherInventory??null,null);}
 const b=native.slice();b[weather.p+4]=0;assert.equal(decodeSyncBundle(crc(b)).weatherInventory,null);
 const dup=new Uint8Array(native.length+inv.n+3);dup.set(native.subarray(0,-2));dup.set(native.subarray(inv.p,inv.p+3+inv.n),native.length-2);assert.equal(decodeSyncBundle(crc(dup)),null);
});
