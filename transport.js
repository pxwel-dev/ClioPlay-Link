import { buildPacket } from "./parser.js";
import {
  buildClp3Dest, buildClp3Prefs, buildClp3Appearance, buildClp3Fave, buildClp3Cancel,
  buildClp3SkipStop, buildClp3Clock, buildClp3QrStart, buildClp3QrAck,
  buildClp3QrDone, buildClp3Ping, buildClp3Weather,
  buildForecastClock,
  buildH2ForecastProbe, buildH2ForecastBegin, buildH2ForecastReplace, buildH2ForecastChunk, buildH2ForecastCommit, buildH2ForecastInventory, buildH2ForecastClear, buildH2ForecastRecover, buildH2RecoveryProbe, buildH2HabitualReceipt,
  buildWeatherPreferenceQuery, buildWeatherPreferenceSet, buildHabitualWeatherGrant
} from "./protocol.js";
import { forecastUtc } from "./adaptive-weather.js";
import { decodeH2 } from "./forecast-h2.js";
import { buildTripPackets, buildClp3TripPackets } from "./trip-store.js";

/**
 * Make a PCM 16-bit mono 8 kHz silent WAV blob to hold MediaSession / AVRCP
 * open on iOS Safari & Android Chrome across single or multi-packet transfers.
 */
function makeSilentWav(seconds) {
  const sec = Math.max(2, Math.min(180, Math.ceil(Number(seconds) || 4)));
  const sampleRate = 8000;
  const samples = sampleRate * sec;
  const dataBytes = samples * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  const write = (offset, text) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  write(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, dataBytes, true);
  return new Blob([buffer], { type: "audio/wav" });
}

export function mediaSupported() {
  return typeof navigator !== "undefined" &&
    "mediaSession" in navigator &&
    typeof window !== "undefined" &&
    "MediaMetadata" in window;
}

/**
 * Bidirectional CLP3 AVRCP Transport Engine with automatic v2.2 fallback.
 * - Keeps ONE silent WAV audio element playing across an entire burst so iOS/Android
 *   never drop MediaSession focus between consecutive packets.
 * - Registers MediaSession `nexttrack` (0x4b -> ACK) and `previoustrack` (0x4c -> NACK)
 *   to resolve packets in ~250-350 ms on ClioPlay v3.0.
 * - Automatically degrades cleanly to the timed v2.2 window if no ACK arrives.
 */
export class ClioTransport {
  constructor({ audioEl, nextSeq, getLegacySeconds, getForceLegacy, onStateChange, isWeatherAllowed=()=>true, reconcileWeatherPreference=null, diagnostics=null }) {
    this.audioEl = audioEl;
    this.diagnostics=diagnostics;
    this.isWeatherAllowed=isWeatherAllowed;
    this.reconcileWeatherPreference=reconcileWeatherPreference;
    this.nextSeq = nextSeq;
    this.getLegacySeconds = getLegacySeconds || (() => 4);
    this.getForceLegacy = getForceLegacy || (() => false);
    this.onStateChange = onStateChange || (() => {});

    this.audioUrl = null;
    this.busy = false;
    this.cancelled = false;
    this.sessionOpen = false;
    this.pendingAck = null; // { resolve, timer, sentAt }
    this.sendingOne = false;
    this.lastAckAt = 0;
    this.lastSignalAt = -Infinity;
    this.lastRttMs = 0;
    this.clp3Confirmed = false;
    this.batchSeq = 1;
    this.clockSyncedThisSession = false;
    this.clockSyncedAt = 0;
    this.keepAliveTimer = null;
    this.weatherForeground = false;
    this._needsDrain = true;
    this.h2ProbeConfirmed = false;
  }

  _diagnostic(kind,result){try{this.diagnostics?.record(kind,result);}catch{/* Diagnostics cannot block transport. */}}

  _bindHandlers() {
    if (!mediaSupported()) return;
    try {
      navigator.mediaSession.setActionHandler("nexttrack", () => this._onAvrcpSignal(true));
      navigator.mediaSession.setActionHandler("previoustrack", () => this._onAvrcpSignal(false));
      // Keep play/pause no-op during active burst so iOS displays transport controls cleanly
      navigator.mediaSession.setActionHandler("play", () => {
        if (this.sessionOpen) this.audioEl?.play().catch(() => {});
      });
      navigator.mediaSession.setActionHandler("pause", () => {});
    } catch { }
  }

  _unbindHandlers() {
    if (!mediaSupported()) return;
    for (const action of ["nexttrack", "previoustrack", "play", "pause"]) {
      try { navigator.mediaSession.setActionHandler(action, null); } catch { }
    }
  }

  _onAvrcpSignal(ok) {
    if (this.updateSignal) return this.updateSignal(ok);
    this.lastSignalAt = performance.now();
    if (!this.pendingAck) { this._needsDrain = true; return; }
    const p = this.pendingAck;
    this.pendingAck = null;
    clearTimeout(p.timer);
    this._needsDrain = false;
    const rtt = Math.max(10, Math.round(performance.now() - p.sentAt));
    this.lastAckAt = Date.now();
    this.lastRttMs = rtt;
    this.clp3Confirmed = true;
    p.resolve({ status: ok ? "ack" : "nack", rttMs: rtt });
  }

  _publishMetadata(packet, durationSec = 4) {
    if (!mediaSupported()) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: packet.title,
      artist: packet.artist,
      album: packet.album
    });
    try { navigator.mediaSession.playbackState = "playing"; } catch { }
    try {
      navigator.mediaSession.setPositionState?.({
        duration: Math.max(1, durationSec),
        playbackRate: 1,
        position: 0
      });
    } catch { }
  }

  /** Neutral track: it cannot execute a car command. Drain delayed signals
   * before arming the next waiter. The native r051 peer recognises this
   * marker and only replays an ACK after observing it, not on every poll.
   * MediaSession signals carry no sequence, so this is bounded mitigation,
   * not cryptographic or exact packet correlation. */
  _publishFence(durationSec = 4,retrySeq=null) {
    const artist=retrySeq===null?"CLP-ACK-FENCE":`CLP-ACK-RETRY:${(retrySeq&0xffff).toString(16).padStart(4,"0").toUpperCase()}`;
    this._publishMetadata({title:"ClioPlay Link",artist,album:""},durationSec);
  }
  async _drainSignals(isAllowed=()=>true,retrySeq=null) {
    if (retrySeq===null && !this._needsDrain) {
      // Previous packet received its clean ACK/NACK on a fenced session.
      // Pause briefly so the passthrough release settles; escalate to a full
      // neutral fence if any stray signal arrives during this breath.
      const start=performance.now();
      while (!this.cancelled && isAllowed()===true) {
        if (this._needsDrain) break;
        const now=performance.now();
        if (now-start>=60 && now-this.lastSignalAt>=60) return "ready";
        await new Promise(r=>setTimeout(r,15));
      }
      if (this.cancelled || isAllowed()!==true) return this.cancelled?"cancelled":"denied";
    }
    const start=performance.now();
    this._publishFence(4,retrySeq);
    while (!this.cancelled && isAllowed()===true) {
      const now=performance.now();
      if(now-start>=650 && now-this.lastSignalAt>=650){this._needsDrain=false;return "ready";}
      if(now-start>=3000)return "ack-drain-timeout";
      await new Promise(r=>setTimeout(r,50));
    }
    return this.cancelled?"cancelled":"denied";
  }

  _clearMediaSession() {
    if (!mediaSupported()) return;
    this._unbindHandlers();
    try {
      navigator.mediaSession.metadata = null;
      navigator.mediaSession.playbackState = "none";
    } catch { }
  }

  async _openSession(firstPacket, totalSeconds = 12) {
    if (!mediaSupported() || !this.audioEl) {
      throw new Error("Browser does not support Bluetooth MediaSession");
    }
    if (this.cancelled) return;
    clearTimeout(this.keepAliveTimer);
    this._bindHandlers();
    if (!this.sessionOpen || this.audioEl.paused || this.audioEl.ended) {
      if (this.audioUrl) URL.revokeObjectURL(this.audioUrl);
      this.audioUrl = URL.createObjectURL(makeSilentWav(Math.max(8, totalSeconds)));
      this.audioEl.src = this.audioUrl;
      this.audioEl.loop = true;
      this.audioEl.volume = 1;
      // Do not send CLP3 before its ACK waiter exists. Legacy sends have
      // no waiter and still publish their original payload for the timed path.
      if(firstPacket.version===2 || firstPacket.title.startsWith("CLP2:"))this._publishMetadata(firstPacket,totalSeconds);
      else this._publishFence(totalSeconds);
      await this.audioEl.play();
      if (this.cancelled) { this.closeSession(); return; }
      if(firstPacket.version===2 || firstPacket.title.startsWith("CLP2:"))this._publishMetadata(firstPacket,totalSeconds);
      else this._publishFence(totalSeconds);
      this.sessionOpen = true;
    } else if(firstPacket.version===2 || firstPacket.title.startsWith("CLP2:")) {
      this._publishMetadata(firstPacket, totalSeconds);
    }
  }

  closeSession() {
    clearTimeout(this.keepAliveTimer);
    if (this.pendingAck) {
      const p = this.pendingAck;
      this.pendingAck = null;
      clearTimeout(p.timer);
      p.resolve({ status: "cancelled", rttMs: 0 });
    }
    this.sessionOpen = false;
    this._needsDrain = true;
    this.h2ProbeConfirmed = false;
    try {
      if (this.audioEl) {
        this.audioEl.loop = false;
        this.audioEl.pause();
        this.audioEl.currentTime = 0;
      }
    } catch { }
    this._clearMediaSession();
  }

  cancel() {
    if (!this.busy && !this.weatherForeground) return;
    this.cancelled = true;
    this.closeSession();
  }

  /**
   * Send a single CLP3 packet over an already-open session and wait for AVRCP ACK/NACK
   * (or timeout -> legacy fallback). Retries once on timeout if retryOnce is true.
   */
  async _sendOne(packet, { ackTimeoutMs = 2800, legacyFallbackMs = 0, retryOnce = false, makeRetryPacket = null, isAllowed = ()=>true } = {}) {
    if (this.cancelled) return { status: "cancelled", rttMs: 0 };
    if (this.pendingAck || this.sendingOne) return {status:"busy",rttMs:0};
    this.sendingOne=true;
    try {
    const waitOnce = async (pkt, timeoutMs, retrySeq=null) => {
      const ready=await this._drainSignals(isAllowed,retrySeq);
      if(ready!=="ready")return {status:ready,rttMs:0};
      if(this.cancelled||isAllowed()!==true)return {status:this.cancelled?"cancelled":"denied",rttMs:0};
      if(this.pendingAck)return {status:"busy",rttMs:0};
      return new Promise(resolve => {
      const sentAt = performance.now();
      const timer = setTimeout(() => {
        if (this.pendingAck && this.pendingAck.resolve === resolve) {
          this.pendingAck = null;
          this._needsDrain = true;
          resolve({ status: "timeout", rttMs: Math.round(performance.now() - sentAt) });
        }
      }, timeoutMs);
      this.pendingAck = { resolve, timer, sentAt };
      this._publishMetadata(pkt, Math.max(4, Math.ceil(timeoutMs / 1000)));
      });
    };

    let res = await waitOnce(packet, ackTimeoutMs);
    this._diagnostic("packet",res);
    if (res.status === "timeout" && retryOnce && !this.cancelled && isAllowed()===true) {
      // Fresh seq when provided forces iOS CoreMedia to emit AVRCP EVENT_TRACK_CHANGED.
      const retryPkt = typeof makeRetryPacket === "function" ? makeRetryPacket() : packet;
      res = await waitOnce(retryPkt, ackTimeoutMs, retryPkt.seq===packet.seq?packet.seq:null);
      this._diagnostic("retry",res);
    }
    if (res.status === "timeout" && legacyFallbackMs > 0 && !this.cancelled && isAllowed()===true) {
      const extra = Math.max(0,legacyFallbackMs - ackTimeoutMs);
      await new Promise(r => setTimeout(r, extra));
      if (this.cancelled || isAllowed() !== true) return { status: this.cancelled ? "cancelled" : "denied", rttMs: res.rttMs };
      return { status: "legacy", rttMs: legacyFallbackMs };
    }
    return res;
    } finally { this.sendingOne=false; }
  }

  async _maybeSyncClockInOpenSession() {
    if (this.cancelled || !this.clp3Confirmed) return;
    if (this.clockSyncedThisSession && performance.now() - this.clockSyncedAt < 600000) return;
    const utcSec = Math.floor(Date.now() / 1000);
    const tzMin = -new Date().getTimezoneOffset();
    const pkt = buildClp3Clock(utcSec, tzMin, this.nextSeq());
    const res = await this._sendOne(pkt, { ackTimeoutMs: 3200 });
    if (res.status === "ack") { this.clockSyncedThisSession = true; this.clockSyncedAt = performance.now(); }
  }

  async _runBurst(fn, { keepSessionOpen = false } = {}) {
    if (this.busy) return { ok: false, status: "busy" };
    this.busy = true;
    this.cancelled = false;
    try {
      const result=await fn();this._diagnostic("burst",result);return result;
    } catch(error){this._diagnostic("burst",{status:"error"});throw error;} finally {
      this.busy = false;
      if (!this.weatherForeground) this.h2ProbeConfirmed = false;
      if ((!keepSessionOpen && !this.weatherForeground) || this.cancelled) this.closeSession();
    }
  }

  /** One foreground weather gesture may perform several acknowledged bursts.
   * Retain the media session between them (including provider fetch); always
   * close on exit. The app excludes other car operations during this scope. */
  async withWeatherForeground(fn) {
    if(this.busy||this.weatherForeground||this.sessionOpen)return {ok:false,status:'busy'};
    this.weatherForeground=true;
    try{return await fn();}finally{this.weatherForeground=false;this.h2ProbeConfirmed=false;this.closeSession();}
  }

  async ping() {
    return this._runBurst(async () => {
      const pkt = buildClp3Ping(this.nextSeq());
      await this._openSession(pkt, 6);
      const res = await this._sendOne(pkt, { ackTimeoutMs: 3200 });
      if (res.status === "ack") {
        await this._maybeSyncClockInOpenSession();
        if(this.reconcileWeatherPreference)await this._sendWeatherInOpenSession(null);
        return { ok: true, status: "ack", rttMs: res.rttMs };
      }
      return { ok: false, status: res.status, rttMs: res.rttMs };
    });
  }

  /** Only a positive ACK for a specific value is evidence of that value.
   * NACK/timeout alone never proves the opposite or a supported receiver. */
  async _readWeatherPreferenceInOpenSession(){
    if(this.cancelled||this.getForceLegacy())return null;
    const yes=await this._sendOne(buildWeatherPreferenceQuery(true,this.nextSeq()),{ackTimeoutMs: 3200,retryOnce:true});
    if(yes.status==='ack')return true;
    if(yes.status!=='nack'||this.cancelled)return null;
    const no=await this._sendOne(buildWeatherPreferenceQuery(false,this.nextSeq()),{ackTimeoutMs: 3200,retryOnce:true});
    return no.status==='ack'?false:null;
  }
  async _writeWeatherPreferenceInOpenSession(expected,desired){
    if(this.cancelled||this.getForceLegacy())return false;
    const r=await this._sendOne(buildWeatherPreferenceSet(expected,desired,this.nextSeq()),{ackTimeoutMs:10500});
    return r.status==='ack';
  }
  _weatherPreferenceIO(){return {read:()=>this._readWeatherPreferenceInOpenSession(),write:(a,b)=>this._writeWeatherPreferenceInOpenSession(a,b)};}
  async syncWeatherPreference(reconcile){
    if(this.getForceLegacy())return false;
    return this._runBurst(async()=>{
      // Open the session with neutral metadata, then confirm CLP3 if not already confirmed.
      const ping=buildClp3Ping(this.nextSeq());
      const alreadyReady=this.sessionOpen&&this.clp3Confirmed;
      await this._openSession(ping,18);
      if(!alreadyReady){
        const result=await this._sendOne(ping,{ackTimeoutMs: 3200,retryOnce:true});
        if(result.status!=='ack')return false;
      }
      return reconcile(this._weatherPreferenceIO());
    });
  }
  async _sendWeatherInOpenSession(weather) {
    if (this.cancelled || !this.clp3Confirmed) return;
    // Navigation ACK remains authoritative even if weather sync fails.
    if(this.reconcileWeatherPreference){
      try{if(await this.reconcileWeatherPreference(this._weatherPreferenceIO())!==true)return;}catch{return;}
    }
    if(!weather||this.cancelled||this.isWeatherAllowed()!==true)return;
    try{
      if(typeof weather==='function')weather=await weather();
      if(weather&&!this.cancelled&&this.isWeatherAllowed()===true)await this._sendOne(buildClp3Weather(weather,this.nextSeq()),{ackTimeoutMs:3200,isAllowed:()=>this.isWeatherAllowed()===true});
    }catch{/* Optional weather must never turn a successful navigation send into a failure. */}
  }

  async confirmH2ForecastInventory(bytes,{isAllowed=()=>false}={}){
    if(this.getForceLegacy())return {ok:false,status:'unsupported'};
    const snapshot=bytes.slice();decodeH2(snapshot);
    return this._forecastControl(seq=>buildH2ForecastInventory(snapshot,seq),isAllowed,3200);
  }
  async confirmH2Recovery({isAllowed=()=>false}={}){
    if(this.getForceLegacy())return {ok:false,status:'unsupported'};
    return this._forecastControl(buildH2RecoveryProbe,isAllowed,3200);
  }
  async confirmHabitualWeather({isAllowed=()=>false}={}){
    if(this.getForceLegacy())return {ok:false,status:'unsupported'};
    return this._forecastControl(buildHabitualWeatherGrant,isAllowed,10500);
  }
  async clearH2ForecastCache({isAllowed=()=>false}={}){
    if(this.getForceLegacy())return {ok:false,status:'unsupported'};
    return this._forecastControl(buildH2ForecastClear,isAllowed,10500);
  }
  async _forecastControl(builder,allowed,timeout=3200){
    if(allowed()!==true)return {ok:false,status:'denied'};
    return this._runBurst(async()=>{
      if(allowed()!==true)return {ok:false,status:'denied'};
      const probe=buildH2ForecastProbe(this.nextSeq());await this._openSession(probe,15);
      if(allowed()!==true||this.cancelled)return {ok:false,status:'denied'};
      if(!this.h2ProbeConfirmed){
        const p=await this._sendOne(probe,{ackTimeoutMs:3200,isAllowed:allowed,retryOnce:true});
        if(p.status!=='ack')return {ok:false,status:p.status==='nack'||p.status==='timeout'?'unsupported':p.status};
        this.h2ProbeConfirmed=true;
      }
      if(allowed()!==true||this.cancelled)return {ok:false,status:'denied'};
      const pkt=builder(this.nextSeq());
      const reread=/^CLP3:V:[IL][23]:/.test(pkt.title);
      const r=await this._sendOne(pkt,{ackTimeoutMs:timeout,isAllowed:allowed,retryOnce:true,...(reread?{makeRetryPacket:()=>builder(this.nextSeq())}:{})});
      return {ok:r.status==='ack',status:r.status};
    });
  }
  async sendDurableH2ForecastSnapshot(bytes, { isAllowed = () => false, habitualAllowed = () => false, onProgress, replace = false, recoverDynamic = false, now = () => Math.floor(Date.now()/1000) } = {}) {
    if (this.getForceLegacy()) return { ok:false,status:"unsupported" };
    const snapshot=bytes.slice(), records=decodeH2(snapshot);
    if(recoverDynamic&&(replace||!records.length||records.some(r=>r[24]!==1)))return {ok:false,status:"invalid-replacement"};
    if(replace&&!records.length)return {ok:false,status:"invalid-replacement"};
    const hasHabit=records.some(a=>a[24]===2);
    if(hasHabit&&(replace||records.some(a=>a[24]!==2)||habitualAllowed()!==true))return {ok:false,status:"habitual-disabled"};
    const allowed=()=>isAllowed()===true&&(!hasHabit||habitualAllowed()===true);
    const chunkSize=60;
    if(!allowed())return {ok:false,status:"denied"};
    return this._runBurst(async()=>{
      if(!allowed())return {ok:false,status:"denied"};
      const probe=buildH2ForecastProbe(this.nextSeq());
      await this._openSession(probe,180);
      const start=performance.now();
      const send=async (p,ackTimeoutMs=3200,makeRetryPacket=null)=>{
        if(this.cancelled)return {status:"cancelled"};
        if(!allowed())return {status:"denied"};
        if(performance.now()-start>=180000)return {status:"timeout"};
        const r=await this._sendOne(p,{ackTimeoutMs,retryOnce:true,makeRetryPacket,isAllowed:()=>allowed()&&performance.now()-start<180000});
        return r.status==="denied"&&allowed()&&performance.now()-start>=180000?{status:"timeout"}:r;
      };
      let res;
      if(!this.h2ProbeConfirmed){
        res=await send(probe);
        if(res.status!=="ack")return {ok:false,status:res.status==="timeout"||res.status==="nack"?"unsupported":res.status,stage:"probe",transferStatus:res.status};
        this.h2ProbeConfirmed=true;
      }
      // Live clock handshake corroborates UTC and may correct GPS rollover.
      {
        const utc=now();if(!forecastUtc(utc))return {ok:false,status:'clock-invalid'};
        res=await send(buildForecastClock(utc,this.nextSeq()));
        if(res.status!=='ack')return {ok:false,status:'clock-unconfirmed',stage:'clock',transferStatus:res.status};
        if(hasHabit){res=await send(buildHabitualWeatherGrant(this.nextSeq()),10500,()=>buildHabitualWeatherGrant(this.nextSeq()));if(res.status!=='ack')return {ok:false,status:'habitual-disabled',stage:'permission',transferStatus:res.status};}
      }
      const batch=(this.nextSeq()&0xffff)||1;
      res=await send((recoverDynamic?buildH2ForecastRecover:replace?buildH2ForecastReplace:buildH2ForecastBegin)(batch,snapshot.length,this.nextSeq()));
      if(res.status!=="ack")return {ok:false,status:res.status,stage:"begin"};
      const chunks=Math.ceil(snapshot.length/chunkSize);
      for(let i=0;i<chunks;i++){
        res=await send(buildH2ForecastChunk(batch,i,snapshot.subarray(i*chunkSize,(i+1)*chunkSize),this.nextSeq()));
        if(res.status!=="ack")return {ok:false,status:res.status,stage:"chunk",done:i,total:chunks};
        onProgress?.(i+1,chunks);
      }
      res=await send(buildH2ForecastCommit(batch,this.nextSeq()),10500);
      if(hasHabit&&(res.status==='ack'||res.status==='timeout')){
        // A distinct positive readback checks the batch and CRC recorded by
        // the native receiver after durable commit. Dynamic priority can still
        // omit some habitual anchors; actual retained counts require QR sync.
        const verify=await send(buildH2HabitualReceipt(batch,snapshot,this.nextSeq()));
        return {ok:verify.status==='ack',status:verify.status==='ack'?'ack':'commit-unverified',stage:'habitual-readback',transferStatus:verify.status,done:chunks,total:chunks};
      }
      return {ok:res.status==="ack",status:res.status,stage:"commit",done:chunks,total:chunks};
    });
  }

  async sendDestination(lat, lon, name, action = "N", { onProgress, weather = null } = {}) {
    const forceLegacy = this.getForceLegacy();
    const legacyMs = this.getLegacySeconds() * 1000;
    return this._runBurst(async () => {
      const pkt = forceLegacy
        ? buildPacket(lat, lon, name, this.nextSeq(), action)
        : buildClp3Dest(lat, lon, name, this.nextSeq(), action);
      await this._openSession(pkt, Math.max(8, this.getLegacySeconds() + 6));

      if (forceLegacy) {
        await this._waitTimed(legacyMs, onProgress);
        return { ok: !this.cancelled, status: this.cancelled ? "cancelled" : "legacy", rttMs: legacyMs };
      }

      // Start progress animation while waiting for instant ACK (~300ms) or fallback window
      const start = performance.now();
      let raf = 0;
      const tick = () => {
        if (!this.busy || this.cancelled) return;
        const pct = Math.min(95, ((performance.now() - start) / legacyMs) * 100);
        onProgress?.(pct, Math.max(1, Math.ceil((legacyMs - (performance.now() - start)) / 1000)));
        raf = requestAnimationFrame(tick);
      };
      if (typeof requestAnimationFrame === "function") raf = requestAnimationFrame(tick);
      try {
        const res = await this._sendOne(pkt, { ackTimeoutMs: 3200, legacyFallbackMs: legacyMs });
        if (res.status === "ack") {
          onProgress?.(100, 0);
          await this._maybeSyncClockInOpenSession();
          await this._sendWeatherInOpenSession(weather);
          return { ok: true, status: "ack", rttMs: res.rttMs };
        }
        if (res.status === "nack") {
          return { ok: false, status: "nack", reason: "out_of_map", rttMs: res.rttMs };
        }
        if (res.status === "legacy") {
          if (this.cancelled) return { ok: false, status: "cancelled", rttMs: res.rttMs };
          // Also publish CLP2 packet briefly for ClioPlay v2.2.x receivers that ignore CLP3!
          const v2 = buildPacket(lat, lon, name, this.nextSeq(), action);
          this._publishMetadata(v2, this.getLegacySeconds());
          await this._waitTimed(legacyMs, onProgress);
          return { ok: !this.cancelled, status: this.cancelled ? "cancelled" : "legacy", rttMs: legacyMs };
        }
        return { ok: false, status: res.status, rttMs: res.rttMs };
      } finally {
        if (raf) cancelAnimationFrame(raf);
      }
    });
  }

  async sendTrip(stops, { onStep, weather = null } = {}) {
    const forceLegacy = this.getForceLegacy();
    const legacyMs = this.getLegacySeconds() * 1000;
    return this._runBurst(async () => {
      if (!stops.length) return { ok: false, status: "empty" };
      if (forceLegacy) {
        return this._sendLegacyTrip(stops, legacyMs, onStep);
      }
      this.batchSeq = (this.batchSeq % 255) + 1;
      const schedule = buildClp3TripPackets(stops, this.nextSeq, this.batchSeq);
      await this._openSession(schedule[0].packet, Math.max(14, schedule.length * 4 + 6));

      for (let i = 0; i < schedule.length; i++) {
        if (this.cancelled) return { ok: false, status: "cancelled" };
        const entry = schedule[i];
        onStep?.(i, schedule.length, entry.stopIndex, "sending");
        const res = await this._sendOne(entry.packet, { ackTimeoutMs: 3200, retryOnce: i > 0 });
        if (res.status === "ack") {
          onStep?.(i, schedule.length, entry.stopIndex, "done");
          continue;
        }
        if (res.status === "nack") {
          return { ok: false, status: "nack", failedIndex: entry.stopIndex, stop: entry.stop };
        }
        if (i === 0 && res.status === "timeout" && !this.clp3Confirmed) {
          // Head unit is likely ClioPlay v2.2.x -> seamlessly fall back to timed CLP2 trip!
          return this._sendLegacyTrip(stops, legacyMs, onStep, true);
        }
        return { ok: false, status: res.status, failedIndex: entry.stopIndex };
      }
      await this._maybeSyncClockInOpenSession();
      await this._sendWeatherInOpenSession(weather);
      return { ok: true, status: "ack", count: schedule.length };
    });
  }

  async _sendLegacyTrip(stops, legacyMs, onStep, sessionAlreadyOpen = false) {
    const schedule = buildTripPackets(stops, this.nextSeq);
    if (!sessionAlreadyOpen) {
      await this._openSession(schedule[0].packet, schedule.length * (legacyMs / 1000) + 2);
    }
    for (let i = 0; i < schedule.length; i++) {
      if (this.cancelled) return { ok: false, status: "cancelled" };
      const entry = schedule[i];
      onStep?.(i, schedule.length, entry.stopIndex, "sending");
      this._publishMetadata(entry.packet, legacyMs / 1000);
      await this._waitTimed(legacyMs);
      if (this.cancelled) return { ok: false, status: "cancelled" };
      onStep?.(i, schedule.length, entry.stopIndex, "done");
    }
    return { ok: true, status: "legacy", count: schedule.length };
  }

  async sendPrefs(prefs, { v5 = false, v6 = false } = {}) {
    return this._runBurst(async () => {
      const pkt = buildClp3Prefs(prefs, this.nextSeq(), { v5, v6 });
      await this._openSession(pkt, 6);
      const res = await this._sendOne(pkt, { ackTimeoutMs: 3200, retryOnce: true });
      if (res.status === "ack") {await this._maybeSyncClockInOpenSession();if(this.reconcileWeatherPreference)await this._sendWeatherInOpenSession(null);}
      return { ok: res.status === "ack", status: res.status, rttMs: res.rttMs };
    });
  }

  async syncChanges({ faveOps = [], clearAllFaves = false, prefs = null, prefsV5 = false, prefsV6 = false, weather = null, appearance = null, onProgress } = {}) {
    return this._runBurst(async () => {
      const packets = [];
      if (clearAllFaves) packets.push({ kind: "fave", packet: buildClp3Fave(4, 0, 0, "CLEAR", this.nextSeq()) });
      for (const item of faveOps) {
        packets.push({
          kind: "fave",
          item,
          packet: buildClp3Fave(item.op, item.place.lat, item.place.lon, item.place.name, this.nextSeq())
        });
      }
      if (prefs) packets.push({ kind: "prefs", packet: buildClp3Prefs(prefs, this.nextSeq(), { v5: prefsV5, v6: prefsV6 }) });
      if (weather && typeof weather!=="function" && !this.reconcileWeatherPreference && this.isWeatherAllowed()===true) packets.push({ kind: "weather", packet: buildClp3Weather(weather, this.nextSeq()) });
      if (appearance) packets.push({ kind: "appearance", packet: buildClp3Appearance(appearance, this.nextSeq()) });
      if (!packets.length && this.reconcileWeatherPreference)packets.push({kind:"ping",packet:buildClp3Ping(this.nextSeq())});
      if (!packets.length) return { ok: true, status: "noop", sent: 0 };

      await this._openSession(packets[0].packet, Math.max(10, packets.length * 2 + 4));
      let sent = 0;
      for (let i = 0; i < packets.length; i++) {
        if (this.cancelled) return { ok: false, status: "cancelled", sent };
        onProgress?.(i, packets.length);
        const res = await this._sendOne(packets[i].packet, { ackTimeoutMs: 3200, retryOnce: true, ...(packets[i].kind==="weather"?{isAllowed:()=>this.isWeatherAllowed()===true}:{}) });
        if (res.status !== "ack") {
          return { ok: false, status: res.status, sent, failedKind: packets[i].kind };
        }
        sent++;
      }
      onProgress?.(packets.length, packets.length);
      await this._maybeSyncClockInOpenSession();
      if(this.reconcileWeatherPreference)await this._sendWeatherInOpenSession(weather);
      return { ok: true, status: "ack", sent };
    });
  }

  async sendControl(kind) {
    return this._runBurst(async () => {
      let pkt;
      if (kind === "cancel") pkt = buildClp3Cancel(this.nextSeq());
      else if (kind === "skip") pkt = buildClp3SkipStop(this.nextSeq());
      else throw new Error(`Unknown control ${kind}`);
      await this._openSession(pkt, 6);
      const res = await this._sendOne(pkt, { ackTimeoutMs: 3200 });
      return { ok: res.status === "ack", status: res.status, rttMs: res.rttMs };
    });
  }

  /* Keep silent audio & MediaSession alive when iOS/Android camera startup interrupts playback. */
  async ensureSessionAlive() {
    if (!this.sessionOpen || !this.audioEl) return false;
    this._bindHandlers();
    if (this.audioEl.paused || this.audioEl.ended) {
      try {
        await this.audioEl.play();
      } catch {
        return false;
      }
    }
    try { navigator.mediaSession.playbackState = "playing"; } catch { }
    return true;
  }

  /* Optical QR Sync closed-loop control commands (keeps session alive across frames!). */
  async startQrSync() {
    if (this.busy) return { ok: false, status: "busy" };
    this.busy = true;
    this.cancelled = false;
    try {
      const pkt = buildClp3QrStart(this.nextSeq());
      await this._openSession(pkt, 60);
      const res = await this._sendOne(pkt, {
        ackTimeoutMs: 3200,
        retryOnce: true,
        makeRetryPacket: () => buildClp3QrStart(this.nextSeq())
      });
      return { ok: res.status === "ack", status: res.status, rttMs: res.rttMs };
    } finally {
      this.busy = false;
      // Leave audio session open so subsequent Q:A:<idx> and Q:D fire immediately!
    }
  }

  async ackQrFrame(nextIdx) {
    if (!this.sessionOpen || this.busy) return { ok: false, status: "closed" };
    this.busy = true;
    try {
      if (!await this.ensureSessionAlive() || !this.sessionOpen || this.cancelled)
        return { ok: false, status: "closed" };
      // Q:A requests an absolute frame. The camera confirms delivery, so a
      // delayed media key must neither advance the scanner nor hold it up.
      // Keep the usual AVRCP drain and ACK for Q:S, Q:D and state changes.
      this._publishMetadata(buildClp3QrAck(nextIdx, this.nextSeq()));
      return { ok: true, status: "sent" };
    } finally {
      this.busy = false;
    }
  }

  async finishQrSync() {
    if (!this.sessionOpen) return { ok: false, status: "closed" };
    // Wait briefly if an intermediate ackQrFrame is finishing so Q:D is never dropped.
    const waitUntil = performance.now() + 10000;
    while (this.busy && performance.now() < waitUntil) {
      await new Promise(r => setTimeout(r, 30));
    }
    if (!this.sessionOpen || this.busy) return { ok: false, status: this.busy?"busy":"closed" };
    this.busy = true;
    try {
      await this.ensureSessionAlive();
      const pkt = buildClp3QrDone(this.nextSeq());
      const res = await this._sendOne(pkt, {
        ackTimeoutMs: 3200,
        retryOnce: true,
        makeRetryPacket: () => buildClp3QrDone(this.nextSeq())
      });
      return { ok: res.status === "ack", status: res.status, rttMs: res.rttMs };
    } finally {
      this.busy = false;
      this.closeSession();
    }
  }

  async _waitTimed(ms, onProgress) {
    const start = performance.now();
    return new Promise(resolve => {
      const tick = () => {
        if (this.cancelled) { resolve(); return; }
        const elapsed = performance.now() - start;
        const pct = Math.min(100, (elapsed / ms) * 100);
        onProgress?.(pct, Math.max(1, Math.ceil((ms - elapsed) / 1000)));
        if (elapsed >= ms) { resolve(); return; }
        setTimeout(tick, 60);
      };
      tick();
    });
  }
}
