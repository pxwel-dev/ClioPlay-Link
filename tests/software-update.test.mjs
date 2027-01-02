import test from "node:test";
import assert from "node:assert/strict";
import {carUpdateStatus,sendGroup,updateOffer} from "../software-update.js";

test("multiple losses and lost ACK only retransmit missing indices",async()=>{
  const batches=[];
  const replies=[3,12,null];
  await sendGroup(16,50,async ids=>{batches.push(ids);return replies.shift()},async base=>{
    assert.equal(base,16);
    return -1;
  });
  assert.deepEqual(batches,[Array.from({length:16},(_,i)=>16+i),[19],[28]]);
});
test("missing feedback packet uses a silent bitmap query",async()=>{
  const batches=[];
  await sendGroup(32,35,async ids=>{batches.push(ids);return ids.length===3?null:-1},async()=>2);
  assert.deepEqual(batches,[[32,33,34],[34]]);
});
test("unresponsive receivers cannot cause unbounded retries",async()=>{
  await assert.rejects(sendGroup(0,16,async()=>null,async()=>null),/No reply/);
  await assert.rejects(sendGroup(0,16,async()=>0),/Too many/);
});
test("only offer a matching variant on capable cars",()=>{
  const release={version:"5.0.1",bluetooth:{0:{size:1024,sha256:"f".repeat(64)}}};
  assert.equal(updateOffer(release,{}),null);
  assert.equal(updateOffer(release,{updateVariant:1}),null);
  assert.equal(updateOffer(release,{updateVariant:0}).size,1024);
});

test("resume requests only the reported gap",async()=>{
  const batches=[];
  await sendGroup(48,60,async ids=>{batches.push(ids);return -1},null,7);
  assert.deepEqual(batches,[[55]]);
});

test("dialog verifies download, waits for car and retransmits only the NACKed packet",async t=>{
  const {showUpdate}=await import("../software-update.js");
  const {ClioTransport}=await import("../transport.js");
  const data=new Uint8Array(1024);
  data.set([67,80,85,49,5,0,1,0]);
  const sha256=Buffer.from(await crypto.subtle.digest("SHA-256",data)).toString("hex");
  const patch=data.slice(0,256);
  patch[2]=68;
  patch.fill(255,152,184);
  const delta={size:patch.length,baseHash:"f".repeat(64),
    sha256:Buffer.from(await crypto.subtle.digest("SHA-256",patch)).toString("hex")};
  const release={version:"5.0.1",bluetooth:{0:{size:data.length,sha256,deltas:{"5.0.0":delta}}}};
  const car={version:"5.0.0",updateVariant:0,deltaUpdates:true};
  const offer=updateOffer(release,car);
  assert.equal(offer.size,patch.length);
  assert.equal(updateOffer(release,{...car,deltaUpdates:false}).size,data.length);
  assert.equal(updateOffer(release,{...car,version:"4.9.9"}).size,data.length);
  const dialog={output:{},button:{},progress:{},querySelector(s){return this[s]},showModal(){}};
  const doc=new EventTarget();
  doc.getElementById=()=>dialog;
  const tx=new ClioTransport({});
  const audio=[];
  let armed=false,mismatch=true;
  const respond=bits=>bits.forEach(bit=>tx._onAvrcpSignal(!bit));
  tx._openSession=async()=>{};
  tx.closeSession=()=>{};
  let nonce;
  tx._publishMetadata=meta=>{
    if(meta.title.startsWith("CPU1-9993-")){
      assert.equal(meta.artist,"ClioPlay Link");
      nonce=meta.title.slice(10);
      return respond([1,1,0,1]);
    }
    if(/^CPU1-999[6789]-/.test(meta.title)){
      assert.ok(nonce);
      assert.equal(meta.title.slice(10),nonce);
      nonce=null;
    }
    if(meta.title.startsWith("CPU1-9998-")){
      assert.equal(meta.artist,"CPD1-"+delta.baseHash);
      if(mismatch)return respond([1,1,1,0]);
    }
    assert.match(meta.title,/^CPU1-999[89]-[a-f0-9]{8}$/);
    assert.equal(meta.album,"CLIOPLAY-UPDATE");
    armed=true;
    respond([1,0,1,0]);
  };
  class Context {
    state="running";
    resume(){}
    async close(){}
    createBuffer(ch,length){return {duration:0,length,copyToChannel(){}}}
    createBufferSource(){
      return {connect(){},start(){
        assert.ok(armed);
        audio.push(this.buffer.length);
        respond(audio.length===1?[1,1,0,0,0]:[0]);
      }};
    }
  }
  for(const [key,value] of Object.entries({document:doc,AudioContext:Context,fetch:async url=>new Response(url.endsWith("-from-5.0.0.cpupd")?patch:data)})){
    const previous=globalThis[key];
    globalThis[key]=value;
    t.after(()=>{if(previous===undefined)delete globalThis[key];else globalThis[key]=previous});
  }
  showUpdate(offer,tx);
  for(let i=0;i<100&&!dialog.button.onclick;i++)await new Promise(resolve=>setTimeout(resolve,5));
  await dialog.button.onclick();
  assert.deepEqual(audio,[]);
  assert.match(dialog.output.textContent,/Different installed build/);
  await dialog.button.onclick();
  const {packetSamples}=await import("../update-modem.js");
  assert.deepEqual(audio,[2*packetSamples(false),packetSamples(true)]);
  assert.equal(dialog.progress.value,1);
  assert.equal(tx.busy,false);
  assert.equal(tx.updateSignal,null);
  mismatch=false;
  dialog.button.onclick=null;
  const sent=[];
  showUpdate(offer,tx,v=>sent.push(v));
  for(let i=0;i<100&&!dialog.button.onclick;i++)await new Promise(resolve=>setTimeout(resolve,5));
  await dialog.button.onclick();
  assert.equal(audio.length,3);
  assert.equal(dialog.progress.value,1);
  assert.deepEqual(sent,["5.0.1"]);
});

test("carUpdateStatus distinguishes a sent package from a confirmed installation",async()=>{
  const {compareVersions}=await import("../release-notice.js");
  const release={version:"5.1.3"};
  assert.equal(carUpdateStatus({},release,compareVersions),null);
  assert.deepEqual(carUpdateStatus({version:"5.1.2"},release,compareVersions),{state:"available",version:"5.1.3"});
  assert.deepEqual(carUpdateStatus({version:"5.1.2",sentUpdateVersion:"5.1.3"},release,compareVersions),{state:"sent",version:"5.1.3"});
  assert.deepEqual(carUpdateStatus({version:"5.1.3",sentUpdateVersion:"5.1.3"},release,compareVersions),{state:"current",version:"5.1.3"});
  assert.deepEqual(carUpdateStatus({version:"5.1.2",sentUpdateVersion:null},release,compareVersions),{state:"available",version:"5.1.3"});
});

test("stereo calibration, manual full selection, 64-packet parity and 6-bit gap feedback",async t=>{
  const {showUpdate}=await import("../software-update.js");
  const {stereoSamples,packetSamples}=await import("../update-modem.js");
  const {ClioTransport}=await import("../transport.js");
  const tx=new ClioTransport({});
  const data=crypto.getRandomValues(new Uint8Array(65*512));
  data.set([67,80,85,49,5,0,1,0]);
  const patch=data.slice(0,256);
  patch[2]=68;
  const entry=async bytes=>({size:bytes.length,sha256:Buffer.from(await crypto.subtle.digest("SHA-256",bytes)).toString("hex")});
  const full=await entry(data);
  full.deltas={"5.0.0":{...await entry(patch),baseHash:Buffer.from(patch.slice(152,184)).toString("hex")}};
  const offer=updateOffer({version:"5.0.1",bluetooth:{0:full}},
    {version:"5.0.0",updateVariant:0,deltaUpdates:true,stereoUpdates:true});
  const alternate={};
  const dialog={output:{},button:{},progress:{},querySelector(s){return s==="#useFullUpdate"?alternate:this[s]},showModal(){}};
  const doc=new EventTarget();
  doc.getElementById=()=>dialog;
  let mode=3;
  const played=[];
  const respond=bits=>bits.forEach(bit=>tx._onAvrcpSignal(!bit));
  tx._openSession=async()=>{};
  tx.closeSession=()=>{};
  let nonce;
  tx._publishMetadata=meta=>{
    if(meta.title.startsWith("CPU1-9993-")){
      assert.equal(meta.artist,"ClioPlay Link");
      nonce=meta.title.slice(10);
      return respond([1,1,0,1]);
    }
    if(/^CPU1-999[6789]-/.test(meta.title)){
      assert.ok(nonce);
      assert.equal(meta.title.slice(10),nonce);
      nonce=null;
    }
    if(meta.title.startsWith("CPU1-9997-"))return respond([1,0,1,0]);
    assert.match(meta.title,/^CPU1-9995-/);
    respond(mode===3?[1,0,1,0]:mode===2?[1,0,1,1]:[1,1,1,0]);
  };
  class Context {
    state="running";
    resume(){}
    async close(){}
    createBuffer(channels,length){
      const pcm=Array.from({length:channels},()=>new Float32Array(length));
      return {duration:0,pcm,copyToChannel(data,ch,off){pcm[ch].set(data,off)}};
    }
    createBufferSource(){
      return {connect(){},start(){
        const pcm=this.buffer.pcm;
        played.push([pcm.length,pcm[0].length]);
        if(played.length===1)return;
        respond(played.length===2?[1,1,1,0,1,1,1]:[0]); // missing packet 59
      }};
    }
  }
  for(const [key,value] of Object.entries({document:doc,AudioContext:Context,fetch:async url=>new Response(url.includes("-from-")?patch:data)})){
    const previous=globalThis[key];globalThis[key]=value;
    t.after(()=>{if(previous===undefined)delete globalThis[key];else globalThis[key]=previous});
  }
  // A readiness response from an old session cannot replace the probe.
  const publish=tx._publishMetadata;
  tx._publishMetadata=()=>respond([1,0,1,0]);
  showUpdate(offer,tx);
  for(let i=0;i<100&&!dialog.button.onclick;i++)await new Promise(r=>setTimeout(r,5));
  await dialog.button.onclick();
  assert.match(dialog.output.textContent,/No reply/);
  assert.deepEqual(played,[]);
  // Link must stay silent if the phone leaves the foreground between
  // the probe and the car confirming that audio has been muted.
  tx._publishMetadata=meta=>{
    if(meta.title.startsWith("CPU1-9993-"))return publish(meta);
    assert.equal(meta.title.slice(10),nonce);
    doc.dispatchEvent(new Event("visibilitychange"));
  };
  await dialog.button.onclick();
  assert.match(dialog.output.textContent,/Paused/);
  assert.equal(tx.updateSignal,null);
  assert.equal(tx.busy,false);
  assert.deepEqual(played,[]);
  // Even a delayed, valid probe response is insufficient by itself.
  tx._publishMetadata=meta=>{
    if(meta.title.startsWith("CPU1-9993-"))return setTimeout(()=>publish(meta),10);
    assert.equal(meta.title.slice(10),nonce);
    respond([0,0,0,0]);
  };
  await dialog.button.onclick();
  assert.match(dialog.output.textContent,/Car not ready/);
  assert.deepEqual(played,[]);
  tx._publishMetadata=publish;
  for(mode of [3,2,0]){
    played.length=0;
    showUpdate(offer,tx);
    for(let i=0;i<100&&!dialog.button.onclick;i++)await new Promise(r=>setTimeout(r,5));
    assert.equal(alternate.hidden,false);
    await alternate.onclick();
    await dialog.button.onclick();
    assert.deepEqual(played[0],[2,4*stereoSamples(3)+3*stereoSamples(2)]);
    assert.deepEqual(played[1],mode?[2,65*stereoSamples(mode)]:[1,64*packetSamples(false)]);
    assert.deepEqual(played[2],mode?[2,stereoSamples(2)]:[1,packetSamples(true)]);
    assert.equal(played.length,4);
    assert.equal(dialog.progress.value,1);
    assert.equal(tx.busy,false);
  }
});

test("require the short-name launcher for v5.0.3",()=>{
  const release={version:"5.0.3",bluetoothFrom:"5.0.2",bluetooth:{0:{size:1024,sha256:"a".repeat(64)}}};
  assert.equal(updateOffer(release,{version:"5.0.1",updateVariant:0}),null);
  assert.ok(updateOffer(release,{version:"5.0.2",updateVariant:0}));
});

test("Link offers the signed files for each supported launcher and a full fallback", async () => {
  const { readFile } = await import("node:fs/promises");
  const { createHash } = await import("node:crypto");
  const read = name => readFile(new URL("../" + name, import.meta.url));
  const release = JSON.parse(await read("release.json"));
  const car = {updateVariant:0, deltaUpdates:true, stereoUpdates:true};
  assert.equal(release.version, "6.6.0");
  assert.deepEqual(release.bluetoothFrom, ["6.5.0", "6.4.1", "6.4.0", "6.3.0", "6.2.1", "6.2.0", "6.1.0", "6.0.4", "6.0.3", "6.0.2", "6.0.1", "6.0.0", "5.3.4", "5.3.3", "5.3.2", "5.3.1", "5.3.0", "5.2.2", "5.2.1", "5.2.0", "5.1.4", "5.1.3", "5.1.2", "5.1.1", "5.1.0", "5.0.3", "5.0.2"]);
  assert.deepEqual(Object.keys(release.bluetooth["0"].deltas), release.bluetoothFrom);
  for (const version of release.bluetoothFrom) {
    const patch = updateOffer(release, {...car, version});
    assert.equal(patch.from, version);
    assert.deepEqual(updateOffer(release, {...car, version, deltaUpdates:false}), {...patch.full, legacy:true});
    for (const offer of [patch, patch.full]) {
      const suffix = offer.from ? "-from-" + version : "";
      const file = await read("clioplay-" + release.version + "-0" + suffix + ".cpupd");
      assert.equal(file.length, offer.size);
      assert.equal(createHash("sha256").update(file).digest("hex"), offer.sha256);
      assert.equal(file.toString("ascii",0,4), offer.from ? "CPD1" : "CPU1");
      assert.equal(file.subarray(4,7).join("."), release.version);
      if (offer.from) assert.equal(file.toString("hex",152,184), offer.baseHash);
    }
  }
  for (const version of ["5.0.0", "5.0.1", "4.5.3", release.version, undefined])
    assert.equal(updateOffer(release, {...car,version}), null);
  assert.equal(updateOffer(release,{...car, version:"5.1.4", updateVariant:1}), null);
});


test("release bundles carry the Carminat signature and the same installed runtime", async () => {
  const { readFile } = await import("node:fs/promises");
  const { createHash, createPublicKey, verify } = await import("node:crypto");
  const { inflateRawSync } = await import("node:zlib");
  const read = name => readFile(new URL("../" + name, import.meta.url));
  const release = JSON.parse(await read("release.json"));
  // Public verification key pinned by ClioPlay in src/clio843/src/update/public.inc.
  const key = createPublicKey({format:"jwk", key:{
    kty:"OKP", crv:"Ed25519", x:"I_M3Shs7XhMTCm97aWzPQdvdNhw62nKL11NJt773kIc"
  }});
  const sha = bytes => createHash("sha256").update(bytes).digest();
  const stem = "clioplay-" + release.version + "-0";
  const full = await read(stem + ".cpupd");
  const runtime = inflateRawSync(full.subarray(152), {maxOutputLength:3145728});
  const sizes = [12,16,20].map(i => full.readUInt32LE(i));
  assert.ok(sizes.every(n => n>0));
  assert.equal(sizes.reduce((a,b) => a+b), runtime.length);
  for (const from of [null, ...release.bluetoothFrom]) {
    const file = from ? await read(stem + "-from-" + from + ".cpupd") : full;
    assert.equal(file[7], 0);
    assert.equal(file.readUInt32LE(8), file.length-152);
    assert.deepEqual(file.subarray(12,24), full.subarray(12,24));
    assert.deepEqual(sha(file.subarray(152)), file.subarray(24,56));
    assert.deepEqual(sha(runtime), file.subarray(56,88));
    assert.ok(verify(null, file.subarray(0,88), key, file.subarray(88,152)), from || "full");
  }
});
