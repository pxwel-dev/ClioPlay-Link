import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildDriveHistory } from '../drive-insights.js';
import { renderRecentDrives, renderInsights } from '../insights.js';

const raw = Date.UTC(2007, 3, 25, 16, 30);
const d = (extra = {}) => ({ departMs: raw, lat: 54.9, lon: -1.6,
  name: 'Home', distM: 1000, durS: 100, journeySerial: 1, ...extra });
const r = (extra = {}) => ({ endMs: raw + 100000, hasCoords: true,
  endLat: 54.9, endLon: -1.6, name: 'Home', distM: 1000, durS: 100,
  avgMph10: 224, maxMph10: 300, journeySerial: 1, ...extra });
const snapshot = (...drives) => ({ journeyCount: 10, totalDistM: 9999,
  totalDurS: 1000, longestDistM: 2000, recentDrives: drives });

test('one chronological list includes matched and unmatched receipts without altering stored records', () => {
  const car = { insights: snapshot(d()), tripLog: [r(), r({journeySerial: 2, endMs: raw + 200000, name: 'Later'}), r({journeySerial: 3, endMs: null, name:'Undated'})] };
  const before = JSON.stringify(car);
  const h = buildDriveHistory(car);
  assert.deepEqual(h.drives.map(x => x.name), ['Later','Home','Undated']);
  assert.equal(h.receiptCount, 2);
  assert.equal(h.drives[1].maxMph10, 300);
  assert.equal(JSON.stringify(car), before);
});
test('receipt-only and no-data states remain accessible; no stale snapshot survives history clear', () => {
  assert.equal(buildDriveHistory({tripLog: [r()]}).drives.length, 1);
  assert.deepEqual(buildDriveHistory(), {drives: [], receiptCount: 0});
  assert.equal(buildDriveHistory({insights: {journeyCount: 0, recentDrives: [d()]}}).drives.length, 0);
});

// Lightweight DOM exercises the real render functions, not an imitation of their logic.
class El {
  constructor(tag) { this.tagName=tag; this.children=[]; this.style={}; this.listeners={}; this.attrs={}; this.textContent=''; }
  append(...items) { this.children.push(...items); }
  appendChild(item) { this.append(item); return item; }
  replaceChildren(...items) { this.children=items; }
  addEventListener(type, fn) { this.listeners[type]=fn; }
  setAttribute(name, value) { this.attrs[name]=value; }
  click() { if (!this.disabled) this.listeners.click?.(); }
}
const all = (e, fn) => [...(fn(e) ? [e] : []), ...e.children.flatMap(c => all(c,fn))];
const t = (key, vars) => vars ? `${key}:${vars.n}` : key;

test('Recent drives renders one expandable list with corrected dates and safe destination taps', () => {
  const prior=globalThis.document; globalThis.document={createElement: tag => new El(tag)};
  try {
    const target=new El('div'); let picked;
    const h=buildDriveHistory({insights:snapshot(d()), tripLog:[r(), ...[2,3,4,5].map(i=>r({journeySerial:i,endMs:raw-i*86400000, name:`Drive ${i}`, hasCoords:i!==5}))]});
    renderRecentDrives(target,h,{t, imperial:true,dateOffsetDays:7168,onPickPoint:p=>picked=p});
    assert.equal(all(target,e=>e.tagName==='ul').length,1);
    assert.equal(all(target,e=>e.tagName==='li').length,4);
    assert.ok(all(target,e=>e.tagName==='small').some(e=>e.textContent.includes('2026')));
    const more=all(target,e=>e.className==='insight-more-btn')[0];
    assert.equal(more.attrs['aria-expanded'],'false');
    more.click(); assert.equal(all(target,e=>e.tagName==='li').length,5);
    assert.equal(more.attrs['aria-expanded'],'true');
    const buttons=all(target,e=>e.className==='insight-row-btn');
    buttons[0].click(); assert.equal(picked.name,'Home');
    assert.equal(buttons[4].disabled,true);
    more.click(); assert.equal(all(target,e=>e.tagName==='li').length,4);
    renderRecentDrives(target,buildDriveHistory(),{t}); assert.equal(target.children.length,0);
  } finally { globalThis.document=prior; }
});
test('Car renders authoritative analytics only, without a second drive list', () => {
  const prior=globalThis.document; globalThis.document={createElement: tag=>new El(tag)};
  try {
    const target=new El('div'); renderInsights(target,snapshot(d()),{t});
    assert.equal(all(target,e=>e.className==='kpi-tile').length,4);
    assert.equal(all(target,e=>e.textContent==='insights_recent_drives').length,0);
    assert.equal(all(target,e=>e.textContent==='10').length,1);
    renderInsights(target,null,{t}); assert.equal(target.children[0].className,'insights-empty');
  } finally {globalThis.document=prior;}
});
test('Recent tab unifies routes and drives without a Car-tab shortcut', () => {
  const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  const app=readFileSync(new URL('../app.js',import.meta.url),'utf8');
  assert.equal(html.includes('id="recentDrivesSection"'),false);
  assert.equal(html.includes('id="viewRecentDrivesButton"'),false);
  assert.match(html,/id="clearRecentsButton"[^>]+data-i18n="btn_clear"/);
  assert.match(app,/state\.recentPlaces = clearRecents\(localStorage\);\s*renderPlaces\(\);/);
  assert.match(app,/const unifiedRecents = \[\];/);
});

test('legacy and detailed pace snapshots keep clean pace bars without technical details panels', async () => {
  const {decodePaceDetails}=await import('../pace.js');
  const details=decodePaceDetails(new Uint8Array(readFileSync(new URL('./fixtures/pace-tlv08-v1.bin',import.meta.url))));
  assert.ok(details);
  const prior=globalThis.document;globalThis.document={createElement: tag=>new El(tag)};
  try {
    const target=new El('div');
    const older={...snapshot(),clsPace:{motorway:105,bRoad:67},coldPace:80};
    for(const paceDetails of [details,null]) {
      renderInsights(target,older,{t,paceDetails});
      assert.equal(all(target,e=>e.className==='kpi-tile').length,4);
      assert.equal(all(target,e=>e.className==='pace-row').length,2);
      assert.equal(all(target,e=>e.className==='pace-details'||e.className==='pace-legacy'||e.tagName==='details').length,0);
    }
    renderInsights(target,{journeyCount:0},{t,paceDetails:details});
    assert.equal(all(target,e=>e.className==='insights-empty').length,1);
  } finally {globalThis.document=prior;}
});

test('parking card stays above all scrollable place lists', () => {
  const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  const parked=html.indexOf('id="parkedCard"');
  assert.ok(parked>html.indexOf('id="viewPlaces"'));
  for (const id of ['placesTabs','placesList','scenicSection']) {
    assert.ok(parked<html.indexOf(`id="${id}"`),id);
  }
  assert.equal(html.match(/id="parkedCard"/g).length,1);
});

test('time-of-day chart retains all twelve buckets and four intact hour ticks', () => {
  const prior=globalThis.document; globalThis.document={createElement: tag=>new El(tag)};
  try {
    const target=new El('div');
    renderInsights(target,{...snapshot(),hour2Counts:Array.from({length:12},(_,i)=>i)},{t});
    const hours=all(target,e=>e.className==='bar-chart hours')[0];
    assert.equal(hours.children.length,12);
    assert.deepEqual(hours.children.map(col=>col.children[1].textContent),['00','','','06','','','12','','','18','','']);
  } finally {globalThis.document=prior;}
});
