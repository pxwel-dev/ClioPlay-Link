import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {decodeSyncBundle} from "../qr-sync.js";
import {crc16CcittBytes} from "../protocol.js";
import {comparableTrips,decodeDynamics,rate} from "../driving-dynamics.js";
import {upsertTripReceipt,buildDriveHistory} from "../drive-insights.js";

// Produced by ClioPlay tests/driving-profile.c with a fixture output path.
const fixture = new Uint8Array(readFileSync(new URL("./fixtures/driving-profile-v1.cs1",import.meta.url)));
function withChecksum(b) {
  new DataView(b.buffer).setUint16(b.length-2,crc16CcittBytes(b.subarray(0,-2)),true);
  return b;
}
function section(b,tag){
  for(let p=29;p<b.length-2;){
    const n=b[p+1]+256*b[p+2];
    if(b[p]===tag)return b.subarray(p+3,p+3+n);
    p+=3+n;
  }
}
test("native v6.5 QR distinguishes profile, periods, GPS intervals and receipt",()=>{
  const b=decodeSyncBundle(fixture),p=b.insights.dynamics,s=b.lastTrip.dynamics;
  assert.equal(p.drives,12);assert.equal(p.stats.sharp,12);
  assert.equal(p.stats.queue,45);assert.equal(p.stats.corner,48);
  assert.equal(s.sharp,1);assert.equal(s.stops,3);
  assert.equal(b.lastTrip.movingS,125);
  assert.deepEqual(s.runs,[30,60,20,20,31,62,19,19]);
  assert.equal(p.periods[0].n,7);assert.equal(p.periods[4].n,12);
  assert.equal(p.groups[2].up,27);assert.equal(p.groups[2].down,24);
  assert.equal(rate(1,160934,true),"1.0");assert.equal(rate(1,100000,false),"1.0");
  assert.equal(rate(0,0,true),"—");
});
test("rescan and older snapshots cannot multiply or erase a receipt",()=>{
  const {lastTrip,insights}=decodeSyncBundle(fixture);
  let log=upsertTripReceipt([],lastTrip);
  log=upsertTripReceipt(log,lastTrip);
  log=upsertTripReceipt(log,{...lastTrip,dynamics:undefined});
  assert.equal(log.length,1);
  const history=buildDriveHistory({tripLog:log,insights});
  assert.equal(history.drives.filter(d=>d.receipt).length,1);
  assert.equal(history.drives.find(d=>d.receipt).receipt.dynamics.stops,3);
  const previous={...lastTrip,endMs:lastTrip.endMs-86400000};
  assert.deepEqual(comparableTrips(lastTrip,[lastTrip,previous,
    {...previous,startLat:0},{...previous,endLon:0},{...previous,endMs:null}]),[previous]);
});
test("invalid, duplicate and unknown dynamics data are optional, never matched by scan date",()=>{
  const raw=section(fixture,18);
  assert.equal(raw.length,214);
  for (let n=0;n<raw.length;n++) assert.equal(decodeDynamics(raw.slice(0,n)),null);
  const core=raw.slice(0,155);core[1]=0;
  assert.equal(decodeDynamics(core).trip,null);
  for(const i of [0,1,10,14,36,53,213]){
    const bad=fixture.slice();section(bad,18)[i]=255;
    const out=decodeSyncBundle(withChecksum(bad));
    assert.equal(out.insights.journeyCount,12);assert.ok(!out.insights.dynamics&&!out.lastTrip.dynamics);
  }
  const duplicate=new Uint8Array(fixture.length+217);
  duplicate.set(fixture.subarray(0,-2));duplicate.set([18,214,0,...raw],fixture.length-2);
  assert.equal(decodeSyncBundle(withChecksum(duplicate)).insights.dynamics,undefined);
  for(const i of [155,159,163,167]){
    const mismatch=fixture.slice();section(mismatch,18)[i]^=1;
    const out=decodeSyncBundle(withChecksum(mismatch));
    assert.ok(out.insights.dynamics);assert.equal(out.lastTrip.dynamics,undefined);
  }
  const off=fixture.slice();off[3]&=~4;
  const out=decodeSyncBundle(withChecksum(off));
  assert.ok(!out.lastTrip.dynamics&&!out.insights?.dynamics);
});
test("all Link languages include the full driving profile",()=>{
  const en=JSON.parse(readFileSync(new URL("../locales/en.json",import.meta.url)));
  for(const code of "en fr es de it pt nl pl tr el uk ru ar zh-Hans ja ko hi he".split(" ")){
    const dict=JSON.parse(readFileSync(new URL("../locales/"+code+".json",import.meta.url)));
    for(const k of Object.keys(en).filter(k=>k.startsWith("dyn_"))){
      assert.ok(dict[k]?.trim(),code+" "+k);
      assert.deepEqual(dict[k].match(/\{\w+\}/g),en[k].match(/\{\w+\}/g));
    }
  }
});
test("saved profiles respect weather opt-out and remove learned data on history opt-out", async()=>{
  const {loadCarState, saveCarState, CAR_STATE_KEY} = await import("../places-store.js");
  const {insights,lastTrip} = decodeSyncBundle(fixture);
  const values = new Map([["clp-adaptive-weather-optin","0"]]);
  const storage = {getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)};
  values.set(CAR_STATE_KEY,JSON.stringify({insights,tripLog:[lastTrip],learnHistory:true}));
  const car = loadCarState(storage);
  assert.equal(car.insights.dynamics.groups.length,9);
  assert.ok(car.tripLog[0].dynamics);
  car.learnHistory=false;saveCarState(storage,car);
  const restored = loadCarState(storage);
  assert.ok(!restored.insights.dynamics && !restored.tripLog[0].dynamics);
  assert.equal(restored.tripLog[0].distM,lastTrip.distM);
});
