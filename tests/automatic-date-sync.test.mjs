import test from 'node:test';
import assert from 'node:assert/strict';
import { ClioTransport } from '../transport.js';

test('ordinary CLP3 UTC sync retries on a long-lived page, without weather permission', async () => {
  let seq=1, sent=[];
  const tx=new ClioTransport({nextSeq:()=>seq++});
  tx.clp3Confirmed=true;
  tx._sendOne=async packet=>{sent.push(packet.title);return {status:'ack'};};
  await tx._maybeSyncClockInOpenSession();
  assert.equal(sent.length,1);assert.match(sent[0],/^CLP3:C:T:/);
  await tx._maybeSyncClockInOpenSession();assert.equal(sent.length,1);
  tx.clockSyncedAt=performance.now()-600001;
  await tx._maybeSyncClockInOpenSession();assert.equal(sent.length,2);
  tx.cancelled=true;tx.clockSyncedAt=performance.now()-600001;
  await tx._maybeSyncClockInOpenSession();assert.equal(sent.length,2);
});
test('ordinary clock NACK does not suppress later sync', async()=>{
  const tx=new ClioTransport({nextSeq:()=>1});tx.clp3Confirmed=true;
  let n=0;tx._sendOne=async()=>({status:++n===1?'nack':'ack'});
  await tx._maybeSyncClockInOpenSession();assert.equal(tx.clockSyncedThisSession,false);
  await tx._maybeSyncClockInOpenSession();assert.equal(n,2);assert.equal(tx.clockSyncedThisSession,true);
});
