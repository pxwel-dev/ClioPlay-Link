import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, readdir, stat} from 'node:fs/promises';
import vm from 'node:vm';
import {LANGUAGES, LANGUAGE_LABELS} from '../i18n.js';
import {ROLES, PRESETS} from '../appearance.js';

const root = new URL('../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');

test('all shipped JavaScript and locale assets are present in the actual service-worker install list', async()=>{
  const scope='https://example.test/ClioPlay-Link/';
  const handlers={}; let requests=[];
  vm.runInNewContext(await read('sw.js'), {
    URL, Request, Response, location:new URL(scope),
    self:{registration:{scope},addEventListener:(name,fn)=>handlers[name]=fn,skipWaiting(){}},
    caches:{open:async()=>({addAll:async input=>{requests=Array.from(input,r=>r.url);}})},
  });
  let done; handlers.install({waitUntil:value=>{done=value;}}); await done;
  assert.equal(new Set(requests).size,requests.length,'duplicate precache entries');
  const assets=new Set(requests.map(url=>{assert.ok(url.startsWith(scope),url);return decodeURIComponent(url.slice(scope.length));}));
  for(const name of assets) assert.ok((await stat(new URL(name||'index.html',root))).isFile(),name);
  for(const name of await readdir(root)) if(name.endsWith('.js')&&name!=='sw.js') assert.ok(assets.has(name),name);
  for(const lang of LANGUAGES) assert.ok(assets.has(`locales/${lang}.json`),lang);
});

test('production translation dictionaries preserve all keys, placeholders and dynamic appearance/class labels',async()=>{
  const en=JSON.parse(await read('locales/en.json'));
  const keys=Object.keys(en).sort();
  const placeholder=s=>[...s.matchAll(/\{[a-zA-Z0-9_]+\}/g)].map(m=>m[0]).sort();
  assert.deepEqual(Object.keys(LANGUAGE_LABELS).sort(),[...LANGUAGES].sort());
  for(const lang of LANGUAGES){
    const dict=JSON.parse(await read(`locales/${lang}.json`));
    assert.deepEqual(Object.keys(dict).sort(),keys,lang);
    for(const key of keys){
      assert.equal(typeof dict[key],'string',`${lang}:${key}`);
      assert.ok(dict[key].trim(),`${lang}:${key}`);
      assert.deepEqual(placeholder(dict[key]),placeholder(en[key]),`${lang}:${key}`);
    }
  }
  for(const label of [...ROLES,...PRESETS]) assert.ok(en['ap_'+label],label);
  for(let i=0;i<8;i++) assert.ok(en['pace_class_'+i],String(i));
  const html=await read('index.html');
  for(const m of html.matchAll(/data-i18n(?:-aria|-title|-placeholder)?="([^"\n]+)"/g)) assert.ok(en[m[1]],m[1]);
  const ids=[...html.matchAll(/\bid="([^"\n]+)"/g)].map(m=>m[1]);
  assert.equal(new Set(ids).size,ids.length,'duplicate HTML ids');
});
