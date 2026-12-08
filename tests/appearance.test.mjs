import test from 'node:test';import assert from 'node:assert/strict';
import { preset, validAppearance, packAppearance, unpackAppearance, mergeAppearance, equalAppearance, focusNeedsMark, appearanceIssues, previewColours } from '../appearance.js';
import { buildClp3Appearance } from '../protocol.js';
import { buildBackupPayload, restoreBackupPayload, saveCarState, defaultCarState } from '../places-store.js';
const hex=p=>Buffer.from(packAppearance(p)).toString('hex').toUpperCase();
const vectors=['010078563412FFFFFFFFA30867195CAEA3088B096880906383088308FFFF5EE7CA19FFFFFF8EDAFCD77C','010178563412DFEFDFF7A30867195CAEA3088B096880D263A408C408FFFF5EE7CA19FFFFFF8EDAFCD77C','010178563412BCFFDDFFA3086719D4F6A30821598069A993A118C220FFFF5EE72159FFFF6EFEEBFDCDBC','0101785634127FFFBFFFA30867193FDEA308AC38EE50748B64188518FFFF5EE7EC38FFFF1FDE7FE558A4'];
test('C and JS share exact bytes for all presets',()=>{for(let i=0;i<4;i++){const p=preset(i,0x12345678);assert.equal(hex(p),vectors[i]);assert.deepEqual(unpackAppearance(packAppearance(p)),p);}});
test('invalid contrast and truncated packets are rejected',()=>{const p=preset(1);p.colors[0][2]=p.colors[0][0];assert.equal(validAppearance(p),false);assert.throws(()=>packAppearance(p));assert.equal(unpackAppearance(new Uint8Array(41)),null);});
test('QR refresh preserves a local edit and flags concurrent car changes',()=>{const base=preset(0,3),draft=preset(2,3),incoming=preset(3,4);const result=mergeAppearance(draft,base,incoming);assert.equal(result.conflict,true);assert.ok(equalAppearance(result.draft,draft));assert.equal(result.draft.revision,4);assert.equal(mergeAppearance(base,base,incoming).conflict,false);});
test('one bounded CLP3 appearance packet',()=>{const p=preset(2,3),pkt=buildClp3Appearance(p,1);assert.match(pkt.title,/^CLP3:A:[0-9A-F]{84}:0001:[0-9A-F]{4}$/);assert.ok(pkt.title.length<193);});


test("existing palettes with matching focus and panel colours render a focus marker", () => {
  const legacy = Uint8Array.from(Buffer.from(
    "010178563412FFFFFFFFA30867195CAEA3088B096880906383088308FFFF5EE7CA19FFFFFF8EDAFCD77C", "hex"));
  const palette = unpackAppearance(legacy);
  assert.ok(palette);
  for (const colours of palette.colors) {
    colours[4] = colours[1];
    colours[5] = colours[2];
    assert.ok(focusNeedsMark(colours));
  }
  assert.ok(validAppearance(palette));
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
