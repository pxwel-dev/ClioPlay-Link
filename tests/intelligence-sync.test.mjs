import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeSyncBundle } from '../qr-sync.js';
import { crc16CcittBytes } from '../protocol.js';
import { decodeIntelligence, redactIntelligenceWeather, intelligenceSnapshot } from '../intelligence.js';
import { defaultCarState, loadCarState, saveCarState, CAR_STATE_KEY } from '../places-store.js';
import { renderInsights } from '../insights.js';
const fixture = new Uint8Array(readFileSync(new URL('./fixtures/intelligence-tlv0b-v1.cs1',import.meta.url)));
const d=decodeSyncBundle(fixture), raw=d.intelligenceBytes;
function crc(b){new DataView(b.buffer).setUint16(b.length-2,crc16CcittBytes(b.subarray(0,-2)),true);return b;}
function sections(b){const out=[];for(let p=29;p+3<=b.length-2;){const n=b[p+1]+256*b[p+2];out.push({tag:b[p],p,n});p+=3+n;}return out;}
const iq=sections(fixture).find(x=>x.tag===11), wx=sections(fixture).find(x=>x.tag===10);
test('native C fixture provides exact selected ETA, active trip, raw class count and contextual prediction',()=>{
 const m=decodeIntelligence(raw);assert.equal(m.count,12);assert.equal(m.rows[1].journeys,8);assert.equal(m.rows[1].raw,1572864);assert.equal(m.rows[1].contexts[0].support,5);assert.ok(m.rows[1].contexts[0].ds>30);assert.ok(m.rows[1].bins[1].factor>4096);
 assert.deepEqual(m.route,{nominal:18000,active:27000,historical:21600,context:14400,j2:10000,a7:4400});assert.deepEqual(m.outlook,{total:18000,rain:9000,offset:6000,kind:1});assert.equal(d.activeTrip.totalDurS,2700);assert.equal(d.activeTrip.stops[0].legDurS,2700);
});
test('unknown, duplicate, truncated and malformed new TLVs do not destroy valid legacy sections',()=>{
 for(const mutate of [b=>b[iq.p+3]=2,b=>b[iq.p+4]=255,b=>b[iq.p+3+43]=1,b=>b[iq.p+3+44+8]=33,b=>b[iq.p+3+22]=255]){
  const b=fixture.slice();mutate(b);const result=decodeSyncBundle(crc(b));assert.ok(result?.activeTrip);assert.equal(result.intelligenceBytes,null);
 }
 const duplicate=new Uint8Array(fixture.length+iq.n+3);duplicate.set(fixture.subarray(0,-2));duplicate.set(fixture.subarray(iq.p,iq.p+3+iq.n),fixture.length-2);assert.equal(decodeSyncBundle(crc(duplicate)).intelligenceBytes,null);
 const old=new Uint8Array(fixture.length-iq.n-3);old.set(fixture.subarray(0,iq.p));old.set(fixture.subarray(iq.p+3+iq.n,-2),iq.p);assert.equal(decodeSyncBundle(crc(old)).intelligenceBytes,null);
 const b=fixture.slice();b[iq.p+3]^=1;assert.equal(decodeSyncBundle(b),null);
 assert.equal(decodeIntelligence(raw.slice(0,-1)),null);assert.equal(decodeIntelligence([...raw.slice(0,-1),256]),null);
});
test('history opt-out deletes whole snapshot; weather opt-out preserves A6 and strips weather and route detail',()=>{
 const b=fixture.slice();b[3]&=~4;assert.equal(decodeSyncBundle(crc(b)).intelligenceBytes,null);
 const off=fixture.slice();off[wx.p+4]=0;const result=decodeIntelligence(decodeSyncBundle(crc(off)).intelligenceBytes);assert.equal(result.weather,false);assert.equal(result.count,12);assert.equal(result.route,null);assert.equal(result.outlook,null);assert.ok(result.rows.every(r=>r.bins.every(b=>!b.support&&!b.factor)));
 const redacted=redactIntelligenceWeather(raw);assert.deepEqual(intelligenceSnapshot(redacted,true,true),redacted);assert.equal(intelligenceSnapshot(raw,false,true),null);
 // A fresh native weather-off snapshot may still provide a J2-only route.
 const nativeOff=Uint8Array.from(redacted);nativeOff[1]=5;const v=new DataView(nativeOff.buffer);for(const [p,n] of [[6,18000],[10,25200],[14,21600],[18,14400],[22,14400]])v.setUint32(p,n,true);assert.ok(decodeIntelligence(intelligenceSnapshot(nativeOff,true,false)).route);
});
test('persisted snapshot is redacted on local preference change and cannot resurrect on re-enable',()=>{
 const mem=new Map(), storage={getItem:k=>mem.get(k)??null,setItem:(k,v)=>mem.set(k,v)};
 const car={...defaultCarState(),intelligenceBytes:raw};saveCarState(storage,car);assert.ok(decodeIntelligence(loadCarState(storage).intelligenceBytes).weather);
 storage.setItem('clp-adaptive-weather-optin','0');const off=loadCarState(storage);assert.equal(decodeIntelligence(off.intelligenceBytes).weather,false);assert.equal(decodeIntelligence(JSON.parse(storage.getItem(CAR_STATE_KEY)).intelligenceBytes).route,null);
 storage.setItem('clp-adaptive-weather-optin','1');assert.equal(decodeIntelligence(loadCarState(storage).intelligenceBytes).weather,false);
 saveCarState(storage,{...car,learnHistory:false});assert.equal(loadCarState(storage).intelligenceBytes,null);
});
class El {
 constructor(tag){this.tagName=tag;this.children=[];this.style={};this.textContent='';this.attrs={};this.classList={toggle:(n,on)=>{this.className=(this.className||'').split(/\s+/).filter(c=>c&&c!==n).concat(on?[n]:[]).join(' ');}};}
 append(...xs){this.children.push(...xs);}
 prepend(x){this.children.unshift(x);}
 appendChild(x){this.append(x);return x;}
 replaceChildren(...xs){this.children=xs;}
 setAttribute(k,v){this.attrs[k]=String(v);}
 getAttribute(k){return this.attrs[k]??null;}
 addEventListener(name,callback){this[name]=callback;}
}
function all(e){return [e,...e.children.flatMap(all)];}
test('Driving Insights omits synced ETA+, expands road-type confidence & most-impactful weather, and respects opt-outs',()=>{
 const prev=globalThis.document;globalThis.document={createElement:t=>new El(t)};
 try{
  const c=new El('div'), t=(k,v)=>v?`${k}:${JSON.stringify(v)}`:k;
  renderInsights(c,null,{t,intelligenceBytes:raw});
  const els=all(c);
  const texts=els.map(x=>x.textContent).filter(Boolean);
  assert.ok(!els.some(x=>x.className==='insight-estimate')&&!texts.includes('insights_synced_eta'));
  assert.ok(texts.includes('insights_pace_title')&&texts.includes('pace_motorway')&&texts.includes('-30%'));
  // Collapsed by default: confidence bar, applied/recorded pace detail and weather impact live inside hidden expand panels.
  const toggle=els.find(x=>x.className?.includes('pace-row-toggle'));
  const panel=els.find(x=>x.className==='pace-expand');
  assert.ok(toggle&&panel);
  assert.equal(toggle.getAttribute('aria-expanded'),'false');
  assert.equal(panel.hidden,true);
  // Clicking expands the road type cleanly and shows normalised 25% (8/32) confidence, uncapped recorded vs applied ETA pace + supported weather impact.
  toggle.click();
  assert.equal(toggle.getAttribute('aria-expanded'),'true');
  assert.equal(panel.hidden,false);
  const panelTexts=all(panel).map(x=>x.textContent).filter(Boolean);
  assert.ok(panelTexts.includes('pace_confidence'));
  assert.ok(panelTexts.includes('pace_confidence_val:{"pct":25,"n":8}'));
  assert.ok(panelTexts.includes('pace_detail:{"recorded":"-33%","applied":"-30%"}'));
  assert.ok(panelTexts.includes('pace_weather_most:{"condition":"di_reduced","delta":"-4%"}'));
  assert.ok(!els.some(x=>x.tagName==='details'||x.className==='intelligence-profile'||x.className==='pace-details'));

  // Most-impactful weather picks Adverse over Rain when Adverse has larger absolute delta; road class without weather shows quiet learning line.
  const multi=Uint8Array.from(raw);
  const mv=new DataView(multi.buffer);
  mv.setUint32(2,16,true); // total count >= per-class journeys (16)
  const mwOff=44+1*26; // Motorway (id 1): bin 1 already has -4%, add bin 2 Adverse with -18% (factor=5000)
  multi[mwOff+17+3*2]=6; mv.setUint16(mwOff+17+3*2+1,5000,true);
  const aOff=44+2*26; // Main roads (id 2): 16 journeys (50%), no weather bins yet -> quiet learning line
  mv.setUint32(aOff,1048576,true); mv.setUint32(aOff+4,16,true);
  // Rural / B-roads (id 4): raw 2.6x (-62% recorded, no artificial -50% display floor),
  // short context hitting 2x cap (ds=60 for base=30) while medium context is 1.8x (ds=180 for base=100)
  const bOff=44+4*26;
  mv.setUint32(bOff,Math.round(2.6*1048576),true); mv.setUint32(bOff+4,8,true);
  multi[bOff+8]=6; mv.setUint16(bOff+9,60,true);
  multi[bOff+11]=4; mv.setUint16(bOff+12,180,true);
  renderInsights(c,null,{t,intelligenceBytes:multi});
  const panels=all(c).filter(x=>x.className==='pace-expand');
  assert.equal(panels.length,3);
  const mwTexts=all(panels[0]).map(x=>x.textContent).filter(Boolean);
  assert.ok(mwTexts.some(s=>s.includes('"condition":"di_adverse"')&&s.includes('"delta":"-18%"')));
  const aTexts=all(panels[1]).map(x=>x.textContent).filter(Boolean);
  assert.ok(aTexts.includes('pace_confidence_val:{"pct":50,"n":16}'));
  assert.ok(aTexts.includes('pace_weather_learning'));
  const bTexts=all(panels[2]).map(x=>x.textContent).filter(Boolean);
  assert.ok(bTexts.includes('pace_detail_partial:{"recorded":"-62%","applied":"-48%"}'));
  // Progress bars visually distinguish -30%, 0%, and -48% rather than clamping everything <= -35% to 15%.
  const bars=all(c).filter(x=>x.className?.includes('pace-bar'));
  assert.equal(bars.length,3);
  assert.notEqual(bars[0].style.width,bars[2].style.width);
  assert.ok(parseInt(bars[1].style.width,10)>parseInt(bars[0].style.width,10));
  assert.ok(parseInt(bars[0].style.width,10)>parseInt(bars[2].style.width,10));

  // Verify all four saturation states + full drive support (>=32):
  // - Motorway (id 1): uncapped (none), 32 drives -> pace_confidence_full
  // - Main roads (id 2+3): mixed (id 2 capped at 2x, id 3 uncapped) -> pace_detail_partial
  // - Rural / B-roads (id 4): all supported contexts at 2x -> pace_detail_capped
  // - Local streets (id 6): fallback (no supported contexts, raw >= 2x) -> pace_detail_capped
  const sat=Uint8Array.from(raw);
  const sv=new DataView(sat.buffer);
  sv.setUint32(2,32,true);
  sv.setUint32(44+1*26+4,32,true); // Motorway 32 drives -> full support
  const c2=44+2*26; sv.setUint32(c2,Math.round(2.4*1048576),true); sv.setUint32(c2+4,6,true);
  sat[c2+8]=4; sv.setUint16(c2+9,60,true); // base=30 -> 2x capped
  const c3=44+3*26; sv.setUint32(c3,Math.round(1.2*1048576),true); sv.setUint32(c3+4,6,true);
  sat[c3+11]=4; sv.setUint16(c3+12,120,true); // base=100 -> 1.2x uncapped
  const c4=44+4*26; sv.setUint32(c4,Math.round(2.8*1048576),true); sv.setUint32(c4+4,10,true);
  sat[c4+8]=6; sv.setUint16(c4+9,60,true);  // base=30 -> 2x capped
  sat[c4+11]=6; sv.setUint16(c4+12,200,true); // base=100 -> 2x capped
  const c6=44+6*26; sv.setUint32(c6,Math.round(2.3*1048576),true); sv.setUint32(c6+4,5,true); // fallback (0 contexts)
  renderInsights(c,null,{t,intelligenceBytes:sat});
  const satPanels=all(c).filter(x=>x.className==='pace-expand');
  assert.equal(satPanels.length,4);
  const sat0=all(satPanels[0]).map(x=>x.textContent).filter(Boolean);
  const sat1=all(satPanels[1]).map(x=>x.textContent).filter(Boolean);
  const sat2=all(satPanels[2]).map(x=>x.textContent).filter(Boolean);
  const sat3=all(satPanels[3]).map(x=>x.textContent).filter(Boolean);
  assert.ok(sat0.includes('pace_confidence_full:{"n":32}')&&sat0.some(s=>s.startsWith('pace_detail:')));
  assert.ok(sat1.some(s=>s.startsWith('pace_detail_partial:')));
  assert.ok(sat2.some(s=>s.startsWith('pace_detail_capped:')));
  assert.ok(sat3.some(s=>s.startsWith('pace_detail_capped:')));
  assert.ok(all(c).some(x=>x.textContent==='pace_summary_note'));

  // Cold (<=3 C) via optional TLV 0x0f competes per road class and wins when strongest;
  // orphan global cold-pace-note is gone.
  const coldTlv = new Uint8Array(3 + 25);
  coldTlv[0] = 0x0f; coldTlv[1] = 25; coldTlv[2] = 0; coldTlv[3] = 1;
  // Class 1 (Motorway): 5 cold drives, ratio_q8 = 320 -> 256*100/320 = 80% -> -20% (stronger than -18% adverse!)
  coldTlv[3 + 1 + 1 * 3] = 5; coldTlv[3 + 2 + 1 * 3] = 320 & 0xff; coldTlv[3 + 3 + 1 * 3] = 320 >> 8;
  const withCold = new Uint8Array(fixture.length + coldTlv.length);
  withCold.set(fixture.subarray(0, -2), 0);
  withCold.set(coldTlv, fixture.length - 2);
  const decodedCold = decodeSyncBundle(crc(withCold));
  assert.ok(Array.isArray(decodedCold?.coldByClass) && decodedCold.coldByClass.length === 8);
  assert.equal(decodedCold.coldByClass[1].count, 5);
  assert.equal(decodedCold.coldByClass[1].ratioQ8, 320);
  renderInsights(c, { journeyCount: 16, totalDistM: 50000, totalDurS: 3600, longestDistM: 12000, dayCounts: [2,2,2,2,2,3,3], hour2Counts: Array(12).fill(1), clsPace: { motorway: 100 }, coldPace: 80 }, { t, intelligenceBytes: multi, coldByClass: decodedCold.coldByClass });
  const coldEls = all(c);
  assert.ok(!coldEls.some(x => x.className === 'cold-pace-note'));
  const coldPanels = coldEls.filter(x => x.className === 'pace-expand');
  const coldMwTexts = all(coldPanels[0]).map(x => x.textContent).filter(Boolean);
  assert.ok(coldMwTexts.some(s => s.includes('"condition":"di_cold"') && s.includes('"delta":"-20%"')));

  // Weather opt-out removes weather impact and learning lines completely while preserving confidence.
  const redacted=redactIntelligenceWeather(raw);
  renderInsights(c,null,{t,intelligenceBytes:redacted});
  const noWxr=all(c).map(x=>x.textContent).filter(Boolean);
  assert.ok(noWxr.includes('pace_motorway')&&noWxr.includes('pace_confidence'));
  assert.ok(!noWxr.some(s=>s.startsWith('pace_weather_')));
  renderInsights(c,null,{t,intelligenceBytes:raw,learnHistory:false});
  assert.deepEqual(all(c).map(x=>x.textContent).filter(Boolean),['insights_empty']);
 }finally{globalThis.document=prev;}
});
test('older cars keep totals, driving times, clean pace bars, badges, top places and slowdown hotspots',()=>{
 const prev=globalThis.document;globalThis.document={createElement:t=>new El(t)};
 try{
  const c=new El('div'), t=(k,v)=>v?`${k}:${v.n ?? v.delta}`:k;
  const insights={journeyCount:3,totalDistM:9000,totalDurS:1200,longestDistM:4000,dayCounts:[0,1,0,0,2,0,0],
   hour2Counts:Array(12).fill(0),clsPace:{motorway:105,bRoad:92},coldPace:95,learnedRoads:32,hazards:[{lat:55,lon:-1,count:4}],
   topPlaces:[{name:'Work',lat:54.9,lon:-1.7,visits:2}]};
  const picked=[];
  renderInsights(c,insights,{t,onPickPoint:point=>picked.push(point)});
  const elements=all(c);
  assert.equal(elements.filter(x=>x.className==='kpi-tile').length,4);
  assert.equal(elements.filter(x=>x.className==='rhythm-card').length,2);
  assert.equal(elements.filter(x=>x.className==='pace-row').length,2);
  assert.ok(elements.some(x=>x.textContent==='badge_roads:32'));
  assert.ok(elements.some(x=>x.textContent==='insights_hazards'));
  assert.ok(!elements.some(x=>x.tagName==='details'||x.className==='pace-details'||x.className==='intelligence-profile'));
  const rows=elements.filter(x=>x.className?.includes('insight-row-btn'));
  assert.equal(rows.length,2);
  rows[0].click(); rows[1].click();
  assert.deepEqual(picked,[{lat:54.9,lon:-1.7,name:'Work',kind:'place'},{lat:55,lon:-1,name:'insights_hazard_pin',kind:'hazard'}]);
 }finally{globalThis.document=prev;}
});

test('road-group unions and replay status are bounded by the native snapshot',()=>{
 const packet=(drives=7,duplicate=false)=>{
  const b=new Uint8Array(fixture.length+55+37*(duplicate?2:1));
  b.set(fixture.subarray(0,-2));
  const v=new DataView(b.buffer);
  for(const [id,count] of [[2,4],[3,5]]){
   const off=iq.p+3+44+26*id;
   v.setUint32(off,1048576,true);v.setUint32(off+4,count,true);
  }
  const i=fixture.length-2;
  b.set([4,52,0,20],i);
  for(let j=i+55;j<b.length-2;j+=37){
   b.set([16,34,0,1,3],j);
   [12,15,1,2,8,drives,0,0].forEach((n,k)=>v.setUint32(j+5+k*4,n,true));
  }
  return crc(b);
 };
 const b=packet(), result=decodeSyncBundle(b);
 assert.deepEqual(result.insights.coverage,{used:12,complete:15,damaged:1,unfinished:2,groups:[8,7,0,0],pending:true,exact:true,fault:false});
 for(const invalid of [packet(4),packet(10),packet(7,true)])
  assert.equal(decodeSyncBundle(invalid).insights.coverage,undefined);
 b[3]&=~4;assert.equal(decodeSyncBundle(crc(b)).insights?.coverage,undefined);
 const prev=globalThis.document;globalThis.document={createElement:t=>new El(t)};
 try{
  const c=new El('div');
  renderInsights(c,result.insights,{intelligenceBytes:result.intelligenceBytes,t:(k,x)=>k+(x?.n??'')});
  const texts=all(c).map(el=>el.textContent);
  assert.ok(texts.includes('pace_confidence_val7'));
  assert.ok(texts.some(x=>x.includes('pace_recovering')));
 }finally{globalThis.document=prev;}
});
