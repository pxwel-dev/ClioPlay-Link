import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeSyncBundle } from '../qr-sync.js';
import { buildDriveHistory, upsertTripReceipt } from '../drive-insights.js';
import { loadCarState, loadRecents, mergeCarRecents, saveCarState, clearRecents } from '../places-store.js';
import { crc16CcittBytes, packCarPrefs, DEFAULT_CAR_PREFS } from '../protocol.js';
const EPOCH=Date.UTC(2000,0,1);
const raw=Date.UTC(2007,3,25,16,30);
const epoch=(raw-EPOCH)/1000;
const tlv=(tag,body)=>{const h=new Uint8Array(3+body.length);h[0]=tag;new DataView(h.buffer).setUint16(1,body.length,true);h.set(body,3);return h;};
function metadata(offset=7168, serial=42, version=1) {
 const b=new Uint8Array(8); const v=new DataView(b.buffer);
 b[0]=version;v.setInt16(1,offset,true);b[3]=1;v.setUint32(4,serial,true);return tlv(7,b);
}
function insights(){
 const b=new Uint8Array(55+19);const v=new DataView(b.buffer);
 v.setUint16(0,1,true);v.setUint32(2,11910,true);v.setUint32(6,750,true);v.setUint32(10,11910,true);
 b[52]=0;b[53]=0;b[54]=1;
 v.setInt32(55,5490000,true);v.setInt32(59,-160000,true);v.setUint32(63,epoch,true);
 v.setUint32(67,11910,true);v.setUint16(71,750,true);b[73]=0;
 return tlv(4,b);
}
function receipt(serial=null){
 const b=new Uint8Array(serial===null?38:42);const v=new DataView(b.buffer);
 b[0]=7;v.setUint32(1,11910,true);v.setUint32(5,750,true);v.setUint32(17,epoch+750,true);
 v.setInt32(21,5480000,true);v.setInt32(25,-170000,true);v.setInt32(29,5490000,true);v.setInt32(33,-160000,true);
 if(serial!==null)v.setUint32(38,serial,true);
 return tlv(5,b);
}
function packet(...tlvs){
 const len=29+tlvs.reduce((n,t)=>n+t.length,0)+2;
 const b=new Uint8Array(len);b.set([67,83,1,4,4,5,1,71,66]);b.set(packCarPrefs(DEFAULT_CAR_PREFS),17);
 let p=29;for(const t of tlvs){b.set(t,p);p+=t.length;}
 new DataView(b.buffer).setUint16(p,crc16CcittBytes(b.subarray(0,p)),true);return b;
}
test('rescanning a summary keeps separate trip dates and never assigns a visit time to QR destinations', () => {
  const data = new Map();
  const storage = {getItem: k => data.get(k), setItem: (k,v) => data.set(k,v), removeItem: k => data.delete(k)};
  const body = new Uint8Array(14);
  body[0] = 1;
  const view = new DataView(body.buffer);
  view.setInt32(1, 5420000, true);
  view.setInt32(5, -123000, true);
  body[9] = 4;
  body.set(new TextEncoder().encode('Park'), 10);
  const later = receipt(43);
  new DataView(later.buffer).setUint32(3 + 17, epoch + 750 + 86400, true);
  for (const r of [receipt(42), later, later]) {
    const d = decodeSyncBundle(packet(metadata(), insights(), r, tlv(3, body)));
    const car = loadCarState(storage);
    car.insights = d.insights;
    car.tripLog = upsertTripReceipt(car.tripLog, d.lastTrip);
    saveCarState(storage, car);
    mergeCarRecents(storage, d.recents);
  }
  const recents = loadRecents(storage, loadCarState(storage));
  assert.deepEqual(recents.map(p => [p.name, p.at]), [['Park', 0]]);
  const times = () => buildDriveHistory(loadCarState(storage)).drives.map(d => d.whenMs);
  const expected = [raw + 750000 + 86400000, raw + 750000];
  assert.deepEqual(times(), expected);
  clearRecents(storage);
  assert.deepEqual(times(), expected);
});

test('new CS1 metadata and committed receipt serial remain raw',()=>{
 const d=decodeSyncBundle(packet(metadata(),insights(),receipt(42)));
 assert.ok(d);assert.equal(d.dateOffsetDays,7168);assert.equal(d.insights.journeyCount,1);
 assert.equal(d.insights.recentDrives[0].departMs,raw);assert.equal(d.insights.recentDrives[0].journeySerial,42);
 assert.equal(d.lastTrip.endMs,raw+750000);assert.equal(d.lastTrip.journeySerial,42);
});
test('legacy bundles decode without offset or IDs, and section order is irrelevant',()=>{
 const legacy=decodeSyncBundle(packet(insights(),receipt()));
 assert.equal(legacy.dateOffsetDays,null);assert.equal(legacy.lastTrip.journeySerial,0);
 assert.equal(legacy.insights.recentDrives[0].journeySerial,0);
 const reordered=decodeSyncBundle(packet(receipt(42),insights(),metadata(-7)));
 assert.equal(reordered.dateOffsetDays,-7);assert.equal(reordered.insights.recentDrives[0].journeySerial,42);
});
test('unknown version and invalid offset are ignored without losing valid data',()=>{
 for(const m of [metadata(7168,42,2), metadata(20001)]){
  const d=decodeSyncBundle(packet(m,insights(),receipt()));assert.ok(d);assert.equal(d.dateOffsetDays,null);
  assert.equal(d.insights.recentDrives[0].journeySerial,0);
 }
});
test('corrupt bundle CRC is rejected',()=>{const b=packet(metadata(),insights());b[30]^=1;assert.equal(decodeSyncBundle(b),null);});

// Body captured directly from tests/qr-sync.c (PACE_FIXTURE=path).
import { readFileSync } from 'node:fs';
import { decodePaceDetails, paceDisplay, supportKey } from '../pace.js';
const paceBody = new Uint8Array(readFileSync(new URL('./fixtures/pace-tlv08-v1.bin', import.meta.url)));
test('native pace fixture decodes exact class counts and authoritative fallback multipliers',()=>{
 const d=decodeSyncBundle(packet(tlv(8,paceBody),insights()));
 assert.equal(d.paceDetails.rows.length,8);
 assert.deepEqual(d.paceDetails.rows[1],{id:1,count:12,rawQ8:240,warmQ8:246,coldQ8:246,coldCount:0,warmCap:false,coldCap:false});
 assert.equal(d.paceDetails.rows[2].coldCount,6);
 assert.equal(d.paceDetails.rows[2].warmQ8,256);
 assert.equal(d.paceDetails.rows[2].coldQ8,273);
 assert.equal(d.paceDetails.rows[3].count,0);
 assert.equal(paceDisplay(d.paceDetails.rows[3]).observed,null);
 assert.deepEqual([0,3,4,31,32].map(supportKey),['pace_not_learned','pace_collecting','pace_active','pace_active','pace_established']);
 assert.deepEqual(paceDisplay({rawQ8:384,count:32,warmQ8:358,coldQ8:358}),{observed:'-33.3%',warm:'+39.8%',cold:'+39.8%',support:'pace_established'});
});
test('malformed, duplicate, unsupported and opt-out pace extension does not damage legacy sections',()=>{
 const corruptions=[ [0,2], [1,7], [2,3], [3,7], [4,4], [15,1] ];
 for(const [index,value] of corruptions){
   const body=paceBody.slice();body[index]=value;
   const d=decodeSyncBundle(packet(insights(),tlv(8,body)));
   assert.equal(d.paceDetails,null);assert.equal(d.insights.journeyCount,1);
 }
 assert.equal(decodeSyncBundle(packet(insights(),tlv(8,paceBody.slice(0,-1)))).paceDetails,null);
 assert.equal(decodeSyncBundle(packet(tlv(8,paceBody),insights(),tlv(8,paceBody))).paceDetails,null);
 assert.equal(decodeSyncBundle(packet(insights())).paceDetails,null);
 const disabled=packet(tlv(8,paceBody));disabled[3]=0;
 new DataView(disabled.buffer).setUint16(disabled.length-2,crc16CcittBytes(disabled.subarray(0,-2)),true);
 assert.equal(decodeSyncBundle(disabled).paceDetails,null);
});
