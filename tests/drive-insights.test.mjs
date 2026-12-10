import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDriveLists, correctedDriveTime, correctedWeekCounts, upsertTripReceipt, validDateOffset } from '../drive-insights.js';
const raw = Date.UTC(2007, 3, 25, 16, 30);
const lat = 54.9, lon = -1.6;
const drive = (d = {}) => ({ departMs: raw, lat, lon, name:'Home', distM:11910, durS:750, ...d });
const receipt = (r = {}) => ({ endMs: raw + 750000, hasCoords:true, startLat:54.8, startLon:-1.7,
  endLat:lat, endLon:lon, name:'Home', distM:14162, durS:750, avgMph10:420, maxMph10:600, ...r });
test('1024-week shift corrects the date without modifying raw time or weekday', () => {
  assert.equal(correctedDriveTime(raw, 7168), Date.UTC(2026,11,9,16,30));
  assert.equal(new Date(raw).getUTCDay(), new Date(correctedDriveTime(raw,7168)).getUTCDay());
  assert.equal(correctedDriveTime(raw, 0), raw);
  assert.equal(correctedDriveTime(null, 7168), null);
  assert.equal(correctedDriveTime(Date.UTC(2099,11,31), 1), null);
  assert.equal(correctedDriveTime(Date.UTC(2000,0,1), -1), null);
  for (const bad of [null, '7168', NaN, Infinity, 20001, 0.5]) assert.equal(validDateOffset(bad), false);
});
test('weekday display handles whole-week and signed arbitrary offsets', () => {
  const x = [1,2,3,4,5,6,7];
  assert.deepEqual(correctedWeekCounts(x,7168), x);
  assert.deepEqual(correctedWeekCounts(x,1), [7,1,2,3,4,5,6]);
  assert.deepEqual(correctedWeekCounts(x,-1), [2,3,4,5,6,7,1]);
  assert.deepEqual(correctedWeekCounts(null,0), [0,0,0,0,0,0,0]);
});
test('legacy 8.8 mi receipt cannot override authoritative 7.4 mi mobility distance', () => {
  const r = receipt(); const d = drive();
  const before = JSON.stringify([r,d]);
  const lists = buildDriveLists([r],[d]);
  assert.equal(lists.recent.length,1); assert.equal(lists.receipts.length,0);
  assert.equal(lists.recent[0].distM,11910);
  assert.equal(lists.recent[0].durS,750);
  assert.equal(lists.recent[0].whenMs,r.endMs);
  assert.equal(lists.recent[0].maxMph10,600);
  assert.equal(lists.recent[0].avgMph10,Math.round(11910*22.3693629/750));
  assert.equal(JSON.stringify([r,d]),before);
});
test('repeated destination on different days is not deduplicated', () => {
  const other = receipt({endMs:raw-86400000+750000});
  const x = buildDriveLists([other],[drive()]);
  assert.equal(x.recent.length,1); assert.equal(x.receipts.length,1);
  const log=upsertTripReceipt(upsertTripReceipt([],other,1),receipt(),2);
  assert.equal(log.length,2);
});
test('serial is corroborated, so resetting model serials cannot collapse old drives', () => {
  const d = drive({journeySerial:42});
  const r = receipt({journeySerial:42,distM:11910});
  assert.equal(buildDriveLists([r],[d]).receipts.length,0);
  const later = {...r,endMs:r.endMs+86400000};
  assert.equal(buildDriveLists([later],[d]).receipts.length,1);
  assert.equal(upsertTripReceipt([r],later,123).length,2);
  assert.equal(upsertTripReceipt([r],r,123).length,1);
});
test('one receipt can enrich at most one learned journey, and order is chronological', () => {
  const r=receipt();
  const d1=drive({departMs:raw-30000});
  const d2=drive({departMs:raw+20000});
  const x=buildDriveLists([r],[d1,d2]);
  assert.equal(x.recent.length,2);
  assert.equal(x.recent.filter(d=>d.maxMph10===600).length,1);
  assert.ok(x.recent[0].whenMs>x.recent[1].whenMs);
});
test('undated records are preserved and only immediate identical rescans deduplicated', () => {
  const r=receipt({endMs:null});
  assert.equal(buildDriveLists([r],[drive({departMs:null})]).receipts.length,1);
  const first=upsertTripReceipt([],r,100000);
  assert.equal(upsertTripReceipt(first,r,110000).length,1);
  assert.equal(upsertTripReceipt(first,r,200000).length,2);
  const x=buildDriveLists([receipt({endMs:null,journeySerial:42,distM:11910})],[drive({departMs:null,journeySerial:42})]);
  assert.equal(x.receipts.length,0);
});
test('stored committed receipt cannot be replaced by interim or legacy measurement', () => {
  const committed=receipt({journeySerial:42,distM:11910});
  const fallback=receipt({journeySerial:0,endMs:committed.endMs+30000});
  const log=upsertTripReceipt([committed],fallback,10000);
  assert.equal(log.length,1); assert.equal(log[0].journeySerial,42);
  assert.equal(log[0].distM,11910);
});
test('receipt-only sessions are not promoted to the learning snapshot', () => {
  const x=buildDriveLists([receipt()], []);
  assert.equal(x.recent.length,0); assert.equal(x.receipts.length,1);
  assert.deepEqual(buildDriveLists(null,null),{recent:[],receipts:[]});
  const far=receipt({endLat:0,endLon:0});
  assert.equal(buildDriveLists([far],[drive()]).receipts.length,1);
});
