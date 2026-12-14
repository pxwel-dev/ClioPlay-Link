import test from 'node:test';
import assert from 'node:assert/strict';
import { GUIDE_CHAPTERS, GUIDE_SOURCE } from '../guide-content.js';
import { searchGuide } from '../guide.js';
import { readFile } from 'node:fs/promises';

test('manual chapters have unique IDs, pinned source URLs and broad feature coverage',()=>{
 assert.equal(GUIDE_CHAPTERS.length,15);
 assert.equal(GUIDE_CHAPTERS[1].id,'controls');
 assert.equal(GUIDE_CHAPTERS[1].title,'Controls');
 for(const c of GUIDE_CHAPTERS){assert.doesNotMatch(c.body,/never closes|never does|without affecting|without closing/i,c.id);}
 assert.equal(new Set(GUIDE_CHAPTERS.map(c=>c.id)).size,GUIDE_CHAPTERS.length);
 assert.match(GUIDE_SOURCE,/5\.0\.0/);
 assert.ok(GUIDE_CHAPTERS.some(c=>c.id==='intelligence'&&c.title==='Intelligent Navigation 2.0'));
 assert.ok(!GUIDE_CHAPTERS.some(c=>c.id==='predictive'||/Driving Intelligence/i.test(c.title)));
 assert.ok(searchGuide('habitual weather').some(c=>c.id==='intelligence'));
 assert.ok(searchGuide('ETA+').some(c=>c.id==='intelligence'));
 for(const c of GUIDE_CHAPTERS){assert.ok(c.body.length>200);assert.match(c.source,/github\.com\/pxwel-dev\//);}
 for(const term of ['Fast wake','GPS date offset','cold','avoid motorways','GPX','rollback','Personalisation','contrast','Bluetooth','saved themes']) assert.ok(searchGuide(term).length,term);
 assert.ok(searchGuide('  ').length===GUIDE_CHAPTERS.length);
 assert.deepEqual(searchGuide('this phrase is not a manual feature'),[]);
 assert.equal(searchGuide('cafe', [{title:'Café',body:''}]).length,1);
 assert.ok(searchGuide('wireless installation').some(c=>c.id==='updates'&&/not enabled/.test(c.body)));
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
