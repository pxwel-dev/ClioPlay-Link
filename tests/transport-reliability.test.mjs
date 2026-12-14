import test from 'node:test';
import assert from 'node:assert/strict';
import {ClioTransport} from '../transport.js';
import {buildClp3Ping} from '../protocol.js';
import {fetchForecastBank} from '../adaptive-weather.js';
import {encodeH2,encodeH2Record} from '../forecast-h2.js';
const yes=()=>true,NOW=1800000000;
const wait=ms=>new Promise(r=>setTimeout(r,ms));
function setup(){let seq=0;const tx=new ClioTransport({nextSeq:()=>++seq}),sent=[];tx._publishMetadata=p=>sent.push({p,at:performance.now()});return {tx,sent};}
test('neutral fence drains delayed ACKs before next waiter and serializes callers',async()=>{
 const {tx,sent}=setup();const packet=buildClp3Ping(1);const start=performance.now();
 const op=tx._sendOne(packet,{ackTimeoutMs:1000});
 assert.equal(sent[0].p.artist,'CLP-ACK-FENCE');assert.equal(tx.pendingAck,null);
 assert.equal((await tx._sendOne(buildClp3Ping(2))).status,'busy');
 await wait(150);tx._onAvrcpSignal(true);assert.equal(tx.pendingAck,null);
 while(sent.length<2&&performance.now()-start<2200)await wait(20);
 assert.equal(sent.length,2);assert.ok(sent[1].at-start>=780);assert.equal(sent[1].p.title,packet.title);
 assert.ok(tx.pendingAck);tx._onAvrcpSignal(true);assert.equal((await op).status,'ack');
});
test('same sequence retry publishes explicit replay marker, never repeats after NACK',async()=>{
 const {tx,sent}=setup();const packet=buildClp3Ping(0x1234);
 const op=tx._sendOne(packet,{ackTimeoutMs:60,retryOnce:true});
 const start=performance.now();while(sent.length<4&&performance.now()-start<3000)await wait(10);
 assert.equal(sent[2].p.artist,'CLP-ACK-RETRY:1234');assert.equal(sent[3].p.title,packet.title);
 tx._onAvrcpSignal(false);assert.equal((await op).status,'nack');assert.equal(sent.length,4);
});
test('revocation during drain prevents command publication',async()=>{
 const {tx,sent}=setup();let allowed=true;const op=tx._sendOne(buildClp3Ping(1),{isAllowed:()=>allowed,retryOnce:true});
 await wait(100);allowed=false;assert.equal((await op).status,'denied');assert.equal(sent.length,1);
});
test('weather chunks report exact failed stage and skip commit',async()=>{
 const {tx,sent}=setup();tx._openSession=async()=>{};tx.closeSession=()=>{};
 const row=encodeH2Record({id:1,lat_e4:0,lon_e4:0,fetched:NOW,start:NOW,issue:0,bank:1},Array.from({length:25},()=>[10,20,40,1000,0,25,0]));
 tx._sendOne=async(p,o)=>{sent.push({p,o});return {status:p.title.startsWith('CLP3:V:D3:')&&p.title.split(':')[4]==='1'?'timeout':'ack'};};
 const r=await tx.sendDurableH2ForecastSnapshot(encodeH2([row]),{isAllowed:yes,now:()=>NOW});
 assert.deepEqual(r,{ok:false,status:'timeout',stage:'chunk',done:1,total:2});assert.ok(!sent.some(x=>x.p.title.startsWith('CLP3:V:E3:')));assert.ok(sent.every(x=>x.o.retryOnce));
});
test('provider failure details are bounded and do not retain URL or response body',async()=>{
 const r=await fetchForecastBank([[0,0]],{isOnlineAllowed:yes,now:()=>NOW,fetcher:async()=>({ok:false,status:503})});
 assert.equal(r.diagnostics.httpStatus,503);assert.equal(r.diagnostics.reason,'http');assert.equal(r.diagnostics.requested,1);
 const bad=await fetchForecastBank([[0,0]],{isOnlineAllowed:yes,now:()=>NOW,fetcher:async()=>({ok:true,json:async()=>[]})});
 assert.equal(bad.diagnostics.reason,'response-count');assert.equal(bad.diagnostics.received,0);
 const net=await fetchForecastBank([[0,0]],{isOnlineAllowed:yes,now:()=>NOW,fetcher:async()=>{throw Error('private URL https://example.invalid/?lat=0');}});
 assert.equal(net.diagnostics.reason,'network');assert.ok(!JSON.stringify(net).includes('private URL'));
});

test('habitual upload requires distinct batch receipt after commit',async()=>{
 const {tx,sent}=setup();tx._openSession=async()=>{};tx.closeSession=()=>{};
 const row=encodeH2Record({id:1,lat_e4:0,lon_e4:0,fetched:NOW,start:NOW,issue:0,bank:2},Array.from({length:25},()=>[10,20,40,1000,0,25,0]));let fail=false;
 tx._sendOne=async(p,o)=>{sent.push({p,o});return {status:fail&&p.title.startsWith('CLP3:V:J3:')?'nack':'ack'};};
 const opts={isAllowed:yes,habitualAllowed:yes,habitualEpoch:1,now:()=>NOW};const snap=encodeH2([row]);const r=await tx.sendDurableH2ForecastSnapshot(snap,opts);assert.equal(r.ok,true);assert.equal(r.stage,'habitual-readback');assert.match(sent.at(-1).p.title,/^CLP3:V:J3:/);
 fail=true;assert.equal((await tx.sendDurableH2ForecastSnapshot(snap,opts)).status,'commit-unverified');assert.equal((await tx.sendDurableH2ForecastSnapshot(snap,{...opts,recoverDynamic:true})).status,'invalid-replacement');
});

test('legacy fallback cannot survive cancellation or permission revocation during its delay',async()=>{
 for(const cancel of [true,false]){
  const {tx,sent}=setup();tx.busy=true;tx._drainSignals=async()=> 'ready';let allowed=true;
  const op=tx._sendOne(buildClp3Ping(1),{ackTimeoutMs:5,legacyFallbackMs:100,isAllowed:()=>allowed});
  // Wait until the command timeout has fired and the fallback delay is pending.
  while(sent.length===0||tx.pendingAck)await wait(1);
  if(cancel)tx.cancel();else allowed=false;
  assert.equal((await op).status,cancel?'cancelled':'denied');assert.equal(sent.length,1);
 }
});
test('destination never publishes legacy fallback after cancellation',async()=>{
 const {tx,sent}=setup();tx._openSession=async()=>{};tx._sendOne=async()=>{tx.cancel();return {status:'legacy',rttMs:5};};
 tx._waitTimed=async()=>assert.fail('cancelled fallback must not wait or publish');
 assert.equal((await tx.sendDestination(54.98,-1.7,'Test')).status,'cancelled');assert.equal(sent.length,0);
});
test('cancelled media startup cannot reactivate a session or republish a legacy command',async()=>{
 const {tx,sent}=setup();let finishPlay;
 const saved=Object.getOwnPropertyDescriptor(globalThis,'navigator');const savedWindow=globalThis.window;
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{mediaSession:{setActionHandler(){}}}});globalThis.window={MediaMetadata:class{}};
 tx.audioEl={paused:true,ended:false,play:()=>new Promise(r=>{finishPlay=r;}),pause(){this.paused=true;}};tx.busy=true;
 try{
  const op=tx._openSession({version:2,title:'CLP2:test',artist:'',album:''},8);
  assert.equal(sent.length,1);tx.cancel();finishPlay();await op;
  assert.equal(sent.length,1);assert.equal(tx.sessionOpen,false);
 }finally{
  if(tx.audioUrl)URL.revokeObjectURL(tx.audioUrl);
  if(saved)Object.defineProperty(globalThis,'navigator',saved);else delete globalThis.navigator;
  if(savedWindow===undefined)delete globalThis.window;else globalThis.window=savedWindow;
 }
});
