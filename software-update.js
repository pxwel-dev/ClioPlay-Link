import { packet, packetSamples, rate, stereoPacket, stereoSamples } from "./update-modem.js";

export function carUpdateStatus(car, release, compare) {
  if (!car?.version) return null;
  if (car.sentUpdateVersion && compare(car.sentUpdateVersion, car.version) > 0) {
    return { state: "sent", version: car.sentUpdateVersion };
  }
  if (release?.version && compare(release.version, car.version) > 0) {
    return { state: "available", version: release.version };
  }
  return { state: "current", version: car.version };
}

export function updateOffer(release, car) {
  if (!release || ![0,1].includes(car.updateVariant) ||
      !/^\d+\.\d+\.\d+$/.test(release.version)) return null;
  // Earlier launchers cannot boot the short SD update markers.
  // Old notices name one base. A release can also list several tested launchers.
  const bases = release.bluetoothFrom;
  if (bases !== undefined) {
    const allowed = Array.isArray(bases) ? bases : [bases];
    if (typeof car.version !== "string" || !allowed.includes(car.version)) return null;
  }
  const entry = release.bluetooth?.[car.updateVariant];
  const valid = item => item && Number.isInteger(item.size) && item.size>=152 &&
    item.size<=1572864 && /^[0-9a-f]{64}$/.test(item.sha256);
  if (!valid(entry)) return null;
  const full = {size:entry.size, sha256:entry.sha256, version:release.version,
    variant:car.updateVariant, legacy:car.deltaUpdates!==true,stereo:car.stereoUpdates===true};
  const patch = entry.deltas?.[car.version];
  if (!full.legacy && /^\d+\.\d+\.\d+$/.test(car.version) && valid(patch) &&
      patch.size>=184 && patch.size<full.size && /^[0-9a-f]{64}$/.test(patch.baseHash)) {
    return {...full,size:patch.size,sha256:patch.sha256,from:car.version,baseHash:patch.baseHash,full};
  }
  return full;
}

const hex = bytes => Array.from(bytes,x=>x.toString(16).padStart(2,"0")).join("");

async function download(offer, signal) {
  const suffix=offer.from?`-from-${offer.from}`:"";
  const res = await fetch(`./clioplay-${offer.version}-${offer.variant}${suffix}.cpupd`,
    { cache:"no-store", redirect:"error", signal });
  if (!res.ok || Number(res.headers.get("content-length")) > offer.size) throw Error("Download failed");
  const data = new Uint8Array(offer.size);
  let used = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (used + value.length > data.length) {
      await reader.cancel();
      throw Error("Oversized download");
    }
    data.set(value, used);
    used += value.length;
  }
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  if (used !== data.length || hex(hash) !== offer.sha256 ||
      String.fromCharCode(...data.slice(0,4)) !== (offer.from?"CPD1":"CPU1") ||
      (offer.from && hex(data.slice(152,184))!==offer.baseHash) ||
      data.slice(4,7).join(".") !== offer.version || data[7] !== offer.variant)
    throw Error("Download did not match the release");
  return data;
}

// Group boundaries never change on retry. A lost feedback request is
// recovered over silent metadata, without replaying the audio group.
export async function sendGroup(base, count, send, query, firstMissing, width=16) {
  const length = Math.min(width,count-base);
  let missing = firstMissing ?? await send(Array.from({length},(_,i)=>base+i));
  for (let attempt=0;attempt<width*2+2;attempt++) {
    if (missing === -1) return;
    if (missing === null || missing < 0 || missing >= length) {
      missing = await query(base);
      if (missing === null) throw Error("No reply from the car");
    } else {
      missing = await send([base+missing],true);
    }
  }
  throw Error("Too many retries");
}

function waitReply(transport, signal, timeout, hello=false, earliest=0, width=16) {
  return new Promise(resolve => {
    let bits=[];
    function finish(value) {
      clearTimeout(timer);
      signal.removeEventListener("abort",abort);
      transport.updateSignal=null;
      resolve(value);
    }
    const abort=()=>finish(null);
    const timer=setTimeout(abort,timeout);
    signal.addEventListener("abort",abort,{once:true});
    transport.updateSignal=ok=>{
      if (performance.now()<earliest) return;
      bits.push(ok?0:1);
      if (hello) {
        if(bits.length===4){
          if(hello==="probe")finish(bits.join("")==="1101");
          else if(bits.join("")==="1110")finish("full");
          else finish(bits.slice(0,3).join("")==="101"?bits[3]:null);
        }
      } else if(!bits[0]) finish(-1);
      else if(bits.length===(width===64?7:5)) {
        finish(bits.slice(1).reduce((index,bit,i)=>index+(bit<<i),0));
      }
    };
  });
}

async function stream(data, transport, signal, status, progress, cursor) {
  if (transport.busy || transport.weatherForeground || transport.sessionOpen)
    throw Error("Finish the other Bluetooth transfer first");
  const ctx=new AudioContext();
  const count=Math.ceil(data.length/512);
  let wake;
  const width=cursor.stereo?64:16;
  let depth=0;
  transport.busy=true;
  transport.cancelled=false;
  const stop=()=>{ctx.close().catch(()=>{});};
  signal.addEventListener("abort",stop,{once:true});
  function check(){
    signal.throwIfAborted();
    if(transport.cancelled||document.hidden||ctx.state!=="running")throw Error("Transfer paused");
  }
  const randomNonce=()=>crypto.getRandomValues(new Uint32Array(1))[0].toString(16).padStart(8,"0");
  async function query(base,nonce=randomNonce()){
    check();
    const hello=base>=9994;
    const reply=waitReply(transport,signal,6000,base===9993?"probe":hello,0,width);
    transport._publishMetadata({title:`CPU1-${String(base).padStart(4,"0")}-${nonce}`,
      artist:hello&&cursor.baseHash?`CPD1-${cursor.baseHash}`:"ClioPlay Link",album:"CLIOPLAY-UPDATE"});
    return reply;
  }
  function play(buffer){
    const source=ctx.createBufferSource();
    source.buffer=buffer;
    source.connect(ctx.destination);
    source.start();
  }
  async function calibrate(){
    // Reserved zero-count packets cannot enter the update file. Exercise
    // both channel paths using different pseudorandom payloads.
    const samples=4*stereoSamples(3)+3*stereoSamples(2);
    const buffer=ctx.createBuffer(2,samples,rate);
    let offset=0;
    for(let i=0;i<7;i++){
      const channels=stereoPacket(crypto.getRandomValues(new Uint8Array(512)),i,0,i<4?3:2);
      channels.forEach((pcm,ch)=>buffer.copyToChannel(pcm,ch,offset));
      offset+=channels[0].length;
    }
    play(buffer);
    await new Promise(resolve=>setTimeout(resolve,buffer.duration*1000+450));
    const result=await query(9995);
    if(result===null)throw Error("No calibration reply from the car");
    return result===0?3:result===1?2:0;
  }
  async function send(indices,retry=false){
    check();
    if(retry)cursor.losses++;
    if(depth&&cursor.losses>=4){
      if(await query(9994)!=="full")throw Error("Could not switch to mono");
      depth=0;
    }
    if(depth===3&&cursor.losses>=2)depth=2;
    const bits=retry&&depth?2:depth;
    const robust=cursor.legacy||retry||cursor.losses>=3;
    const samples=bits?stereoSamples(bits):packetSamples(robust);
    const parity=bits&&indices.length>1?new Uint8Array(512):null;
    const buffer=ctx.createBuffer(bits?2:1,(indices.length+Number(!!parity))*samples,rate);
    function encode(chunk,index,i){
      const channels=bits?stereoPacket(chunk,index,count,bits):[packet(chunk,index,count,robust)];
      channels.forEach((pcm,ch)=>buffer.copyToChannel(pcm,ch,i*samples));
    }
    indices.forEach((index,i)=>{
      const chunk=data.subarray(index*512,(index+1)*512);
      if(parity)for(let j=0;j<chunk.length;j++)parity[j]^=chunk[j];
      encode(chunk,index|(!parity&&i===indices.length-1?32768:0),i);
    });
    if(parity)encode(parity,indices[0]|0xc000,indices.length);
    const ms=buffer.duration*1000;
    const reply=waitReply(transport,signal,ms+3000,false,performance.now()+ms-50,width);
    play(buffer);
    return reply;
  }
  try {
    status.textContent="Connecting to the car…";
    await Promise.all([ctx.resume(),transport._openSession({title:""},60)]);
    try {wake=await navigator.wakeLock?.request("screen");} catch {}
    const nonce=randomNonce();
    if(!await query(9993,nonce))throw Error("No reply. Check the Bluetooth audio connection and try again.");
    status.textContent="Opening the update screen on the car…";
    const resumed=await query((cursor.baseHash?9998:9999)-(cursor.stereo?2:0),nonce);
    if(resumed==="full"&&cursor.baseHash)return "full";
    if(resumed==="full"||resumed===null)throw Error("Car not ready. Stay parked, check the GPS fix and try again.");
    if(!resumed)cursor.base=0;
    if(cursor.stereo){
      status.textContent="Testing the Bluetooth audio link…";
      depth=await calibrate();
      cursor.losses=0;
    }
    const began=performance.now(),initial=cursor.base;
    let checkPartial=resumed;
    while(cursor.base<count){
      const base=cursor.base;
      const speed=depth===3?"Fast stereo":depth===2?"Stereo":"Mono";
      const elapsed=(performance.now()-began)/1000;
      const kbps=elapsed>0?(base-initial)*4.096/elapsed:0;
      const eta=kbps>0?` • ${kbps.toFixed(1)} kbps • ~${Math.ceil((count-base)*4.096/kbps)} s left`:"";
      status.textContent=`${speed} • ${Math.floor(base*100/count)}%${eta} • Keep this screen open`;
      if(checkPartial){
        checkPartial=false;
        const missing=await query(base);
        if(missing===null)throw Error("No reply from the car");
        if(missing!==-1)await sendGroup(base,count,send,query,missing,width);
      }else await sendGroup(base,count,send,query,undefined,width);
      cursor.base+=width;
      progress.value=Math.min(1,cursor.base/count);
    }
    status.textContent="Sent. Check the version on the car and press OK to install. After a cold start, use Sync from Car.";
    return "sent";
  } finally {
    signal.removeEventListener("abort",stop);
    stop();
    await wake?.release().catch(()=>{});
    transport.updateSignal=null;
    transport.closeSession();
    transport.busy=false;
  }
}

export function showUpdate(offer,transport,onSent) {
  const dialog=document.getElementById("softwareUpdate");
  const status=dialog.querySelector("output"), progress=dialog.querySelector("progress");
  const start=dialog.querySelector("button");
  const alternate=dialog.querySelector("#useFullUpdate");
  const controller=new AbortController();

  const cancel=()=>controller.abort();
  dialog.onclose=cancel;
  progress.value=0;
  start.disabled=true;
  start.textContent="Start transfer";

  dialog.showModal();
  async function prepare(item,reason=""){
    start.disabled=true;
    start.onclick=null;
    if(alternate)alternate.hidden=true;
    start.textContent="Start transfer";
    status.textContent=reason+`Downloading ${item.from?"changes":"full update"} for v${item.version}…`;
    let data;
    try {data=await download(item,controller.signal);}
    catch(error){
      if(controller.signal.aborted)return;
      if(item.full)return prepare(item.full);
      status.textContent=error.message;
      return;
    }
    const cursor={base:0,stereo:item.stereo,legacy:item.legacy,losses:0,baseHash:item.baseHash};
    if(controller.signal.aborted)return;
    const seconds=Math.ceil(data.length/(item.stereo?10000:item.legacy?1200:2100)+5);
    const estimate=seconds<90?`${seconds} sec`:`${Math.ceil(seconds/60)} min`;
    status.textContent=reason+`${item.from?"Changes only":"Full update"} • ${Math.ceil(data.length/1024)} KiB • About ${estimate}`;
    if(alternate && offer.full){
      const other=item.full||offer;
      alternate.textContent=item.full?`Use full update (${Math.ceil(other.size/1024)} KiB)`:"Use changes only";
      alternate.hidden=!!reason;
      alternate.onclick=()=>prepare(other);
    }
    start.disabled=false;
    start.onclick=async()=>{
      if(alternate)alternate.hidden=true;
      start.disabled=true;
      const transfer=new AbortController();
      const pause=()=>transfer.abort();
      controller.signal.addEventListener("abort",pause);
      document.addEventListener("visibilitychange",pause);
      try {
        const result=await stream(data,transport,transfer.signal,status,progress,cursor);
        if(result==="full"&&!transfer.signal.aborted)
          await prepare(item.full,"Different installed build. ");
        else if(result==="sent"&&!transfer.signal.aborted)
          onSent?.(item.version);
      }
      catch(error){
        status.textContent=transfer.signal.aborted?"Paused. Resume here to continue.":error.message;
        start.textContent="Resume";
        start.disabled=false;
      } finally {
        document.removeEventListener("visibilitychange",pause);
        controller.signal.removeEventListener("abort",pause);
      }
    };
  }
  void prepare(offer);
}
