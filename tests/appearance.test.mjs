import test from 'node:test';import assert from 'node:assert/strict';
import { preset, validAppearance, packAppearance, unpackAppearance, mergeAppearance, equalAppearance, applyAppearance, appearanceIssues, previewColours } from '../appearance.js';
import { buildClp3Appearance } from '../protocol.js';
import { buildBackupPayload, restoreBackupPayload, saveCarState, defaultCarState } from '../places-store.js';
const hex=p=>Buffer.from(packAppearance(p)).toString('hex').toUpperCase();
const vectors=[
  '010078563412FFFFFFFFA30867195CAEA3088B096880906383088308FFFF5EE7CA19FFFFFF8EDAFCD77C',
  '010178563412BDFFDEFF8118E55111FE601880A92091EBAB40086110BDFF72C52151DEFFE4FB62FBC59A',
  '010178563412DEFFFEFFA210474ACEF681106062E0514C9441088210DDFFF5C5C241FEFFE6FEA4FEE78B',
  '010178563412DFEFFFF7E4086A321DA7C4008C020902935462008308DFEF7A9EE909FFF7FE2E3F471224',
  '0101785634129EEFDFF7C4104A429BCEA310E931A3A852846208A310BFF7B8ADE839FFFFFDD669F2F173'
];
test('C and JS share exact bytes for all presets',()=>{for(let i=0;i<5;i++){const p=preset(i,0x12345678);assert.equal(hex(p),vectors[i]);assert.deepEqual(unpackAppearance(packAppearance(p)),p);}});
test('invalid contrast and truncated packets are rejected',()=>{const p=preset(1);p.colors[0][2]=p.colors[0][0];assert.equal(validAppearance(p),false);assert.throws(()=>packAppearance(p));assert.equal(unpackAppearance(new Uint8Array(41)),null);});
test('QR refresh preserves a local edit and flags concurrent car changes',()=>{const base=preset(0,3),draft=preset(2,3),incoming=preset(3,4);const result=mergeAppearance(draft,base,incoming);assert.equal(result.conflict,true);assert.ok(equalAppearance(result.draft,draft));assert.equal(result.draft.revision,4);assert.equal(mergeAppearance(base,base,incoming).conflict,false);});
test('one bounded CLP3 appearance packet',()=>{const p=preset(2,3),pkt=buildClp3Appearance(p,1);assert.match(pkt.title,/^CLP3:A:[0-9A-F]{84}:0001:[0-9A-F]{4}$/);assert.ok(pkt.title.length<193);});


test("existing palettes with matching focus and panel colours remain compatible", () => {
  const legacy = Uint8Array.from(Buffer.from(
    "010178563412FFFFFFFFA30867195CAEA3088B096880906383088308FFFF5EE7CA19FFFFFF8EDAFCD77C", "hex"));
  const palette = unpackAppearance(legacy);
  assert.ok(palette);
  for (const colours of palette.colors) {
    colours[4] = colours[1];
    colours[5] = colours[2];
  }
  assert.ok(validAppearance(palette));
  const attributes = new Map();
  const properties = new Map();
  const root = {
    style: { setProperty: (key, value) => properties.set(key, value),
      removeProperty: key => properties.delete(key) },
    setAttribute: (key, value) => attributes.set(key, value),
    removeAttribute: key => attributes.delete(key)
  };
  for (const dark of [false, true]) {
    attributes.set("data-appearance-focus-mark", "1");
    applyAppearance(root, palette, dark);
    assert.ok(!attributes.has("data-appearance-focus-mark"));
    assert.ok(attributes.has("data-custom-appearance"));
    assert.ok(properties.has("--active-bg"));
    assert.ok(properties.has("--selection-line"));
  }
  assert.deepEqual(unpackAppearance(packAppearance(palette)), palette);
  assert.equal(previewColours(preset(), 0)[4], 0x039b);
});

test("an invalid colour identifies its palette, role and surface", () => {
  const palette = preset(2);
  palette.colors[1][2] = palette.colors[1][0];
  assert.ok(appearanceIssues(palette).some(issue =>
    issue.mode === 1 && issue.type === "contrast" && issue.role === 2 && issue.surface === 0));
});

test("saving Factory before the first scan preserves an explicit choice", () => {
  const factory = preset();
  const car = preset(2, 8);
  assert.equal(mergeAppearance(factory, null, car).conflict, false);
  const chosen = mergeAppearance(factory, null, car, true);
  assert.ok(chosen.conflict);
  assert.equal(chosen.draft.enabled, false);
  assert.equal(chosen.draft.revision, 8);
});

test("a backup saves the active and last custom palettes without sync approval", () => {
  const values = new Map();
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  const custom = preset(2, 3);
  custom.colors[1][8] = 0x7777;
  saveCarState(storage, {
    ...defaultCarState(), appearance: preset(), appearanceCustom: custom
  });
  const backup = buildBackupPayload(storage);
  const { carState } = restoreBackupPayload(storage, backup);
  assert.equal(carState.appearanceBase, null);
  assert.ok(carState.appearanceUnpairedEdit);
  assert.deepEqual(carState.appearanceCustom, custom);
});
const fullPresetVectors = vectors;


import { PRESETS, CUSTOM_PRESET, normaliseThemeLibrary, addTheme, renameTheme, removeTheme, loadTheme, THEME_LIBRARY_MAX } from '../appearance.js';
test('all added presets validate, round-trip and stay distinct',()=>{
  assert.equal(PRESETS.length,6);
  const signatures=new Set();
  for(let i=0;i<CUSTOM_PRESET;i++){
    const p=preset(i,4);assert.ok(validAppearance(p),PRESETS[i]);
    assert.deepEqual(unpackAppearance(packAppearance(p)),p);
    assert.equal(hex(preset(i,0x12345678)),fullPresetVectors[i]);
    signatures.add(hex(p));
  }
  assert.equal(signatures.size,5);
});
test('library snapshots survive switching, never overwrite, and rebase revision',()=>{
  const one=preset(3,9),two=preset(4,10);
  let lib=addTheme([],"My Scenic",one).entries;
  lib=addTheme(lib,"Silver cockpit",two).entries;
  assert.equal(lib.length,2);
  assert.equal(addTheme(lib,"my scenic",two).error,"Theme name already used");
  assert.ok(equalAppearance(loadTheme(lib,1,42),one));assert.equal(loadTheme(lib,1,42).revision,42);
  one.colors[0][8]=123;assert.notEqual(loadTheme(lib,1,42).colors[0][8],123);
  lib=renameTheme(lib,1,"Aqua cockpit").entries;assert.equal(lib[0].name,"Aqua cockpit");
  lib=removeTheme(lib,1);assert.equal(lib.length,1);assert.equal(loadTheme(lib,1,1),null);
  assert.equal(normaliseThemeLibrary(undefined,two).length,1);
  assert.equal(normaliseThemeLibrary([],two).length,0);
  let full=[];for(let i=0;i<THEME_LIBRARY_MAX;i++)full=addTheme(full,`Theme ${i}`,two).entries;
  assert.equal(addTheme(full,"Overflow",two).error,"Theme library full");
});
test('library backup round trip retains all named entries without sync approval',()=>{
 const values=new Map(),storage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)};
 const lib=addTheme(addTheme([],"One",preset(3)).entries,"Two",preset(4)).entries;
 saveCarState(storage,{...defaultCarState(),appearance:preset(3),appearanceLibrary:lib});
 const backup=buildBackupPayload(storage);assert.deepEqual(backup.appearanceLibrary,lib);
 const restored=restoreBackupPayload(storage,backup).carState;assert.deepEqual(restored.appearanceLibrary,lib);assert.equal(restored.appearanceBase,null);
});

import { routeInks, mapColours, setMapMode, cloneAppearance, CUSTOM_PRESET as mapPresetCount } from '../appearance.js';
test('Day and Night maps round-trip over the extended appearance packet', () => {
  for (let i = 0; i < mapPresetCount; ++i) {
    const profile = preset(i, 7);
    const pair = [0, 1].map(m => mapColours(profile, m));
    assert.equal(packAppearance(profile).length, 42);
    setMapMode(profile, 2);
    assert.deepEqual(profile.mapColors, pair);
    const bytes = packAppearance(profile);
    assert.equal(bytes.length, i ? 83 : 79);
    for(const row of pair) assert.notEqual(row[9],row[7]);
    if (!i) assert.equal(hex(profile), "020007000000FFFFFFFFA30867195CAEA3088B096880906383088308FFFF5EE7CA19FFFFFF8EDAFCD77C82FFFFBFEF5665784C5ABEBCA6559E50E183EBA3082B2AF243574C42004C1A4A2B36FBE8F4");
    assert.equal(buildClp3Appearance(profile, 1).title.length, i ? 183 : 175);
    assert.deepEqual(unpackAppearance(bytes), profile);
    assert.equal(unpackAppearance(bytes.slice(0, 42)), null);
    bytes[42] = 3;
    assert.equal(unpackAppearance(bytes), null);
    const invalid = cloneAppearance(profile);
    invalid.mapColors[0][7] = pair[0][0];
    assert.equal(validAppearance(invalid), false);
    setMapMode(profile, 1);
    assert.deepEqual(mapColours(profile, 0), mapColours(preset(), 0));
    setMapMode(profile, 2);
    assert.deepEqual(profile.mapColors, pair);
  }
});
test('factory HUD with custom map survives theme, backup and conflict resolution', () => {
  const profile = preset(0, 2);
  setMapMode(profile, 2);
  profile.mapColors[1][5] = 0x1864;
  const lib = addTheme([], 'River', profile).entries;
  const values = new Map();
  const storage = {getItem: k => values.get(k) ?? null, setItem: (k,v) => values.set(k,v)};
  saveCarState(storage, {...defaultCarState(), appearance: profile, appearanceLibrary: lib});
  const car = restoreBackupPayload(storage, buildBackupPayload(storage)).carState;
  assert.deepEqual(loadTheme(car.appearanceLibrary, 1, 2), profile);
  assert.ok(equalAppearance(car.appearance, profile));
  assert.ok(mergeAppearance(profile, preset(0,2), preset(1,3)).conflict);
});

test('future routes preserve legacy defaults and round-trip extended v3 colours',()=>{
  const p=preset(0,7);setMapMode(p,2);
  const legacy=packAppearance(p);assert.equal(legacy.length,79);
  assert.deepEqual(unpackAppearance(legacy),p);
  const old=cloneAppearance(p);old.mapColors=old.mapColors.map(row=>row.slice(0,9));
  assert.ok(validAppearance(old));assert.ok(equalAppearance(old,p));assert.deepEqual(cloneAppearance(old),p);
  p.mapColors[0][9]=0x001f;p.mapColors[1][9]=0xffe0;
  const bytes=packAppearance(p);assert.equal(bytes.length,83);assert.equal(bytes[0],3);
  assert.deepEqual(unpackAppearance(bytes),p);assert.equal(unpackAppearance(bytes.slice(0,79)),null);
  assert.equal(buildClp3Appearance(p,1).title.length,183);
  assert.equal(buildClp3Appearance(p,1).artist,"Appearance v3");
  p.mapColors[0][9]=p.mapColors[0][0];assert.equal(validAppearance(p),false);
});

test("Link map distinguishes future legs across built-in day and night themes", () => {
  for (const dark of [false,true]) {
    const colours = new Set();
    for (let i=1; i<mapPresetCount; i++) {
      const inks = routeInks(preset(i),dark);
      assert.notEqual(inks.route, inks.future);
      colours.add(inks.future);
    }
    assert.equal(colours.size,mapPresetCount-1);
  }
});

test("v4 day and night overlays fit one title and preserve case on the car",()=>{
  const p=preset(0,7);setMapMode(p,2);
  p.mapColors[0][10]=31;p.mapColors[1][11]=63488;
  const raw=packAppearance(p);
  assert.equal(raw.length,91);assert.equal(raw[0],4);
  assert.deepEqual(unpackAppearance(raw),p);
  assert.equal(buildClp3Appearance(p,1).title,"CLP3:A:BAAHAAAA_____6MIZxlcrqMIiwlogJBjgwiDCP__XufKGf___47a_Nd8gv__v-9WZXhMWr68plWeUOGD66MIKyryQ1dMQgBMGkorNvvo9Pp6v6MfAACj8E8A-A:0001:7DEB");
  p.mapColors[0][11]=31;assert.equal(validAppearance(p),false);
});

test("split cabin themes resolve each period independently, including diversion colours",()=>{
  for(let d=0;d<mapPresetCount;d++)for(let n=0;n<mapPresetCount;n++){
    const profile=preset(d);profile.enabled=true;profile.colors[1]=preset(n).colors[1];
    const day=mapColours(profile,0),night=mapColours(profile,1);
    assert.deepEqual(day,mapColours(preset(d),0));
    assert.deepEqual(night,mapColours(preset(n),1));
    for(const row of [day,night]){
      assert.equal(row.length,12);
      assert.equal(new Set([row[7],row[9],row[10],row[11]]).size,4);
    }
  }
});
