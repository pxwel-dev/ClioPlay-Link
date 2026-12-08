import test from 'node:test';import assert from 'node:assert/strict';
import { preset, validAppearance, packAppearance, unpackAppearance, mergeAppearance, equalAppearance } from '../appearance.js';
import { buildClp3Appearance } from '../protocol.js';
const hex=p=>Buffer.from(packAppearance(p)).toString('hex').toUpperCase();
const vectors=['010078563412FFFFFFFFA30867195CAEA3088B096880906383088308FFFF5EE7CA19FFFFFF8EDAFCD77C','010178563412FFFFFFFFA30867195CAEA3088B096880906383088308FFFF5EE7CA19FFFFFF8EDAFCD77C','010178563412FFFFFFFFA3086719D4F6A30821598069906383088308FFFF5EE72159FFFF6EFEEBFDD77C','010178563412FFFFFFFFA30867193FDEA308AC38EE50906383088308FFFF5EE7EC38FFFF1FDE7FE5D77C'];
test('C and JS share exact bytes for all presets',()=>{for(let i=0;i<4;i++){const p=preset(i,0x12345678);assert.equal(hex(p),vectors[i]);assert.deepEqual(unpackAppearance(packAppearance(p)),p);}});
test('invalid contrast and truncated packets are rejected',()=>{const p=preset(1);p.colors[0][2]=p.colors[0][0];assert.equal(validAppearance(p),false);assert.throws(()=>packAppearance(p));assert.equal(unpackAppearance(new Uint8Array(41)),null);});
test('QR refresh preserves a local edit and flags concurrent car changes',()=>{const base=preset(0,3),draft=preset(2,3),incoming=preset(3,4);const result=mergeAppearance(draft,base,incoming);assert.equal(result.conflict,true);assert.ok(equalAppearance(result.draft,draft));assert.equal(result.draft.revision,4);assert.equal(mergeAppearance(base,base,incoming).conflict,false);});
test('one bounded CLP3 appearance packet',()=>{const p=preset(2,3),pkt=buildClp3Appearance(p,1);assert.match(pkt.title,/^CLP3:A:[0-9A-F]{84}:0001:[0-9A-F]{4}$/);assert.ok(pkt.title.length<193);});
