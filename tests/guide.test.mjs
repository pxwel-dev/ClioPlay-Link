import test from 'node:test';
import assert from 'node:assert/strict';
import { GUIDE_CHAPTERS, GUIDE_SOURCE } from '../guide-content.js';
import { searchGuide } from '../guide.js';
import { readFile } from 'node:fs/promises';

test('manual chapters have unique IDs, pinned source URLs and broad feature coverage',()=>{
 assert.equal(GUIDE_CHAPTERS.length,17);
 const navigation=GUIDE_CHAPTERS.find(c=>c.id==='navigate').body;
 assert.match(navigation,/Free-driving signs/);
 assert.match(navigation,/Retrying route/);
 assert.match(GUIDE_CHAPTERS.find(c=>c.id==="appearance").body,/Frosted glass/);
 assert.equal(GUIDE_CHAPTERS[1].id,'controls');
 assert.equal(GUIDE_CHAPTERS[1].title,'Controls');
 for(const c of GUIDE_CHAPTERS){assert.doesNotMatch(c.body,/never closes|never does|without affecting|without closing/i,c.id);}
 assert.equal(new Set(GUIDE_CHAPTERS.map(c=>c.id)).size,GUIDE_CHAPTERS.length);
 assert.match(GUIDE_SOURCE,/6\.4\.1/);
 assert.ok(GUIDE_CHAPTERS.some(c=>c.id==='intelligence'&&c.title==='Intelligent Navigation 2.0'));
 assert.ok(!GUIDE_CHAPTERS.some(c=>c.id==='predictive'||/Driving Intelligence/i.test(c.title)));
 assert.ok(searchGuide('habitual weather').some(c=>c.id==='intelligence'));
 assert.ok(searchGuide('ETA+').some(c=>c.id==='intelligence'));
 for(const c of GUIDE_CHAPTERS){assert.ok(c.body.length>200);assert.match(c.source,/github\.com\/pxwel-dev\//);}
 for(const term of ['Fast wake','GPS date offset','cold','avoid motorways','GPX','rollback','Personalisation','contrast','Bluetooth','saved themes']) assert.ok(searchGuide(term).length,term);
 assert.ok(searchGuide('  ').length===GUIDE_CHAPTERS.length);
 // Search matches individual terms anywhere in a chapter.
 assert.deepEqual(searchGuide('this phrase is not a manual feature', [{title:'Manual',body:'This is a feature.'}]),[]);
 assert.deepEqual(searchGuide('absent-guide-term-8c70'),[]);
 assert.ok(searchGuide('RCA microphone').some(c=>c.id==='phone'&&c.body.includes('RCA / AUX mic')&&c.body.includes('Mic gain')));
 assert.ok(searchGuide('echo cancellation').length);
 assert.ok(searchGuide('3.5 mm AUX').some(c=>c.id==='phone' && c.body.includes('wired only to the radio')));
 for(const c of GUIDE_CHAPTERS) assert.doesNotMatch(c.body,/no microphone uplink|requires separate microphone selection/i);
 assert.equal(searchGuide('cafe', [{title:'Café',body:''}]).length,1);
 assert.ok(searchGuide('Start transfer').some(c=>c.id==='updates'&&/opens the update screen automatically/.test(c.body)));
});
test('Bluetooth walkthrough covers setup, confirmation and recovery',async()=>{
 const chapter=GUIDE_CHAPTERS.find(c=>c.id==='updates').body;
 for (const step of ['Sync from Car','Update over Bluetooth','Start transfer','Use full update','Resume','OK','Saved. Restart the car','Return to the SD installation'])
   assert.ok(chapter.includes(step),step);
 assert.doesNotMatch(chapter,/Maintainer procedure|Wireless installation is not enabled|Settings → Bluetooth → connected phone/);
 const gif=await readFile(new URL('../demo/bluetooth-update.gif',import.meta.url));
 assert.equal(gif.toString('ascii',0,6),'GIF89a');
 assert.deepEqual([gif.readUInt16LE(6),gif.readUInt16LE(8)],[480,272]);
});
test('Guide stays available offline through its own tab',async()=>{
 const sw=await readFile(new URL('../sw.js',import.meta.url),'utf8');
 for(const asset of ['guide.js','guide-content.js','pace.js']) assert.ok(sw.includes(`"./${asset}"`));
 const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
 assert.match(html,/id="navGuide"/);
 assert.doesNotMatch(html,/data-guide=|Learn more in Guide|Weather guide|guideStatus|adaptiveWeatherStatus|habitualWeatherStatus|diagnosticTitle/);
});

test('phone guide lists each current packed car preference label',async()=>{
 const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
 const chapter=GUIDE_CHAPTERS.find(c=>c.id==='phone-settings').body;
 for(const m of html.matchAll(/data-pref-key="[^"]+">\s*<(?:span|label)[^>]*>\s*<strong[^>]*>([^<]+)<\/strong>/g)) {
   const label=m[1].replaceAll('&amp;','&'); assert.ok(chapter.includes(label),label);
 }
});

test('Guide documents the dashboard controls and fixed Explore zoom',()=>{
 const body=id=>GUIDE_CHAPTERS.find(c=>c.id===id).body;
 assert.match(body("appearance"),/Dashboard → Frosted glass/);
 assert.match(body("controls"),/Drive Intel/);
 assert.match(body("controls"),/Previous or next tab or widget/);
 assert.doesNotMatch(body("controls"),/Swap top pills|BT CTRL/);
 assert.match(body("appearance"),/Left \/ Right.*Map colours.*below.*HUD Colours.*OK.*open the editor/);
 assert.match(body("controls"),/Now Playing/);
 assert.match(body("controls"),/In Explore, use the soft keys or knob to zoom/);
 assert.match(body("navigate"),/Each joystick tap moves the crosshair by 0\.00001°/);
 assert.match(body("controls"),/Driving dynamics/);
 assert.match(body("places"),/preserves the original phone send times and trip dates/);
 assert.match(body("bluetooth"),/next missing QR/);
 assert.match(body("intelligence"),/hardware RTC/);
 assert.match(body("intelligence"),/once per road group/);
});

test('Carminat walkthroughs have offline GIFs and matching guide headings', async () => {
 const phone = GUIDE_CHAPTERS.find(c=>c.id==='phone').body;
 assert.match(phone,/BOYA BY-M1/);
 assert.match(phone,/speech bubble/);
 assert.doesNotMatch(phone,/beta/i);
 const appearance = GUIDE_CHAPTERS.find(c=>c.id==='appearance').body;
 const sw = await readFile(new URL('../sw.js',import.meta.url),'utf8');
 for (const [clip,heading] of [['startup-cabins','Startup screen'],['hands-free','Hands-free calling with an external microphone'],['personalisation','Map colours'],['status-notifications','Message alerts and contacts']]) {
  const chapter=['startup-cabins','personalisation'].includes(clip)?appearance:phone;
  assert.ok(chapter.includes('# '+heading),heading);
  assert.ok(sw.includes('./demo/'+clip+'.gif'));
  const gif = await readFile(new URL('../demo/'+clip+'.gif',import.meta.url));
  assert.equal(gif.toString('ascii',0,6),'GIF89a');
  assert.deepEqual([gif.readUInt16LE(6),gif.readUInt16LE(8)],[480,272]);
 }
});

test("v6 control, navigation and sync recordings are available offline", async () => {
 const sw = await readFile(new URL("../sw.js",import.meta.url),"utf8");
 const chapters = Object.fromEntries(GUIDE_CHAPTERS.map(c=>[c.id,c.body]));
 for (const [chapter, heading, clip] of [
  ["appearance","Dashboard","dashboard-layout"],["weather","GPS and Weather widgets","gps-weather"],
  ["controls","Driving and map browsing","tabs"],["controls","Widgets","now-playing"],
  ["navigate","MAP, trips and Bluetooth","prompt"],["navigate","Road guidance","motorway"],
  ["bluetooth","Sync with the car","Sync"]
 ]) {
  assert.ok(chapters[chapter].includes("# "+heading));
  assert.ok(sw.includes("./demo/"+clip+".gif"));
  const gif = await readFile(new URL("../demo/"+clip+".gif",import.meta.url));
  assert.equal(gif.toString("ascii",0,6),"GIF89a");
  assert.deepEqual([gif.readUInt16LE(6),gif.readUInt16LE(8)],[480,272]);
 }
 assert.ok(searchGuide("Route here").some(c=>c.id==="navigate"));
 assert.ok(searchGuide("Set as destination").some(c=>c.id==="trips"));
 assert.ok(searchGuide("Route Intel").some(c=>c.id==="controls"));
});
