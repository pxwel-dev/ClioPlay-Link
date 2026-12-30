import { packAppearance } from "./appearance.js";
import { sanitiseAvrcpName, validCoords } from "./parser.js";

const ALBUM_ID = "CLIOPLAY-NAV";

export const CLIO_LANGUAGES = [
  "en", "fr", "es", "de", "it", "pt", "nl", "pl", "tr",
  "el", "uk", "ru", "ar", "zh-Hans", "ja", "ko", "hi", "he"
];

export const DASH_WIDGET_BITS = Object.freeze({
  gps: 1 << 0,
  weather: 1 << 1,
  phone: (1 << 2) | (1 << 3),
  quickGo: 1 << 4,
  trip: 1 << 5,
  nearby: 1 << 6,
  intel: 1 << 7
});
export const DASH_NON_PHONE_MASK = 0xf3;

export const DEFAULT_CAR_PREFS = Object.freeze({
  bright: 80,            // 10..100 (mirrors dayBright for v4 compatibility)
  dayBright: 80,         // 10..100
  nightBright: 80,       // 10..100
  dayContrast: 0,        // 0..100
  nightContrast: 0,      // 0..100
  theme: 2,              // 0=Day, 1=Night, 2=Auto
  units: 0,              // 0=Auto, 1=Metric, 2=Imperial
  cameras: 1,            // 0=Off, 1=Visual, 2=Phone audio, 3=Overspeed audio
  navChimes: 1,          // 0=Off, 1=Link only, 2=All cues
  autozoom: true,
  clockAuto: true,
  topSwap: false,
  bottomSwap: false,
  learnHistory: true,
  navAutonomy: 2,        // 0=Manual, 1=Assisted, 2=Intelligent
  destPred: true,
  diversions: true,
  navAutoDest: true,
  navAutoTraffic: true,
  navAutoUsual: true,
  debug: false,
  language: 0,           // 0..17 index into CLIO_LANGUAGES
  gpsHud: false,
  autoSolar: true,
  autoLights: true,
  avoidMotorways: false,
  avoidTolls: false,
  avoidFerries: false,
  tripSummary: true,
  laneGuidance: true,
  fastWake: false,
  sleepTimeout: 1440,    // 15..10080 minutes (default 1 day)
  dayStart: 420,         // minutes since midnight (07:00)
  nightStart: 1200,      // minutes since midnight (20:00)
  tzMin: 0,              // -720..840 (UTC offset in minutes, east positive)
  // ClioPlay v6.0 Dashboard, Road guidance & Controls
  mapRight: false,       // false=Left, true=Right
  wideMap: false,        // false=Balanced, true=Wide
  dashArrival: true,     // true=Arrival time, false=Time left
  dashMediaStatus: false,// false=Widget, true=Status
  glass: 0,              // 0=Standard, 1=Strong, 2=Off, 3=Subtle
  dashMotion: 0,         // 0=Smooth, 1=Quick, 2=Reduced
  dashWidgetsOff: 0,     // bitmask of disabled widgets (DASH_WIDGET_BITS)
  motorwaySigns: true,   // !signs_off
  freeDrivingSigns: true,// !passive_off
  briefSigns: false,     // false=Until junction, true=4 seconds
  advanceWarning: 0,     // 0=Automatic, 1=Short, 2=Early
  phoneCalls: false,     // Bluetooth calls
  reverseKnob: false     // Reverse console knob
});

export function crc16CcittBytes(bytes) {
  let crc = 0xffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i] << 8;
    for (let b = 0; b < 8; b++) {
      crc = (crc & 0x8000) ? (((crc << 1) ^ 0x1021) & 0xffff) : ((crc << 1) & 0xffff);
    }
  }
  return crc;
}

export function crc16CcittText(text) {
  let crc = 0xffff;
  for (let i = 0; i < text.length; i++) {
    crc ^= (text.charCodeAt(i) & 0xff) << 8;
    for (let b = 0; b < 8; b++) {
      crc = (crc & 0x8000) ? (((crc << 1) ^ 0x1021) & 0xffff) : ((crc << 1) & 0xffff);
    }
  }
  return crc;
}

function hex4(n) {
  return (n & 0xffff).toString(16).toUpperCase().padStart(4, "0");
}

function hex2(n) {
  return (n & 0xff).toString(16).toUpperCase().padStart(2, "0");
}

function coordInt(deg) {
  return Math.round(Number(deg) * 1e5);
}

function signClp3(body, seq, artist = "ClioPlay Link") {
  const s = (Number(seq) & 0xffff) || 1;
  const payload = `${body}:${hex4(s)}`;
  const crc = hex4(crc16CcittText(payload));
  return {
    title: `${payload}:${crc}`,
    artist: artist ? sanitiseAvrcpName(artist) : "ClioPlay Link",
    album: ALBUM_ID,
    seq: s,
    version: 3
  };
}

export function buildClp3Dest(lat, lon, name, seq, action = "N") {
  if (!validCoords(lat, lon)) throw new RangeError("Invalid coordinates");
  const act = action === "S" ? "S" : "N";
  return signClp3(`CLP3:${act}:${coordInt(lat)}:${coordInt(lon)}`, seq, name || "Phone destination");
}

export function buildClp3TripStop(idx, total, batchId, lat, lon, name, seq, via = false) {
  if (!validCoords(lat, lon)) throw new RangeError("Invalid coordinates");
  if (total < 1 || total > 24 || idx < 0 || idx >= total) throw new RangeError("Invalid trip stop index");
  const batchHex = via ? (0x100 | (batchId & 0xff)).toString(16).toUpperCase() : hex2(batchId);
  return signClp3(
    `CLP3:T:${idx}:${total}:${batchHex}:${coordInt(lat)}:${coordInt(lon)}`,
    seq,
    name || "Phone destination"
  );
}

export function buildClp3Fave(op, lat, lon, name, seq) {
  if (op < 0 || op > 4) throw new RangeError("Invalid fave op");
  const la = op === 4 ? 0 : coordInt(lat);
  const lo = op === 4 ? 0 : coordInt(lon);
  if (op !== 4 && !validCoords(lat, lon)) throw new RangeError("Invalid coordinates");
  return signClp3(`CLP3:F:${op}:${la}:${lo}`, seq, op === 4 ? "CLEAR" : (name || "Saved place"));
}

export function buildClp3Appearance(appearance, seq) {
  const bytes = packAppearance(appearance);
  if (bytes[0]===4) return signClp3("CLP3:A:"+forecastBase64Url(bytes),seq,"Appearance v4");
  const hex = Array.from(bytes, b => b.toString(16).toUpperCase().padStart(2, "0")).join("");
  return signClp3(`CLP3:A:${hex}`, seq, "Appearance v" + Number(hex.slice(0,2)));
}

export function buildClp3Prefs(prefs, seq, { v5 = false, v6 = false } = {}) {
  const bytes = packCarPrefs(prefs, { v5, v6 });
  let hex = "";
  for (let i = 0; i < bytes.length; i++) hex += hex2(bytes[i]);
  return signClp3(`CLP3:P:${hex}`, seq, v6 ? "Settings v6" : v5 ? "Settings v5" : "Settings v4");
}

export function buildClp3Cancel(seq) {
  return signClp3("CLP3:C:X", seq, "Cancel route");
}

export function buildClp3SkipStop(seq) {
  return signClp3("CLP3:C:K", seq, "Skip stop");
}

export function buildClp3Clock(utcSeconds, tzMin, seq) {
  const u = Math.max(0, Math.floor(Number(utcSeconds) || 0)) >>> 0;
  const tz = Math.max(-720, Math.min(840, Math.round(Number(tzMin) || 0)));
  return signClp3(`CLP3:C:T:${u.toString(16).toUpperCase()}:${tz}`, seq, "Clock sync");
}

export function buildClp3QrStart(seq) {
  return signClp3("CLP3:Q:S", seq, "QR sync");
}

export function buildClp3QrAck(nextIdx, seq) {
  const i = Math.max(0, Math.min(63, Math.floor(Number(nextIdx) || 0)));
  return signClp3(`CLP3:Q:A:${i}`, seq, "QR ack");
}

export function buildClp3QrDone(seq) {
  return signClp3("CLP3:Q:D", seq, "QR done");
}

export function buildClp3Ping(seq) {
  return signClp3("CLP3:H:3", seq, "Ping");
}

export function buildClp3Weather(w, seq) {
  const cond = Math.max(0, Math.min(7, Math.round(Number(w?.cond) || 0)));
  const temp = Math.max(-50, Math.min(60, Math.round(Number(w?.tempC) || 0)));
  const wind = Math.max(0, Math.min(250, Math.round(Number(w?.windKmh) || 0)));
  const vis = Math.max(0, Math.min(50, Math.round(Number(w?.visKm ?? 10))));
  const haz = Math.max(0, Math.min(255, Math.round(Number(w?.hazMask) || 0)));
  const ttl = Math.max(5, Math.min(240, Math.round(Number(w?.ttlMin) || 60)));
  return signClp3(`CLP3:W:${cond}:${temp}:${wind}:${vis}:${haz}:${ttl}`, seq, w?.summary || "Weather");
}

/* Exact 12-byte bit-for-bit match with ClioPlay clio040.c clio_prefs_pack()/unpack(). */
export function normaliseCarPrefs(raw = {}) {
  const clamp = (v, lo, hi, fb) => {
    const n = Math.round(Number(v));
    if (!Number.isFinite(n)) return fb;
    return Math.max(lo, Math.min(hi, n));
  };
  const brightFallback = clamp(raw.bright, 10, 100, DEFAULT_CAR_PREFS.bright);
  const dayBright = raw.dayBright !== undefined ? clamp(raw.dayBright, 10, 100, brightFallback) : brightFallback;
  const nightBright = raw.nightBright !== undefined ? clamp(raw.nightBright, 10, 100, dayBright) : dayBright;
  let dashWidgetsOff = Number.isFinite(Number(raw.dashWidgetsOff))
    ? (Math.trunc(Number(raw.dashWidgetsOff)) & 0xff)
    : DEFAULT_CAR_PREFS.dashWidgetsOff;
  if ((dashWidgetsOff & DASH_WIDGET_BITS.phone) !== DASH_WIDGET_BITS.phone) {
    dashWidgetsOff &= ~DASH_WIDGET_BITS.phone;
  }
  if ((dashWidgetsOff & DASH_NON_PHONE_MASK) === DASH_NON_PHONE_MASK) {
    dashWidgetsOff &= ~DASH_WIDGET_BITS.gps;
  }
  return {
    bright: dayBright,
    dayBright,
    nightBright,
    dayContrast: clamp(raw.dayContrast, 0, 100, DEFAULT_CAR_PREFS.dayContrast),
    nightContrast: clamp(raw.nightContrast, 0, 100, DEFAULT_CAR_PREFS.nightContrast),
    theme: clamp(raw.theme, 0, 2, DEFAULT_CAR_PREFS.theme),
    units: clamp(raw.units, 0, 2, DEFAULT_CAR_PREFS.units),
    cameras: clamp(raw.cameras, 0, 3, DEFAULT_CAR_PREFS.cameras),
    navChimes: clamp(raw.navChimes, 0, 2, DEFAULT_CAR_PREFS.navChimes),
    autozoom: raw.autozoom !== undefined ? Boolean(raw.autozoom) : DEFAULT_CAR_PREFS.autozoom,
    clockAuto: raw.clockAuto !== undefined ? Boolean(raw.clockAuto) : DEFAULT_CAR_PREFS.clockAuto,
    topSwap: raw.topSwap !== undefined ? Boolean(raw.topSwap) : DEFAULT_CAR_PREFS.topSwap,
    bottomSwap: raw.bottomSwap !== undefined ? Boolean(raw.bottomSwap) : DEFAULT_CAR_PREFS.bottomSwap,
    learnHistory: raw.learnHistory !== undefined ? Boolean(raw.learnHistory) : DEFAULT_CAR_PREFS.learnHistory,
    navAutonomy: clamp(raw.navAutonomy, 0, 2, DEFAULT_CAR_PREFS.navAutonomy),
    destPred: raw.destPred !== undefined ? Boolean(raw.destPred) : DEFAULT_CAR_PREFS.destPred,
    diversions: raw.diversions !== undefined ? Boolean(raw.diversions) : DEFAULT_CAR_PREFS.diversions,
    navAutoDest: raw.navAutoDest !== undefined ? Boolean(raw.navAutoDest) : DEFAULT_CAR_PREFS.navAutoDest,
    navAutoTraffic: raw.navAutoTraffic !== undefined ? Boolean(raw.navAutoTraffic) : DEFAULT_CAR_PREFS.navAutoTraffic,
    navAutoUsual: raw.navAutoUsual !== undefined ? Boolean(raw.navAutoUsual) : DEFAULT_CAR_PREFS.navAutoUsual,
    debug: raw.debug !== undefined ? Boolean(raw.debug) : DEFAULT_CAR_PREFS.debug,
    language: clamp(raw.language, 0, CLIO_LANGUAGES.length - 1, DEFAULT_CAR_PREFS.language),
    gpsHud: raw.gpsHud !== undefined ? Boolean(raw.gpsHud) : DEFAULT_CAR_PREFS.gpsHud,
    autoSolar: raw.autoSolar !== undefined ? Boolean(raw.autoSolar) : DEFAULT_CAR_PREFS.autoSolar,
    autoLights: raw.autoLights !== undefined ? Boolean(raw.autoLights) : DEFAULT_CAR_PREFS.autoLights,
    avoidMotorways: raw.avoidMotorways !== undefined ? Boolean(raw.avoidMotorways) : DEFAULT_CAR_PREFS.avoidMotorways,
    avoidTolls: raw.avoidTolls !== undefined ? Boolean(raw.avoidTolls) : DEFAULT_CAR_PREFS.avoidTolls,
    avoidFerries: raw.avoidFerries !== undefined ? Boolean(raw.avoidFerries) : DEFAULT_CAR_PREFS.avoidFerries,
    tripSummary: raw.tripSummary !== undefined ? Boolean(raw.tripSummary) : DEFAULT_CAR_PREFS.tripSummary,
    laneGuidance: raw.laneGuidance !== undefined ? Boolean(raw.laneGuidance) : DEFAULT_CAR_PREFS.laneGuidance,
    fastWake: raw.fastWake !== undefined ? Boolean(raw.fastWake) : DEFAULT_CAR_PREFS.fastWake,
    sleepTimeout: clamp(raw.sleepTimeout, 15, 10080, DEFAULT_CAR_PREFS.sleepTimeout),
    dayStart: clamp(raw.dayStart, 0, 1439, DEFAULT_CAR_PREFS.dayStart),
    nightStart: clamp(raw.nightStart, 0, 1439, DEFAULT_CAR_PREFS.nightStart),
    tzMin: clamp(raw.tzMin, -720, 840, DEFAULT_CAR_PREFS.tzMin),
    mapRight: raw.mapRight !== undefined ? Boolean(raw.mapRight) : DEFAULT_CAR_PREFS.mapRight,
    wideMap: raw.wideMap !== undefined ? Boolean(raw.wideMap) : DEFAULT_CAR_PREFS.wideMap,
    dashArrival: raw.dashArrival !== undefined ? Boolean(raw.dashArrival) : DEFAULT_CAR_PREFS.dashArrival,
    dashMediaStatus: raw.dashMediaStatus !== undefined ? Boolean(raw.dashMediaStatus) : DEFAULT_CAR_PREFS.dashMediaStatus,
    glass: clamp(raw.glass, 0, 3, DEFAULT_CAR_PREFS.glass),
    dashMotion: clamp(raw.dashMotion, 0, 2, DEFAULT_CAR_PREFS.dashMotion),
    dashWidgetsOff,
    motorwaySigns: raw.motorwaySigns !== undefined ? Boolean(raw.motorwaySigns) : DEFAULT_CAR_PREFS.motorwaySigns,
    freeDrivingSigns: raw.freeDrivingSigns !== undefined ? Boolean(raw.freeDrivingSigns) : DEFAULT_CAR_PREFS.freeDrivingSigns,
    briefSigns: raw.briefSigns !== undefined ? Boolean(raw.briefSigns) : DEFAULT_CAR_PREFS.briefSigns,
    advanceWarning: clamp(raw.advanceWarning, 0, 2, DEFAULT_CAR_PREFS.advanceWarning),
    phoneCalls: raw.phoneCalls !== undefined ? Boolean(raw.phoneCalls) : DEFAULT_CAR_PREFS.phoneCalls,
    reverseKnob: raw.reverseKnob !== undefined ? Boolean(raw.reverseKnob) : DEFAULT_CAR_PREFS.reverseKnob
  };
}

export function packCarPrefs(raw, { v5 = false, v6 = false } = {}) {
  const p = normaliseCarPrefs(raw);
  const useV5 = v5 || v6;
  const out = new Uint8Array(v6 ? 24 : useV5 ? 19 : 12);
  out[0] = 1;
  out[1] = p.dayBright & 0xff;
  out[2] = (p.theme & 3) | ((p.units & 3) << 2) | ((p.cameras & 3) << 4) | ((p.navChimes & 3) << 6);
  out[3] =
    (p.autozoom ? 1 : 0) |
    (p.clockAuto ? 2 : 0) |
    (p.topSwap ? 4 : 0) |
    (p.bottomSwap ? 8 : 0) |
    (p.learnHistory ? 16 : 0) |
    (p.destPred ? 32 : 0) |
    (p.diversions ? 64 : 0) |
    (p.debug ? 128 : 0);
  out[4] = p.language & 0xff;
  out[5] =
    (p.gpsHud ? 1 : 0) |
    (p.autoSolar ? 2 : 0) |
    (p.autoLights ? 4 : 0) |
    (p.avoidMotorways ? 8 : 0) |
    (p.avoidTolls ? 16 : 0) |
    (p.avoidFerries ? 32 : 0) |
    (p.tripSummary ? 64 : 0) |
    (p.laneGuidance ? 128 : 0);
  out[6] = p.dayStart & 0xff;
  out[7] = (p.dayStart >> 8) & 0xff;
  out[8] = p.nightStart & 0xff;
  out[9] = (p.nightStart >> 8) & 0xff;
  const tz = p.tzMin & 0xffff;
  out[10] = tz & 0xff;
  out[11] = (tz >> 8) & 0xff;
  if (useV5) {
    out[12] =
      (p.navAutonomy & 3) |
      (p.navAutoDest ? 4 : 0) |
      (p.navAutoTraffic ? 8 : 0) |
      (p.navAutoUsual ? 16 : 0) |
      (p.fastWake ? 32 : 0);
    out[13] = p.dayBright & 0xff;
    out[14] = p.nightBright & 0xff;
    out[15] = p.dayContrast & 0xff;
    out[16] = p.nightContrast & 0xff;
    out[17] = p.sleepTimeout & 0xff;
    out[18] = (p.sleepTimeout >> 8) & 0xff;
  }
  if (v6) {
    out[19] =
      (p.mapRight ? 1 : 0) |
      (p.wideMap ? 2 : 0) |
      (p.dashArrival ? 4 : 0) |
      (p.dashMediaStatus ? 8 : 0) |
      ((p.glass & 3) << 4) |
      ((p.dashMotion & 3) << 6);
    out[20] = p.dashWidgetsOff & 0xff;
    out[21] =
      (!p.motorwaySigns ? 1 : 0) |
      (!p.freeDrivingSigns ? 2 : 0) |
      (p.briefSigns ? 4 : 0) |
      ((p.advanceWarning & 3) << 3) |
      (p.phoneCalls ? 32 : 0) |
      (p.reverseKnob ? 64 : 0);
    out[22] = 0;
    out[23] = 0;
  }
  return out;
}

export function unpackCarPrefs(bytes, isV4 = false) {
  if (!bytes || bytes.length < 12 || bytes[0] !== 1) return null;
  const bright = bytes[1];
  const theme = bytes[2] & 3;
  const units = (bytes[2] >> 2) & 3;
  const cameras = (bytes[2] >> 4) & 3;
  const navChimes = (bytes[2] >> 6) & 3;
  const language = bytes[4];
  const f5 = bytes[5];
  const hasV4 = isV4 || (f5 & 0xfe) !== 0;
  const dayStart = bytes[6] | (bytes[7] << 8);
  const nightStart = bytes[8] | (bytes[9] << 8);
  let tzMin = bytes[10] | (bytes[11] << 8);
  if (tzMin >= 0x8000) tzMin -= 0x10000;
  if (bright < 10 || bright > 100 || theme > 2 || units > 2 || cameras > 3 || navChimes > 2 ||
      language >= CLIO_LANGUAGES.length || dayStart >= 1440 || nightStart >= 1440 ||
      tzMin < -720 || tzMin > 840) {
    return null;
  }
  const f = bytes[3];
  const hasV5 = bytes.length >= 13;
  const hasV5Full = bytes.length >= 19;
  const hasV6 = bytes.length >= 24;
  const f12 = hasV5 ? bytes[12] : 0;
  if (hasV5 && (f12 & 3) > 2) return null;
  let dayBright = bright, nightBright = bright, dayContrast = DEFAULT_CAR_PREFS.dayContrast,
    nightContrast = DEFAULT_CAR_PREFS.nightContrast, sleepTimeout = DEFAULT_CAR_PREFS.sleepTimeout;
  if (hasV5Full) {
    dayBright = bytes[13];
    nightBright = bytes[14];
    dayContrast = bytes[15];
    nightContrast = bytes[16];
    sleepTimeout = bytes[17] | (bytes[18] << 8);
    if (dayBright < 10 || dayBright > 100 || nightBright < 10 || nightBright > 100 ||
        dayContrast > 100 || nightContrast > 100 || sleepTimeout < 15 || sleepTimeout > 10080) {
      return null;
    }
  }
  let v6 = {
    mapRight: DEFAULT_CAR_PREFS.mapRight,
    wideMap: DEFAULT_CAR_PREFS.wideMap,
    dashArrival: DEFAULT_CAR_PREFS.dashArrival,
    dashMediaStatus: DEFAULT_CAR_PREFS.dashMediaStatus,
    glass: DEFAULT_CAR_PREFS.glass,
    dashMotion: DEFAULT_CAR_PREFS.dashMotion,
    dashWidgetsOff: DEFAULT_CAR_PREFS.dashWidgetsOff,
    motorwaySigns: DEFAULT_CAR_PREFS.motorwaySigns,
    freeDrivingSigns: DEFAULT_CAR_PREFS.freeDrivingSigns,
    briefSigns: DEFAULT_CAR_PREFS.briefSigns,
    advanceWarning: DEFAULT_CAR_PREFS.advanceWarning,
    phoneCalls: DEFAULT_CAR_PREFS.phoneCalls,
    reverseKnob: DEFAULT_CAR_PREFS.reverseKnob
  };
  if (hasV6) {
    const b19 = bytes[19], b20 = bytes[20], b21 = bytes[21];
    if (((b19 >> 6) & 3) > 2 || ((b21 >> 3) & 3) > 2 || (b21 & 128) || bytes[22] || bytes[23]) return null;
    if ((b20 & DASH_NON_PHONE_MASK) === DASH_NON_PHONE_MASK) return null;
    let woff = b20 & 0xff;
    if ((woff & DASH_WIDGET_BITS.phone) !== DASH_WIDGET_BITS.phone) woff &= ~DASH_WIDGET_BITS.phone;
    v6 = {
      mapRight: Boolean(b19 & 1),
      wideMap: Boolean(b19 & 2),
      dashArrival: Boolean(b19 & 4),
      dashMediaStatus: Boolean(b19 & 8),
      glass: (b19 >> 4) & 3,
      dashMotion: (b19 >> 6) & 3,
      dashWidgetsOff: woff,
      motorwaySigns: !(b21 & 1),
      freeDrivingSigns: !(b21 & 2),
      briefSigns: Boolean(b21 & 4),
      advanceWarning: (b21 >> 3) & 3,
      phoneCalls: Boolean(b21 & 32),
      reverseKnob: Boolean(b21 & 64)
    };
  }
  return {
    bright: dayBright,
    dayBright,
    nightBright,
    dayContrast,
    nightContrast,
    theme,
    units,
    cameras,
    navChimes,
    autozoom: Boolean(f & 1),
    clockAuto: Boolean(f & 2),
    topSwap: Boolean(f & 4),
    bottomSwap: Boolean(f & 8),
    learnHistory: Boolean(f & 16),
    navAutonomy: hasV5 ? (f12 & 3) : DEFAULT_CAR_PREFS.navAutonomy,
    destPred: Boolean(f & 32),
    diversions: Boolean(f & 64),
    navAutoDest: hasV5 ? Boolean(f12 & 4) : DEFAULT_CAR_PREFS.navAutoDest,
    navAutoTraffic: hasV5 ? Boolean(f12 & 8) : DEFAULT_CAR_PREFS.navAutoTraffic,
    navAutoUsual: hasV5 ? Boolean(f12 & 16) : DEFAULT_CAR_PREFS.navAutoUsual,
    debug: Boolean(f & 128),
    language,
    gpsHud: Boolean(f5 & 1),
    autoSolar: hasV4 ? Boolean(f5 & 2) : DEFAULT_CAR_PREFS.autoSolar,
    autoLights: hasV4 ? Boolean(f5 & 4) : DEFAULT_CAR_PREFS.autoLights,
    avoidMotorways: hasV4 ? Boolean(f5 & 8) : DEFAULT_CAR_PREFS.avoidMotorways,
    avoidTolls: hasV4 ? Boolean(f5 & 16) : DEFAULT_CAR_PREFS.avoidTolls,
    avoidFerries: hasV4 ? Boolean(f5 & 32) : DEFAULT_CAR_PREFS.avoidFerries,
    tripSummary: hasV4 ? Boolean(f5 & 64) : DEFAULT_CAR_PREFS.tripSummary,
    laneGuidance: hasV4 ? Boolean(f5 & 128) : DEFAULT_CAR_PREFS.laneGuidance,
    fastWake: hasV5Full ? Boolean(f12 & 32) : DEFAULT_CAR_PREFS.fastWake,
    sleepTimeout,
    dayStart,
    nightStart,
    tzMin,
    ...v6
  };
}

export function diffCarPrefs(current, snapshot) {
  if (!snapshot) return [];
  const a = normaliseCarPrefs(current);
  const b = normaliseCarPrefs(snapshot);
  const changed = [];
  for (const key of Object.keys(DEFAULT_CAR_PREFS)) {
    if (key === "bright") continue;
    if (a[key] !== b[key]) changed.push(key);
  }
  return changed;
}

/* Geodesic math & offline 2-opt multi-stop optimiser. */
const RAD = Math.PI / 180;

export function haversineMeters(lat1, lon1, lat2, lon2) {
  const dLat = (lat2 - lat1) * RAD;
  const dLon = (lon2 - lon1) * RAD;
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLon / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

export function bearingDeg(lat1, lon1, lat2, lon2) {
  const y = Math.sin((lon2 - lon1) * RAD) * Math.cos(lat2 * RAD);
  const x = Math.cos(lat1 * RAD) * Math.sin(lat2 * RAD) -
    Math.sin(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.cos((lon2 - lon1) * RAD);
  return ((Math.atan2(y, x) / RAD) + 360) % 360;
}

export function formatDistance(metres, imperial = false) {
  const m = Math.max(0, Number(metres) || 0);
  if (imperial) {
    const miles = m / 1609.344;
    if (miles < 0.25) return `${Math.max(10, Math.round((m * 1.09361) / 10) * 10)} yd`;
    if (miles < 10) return `${miles.toFixed(1)} mi`;
    return `${Math.round(miles)} mi`;
  }
  if (m < 950) return `${Math.max(10, Math.round(m / 10) * 10)} m`;
  const km = m / 1000;
  return km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`;
}

export function formatDuration(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  if (s < 60) return "<1 min";
  const mins = Math.round(s / 60);
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const rm = mins % 60;
  return rm ? `${h} h ${rm} min` : `${h} h`;
}

/**
 * Offline 2-opt stop optimiser. Keeps `origin` (if provided) as the starting point
 * and keeps the final stop fixed when `keepFinalFixed` is true (default), reordering
 * intermediate stops to minimise total straight-line distance.
 */
export function optimizeStops2Opt(stops, { origin = null, keepFinalFixed = true } = {}) {
  if (!Array.isArray(stops) || stops.length < 3) return stops ? stops.slice() : [];
  const fixedEnd = keepFinalFixed ? stops[stops.length - 1] : null;
  const middle = keepFinalFixed ? stops.slice(0, -1) : stops.slice();
  if (middle.length < 2) return stops.slice();

  const startPt = origin && validCoords(origin.lat, origin.lon) ? origin : middle[0];
  let order = middle.slice();

  // Nearest-neighbour seed from startPt
  if (origin && validCoords(origin.lat, origin.lon)) {
    const rem = middle.slice();
    order = [];
    let cur = startPt;
    while (rem.length) {
      let best = 0, bestD = Infinity;
      for (let i = 0; i < rem.length; i++) {
        const d = haversineMeters(cur.lat, cur.lon, rem[i].lat, rem[i].lon);
        if (d < bestD) { bestD = d; best = i; }
      }
      cur = rem.splice(best, 1)[0];
      order.push(cur);
    }
  }

  const tourCost = arr => {
    let total = 0;
    if (origin && validCoords(origin.lat, origin.lon)) {
      total += haversineMeters(origin.lat, origin.lon, arr[0].lat, arr[0].lon);
    }
    for (let i = 0; i + 1 < arr.length; i++) {
      total += haversineMeters(arr[i].lat, arr[i].lon, arr[i + 1].lat, arr[i + 1].lon);
    }
    if (fixedEnd) {
      total += haversineMeters(arr[arr.length - 1].lat, arr[arr.length - 1].lon, fixedEnd.lat, fixedEnd.lon);
    }
    return total;
  };

  let bestCost = tourCost(order);
  const startIdx = origin ? 0 : 1;
  let improved = true;
  let guard = 0;
  while (improved && guard++ < 64) {
    improved = false;
    for (let i = startIdx; i < order.length - 1; i++) {
      for (let j = i + 1; j < order.length; j++) {
        const cand = [
          ...order.slice(0, i),
          ...order.slice(i, j + 1).reverse(),
          ...order.slice(j + 1)
        ];
        const c = tourCost(cand);
        if (c + 1 < bestCost) {
          order = cand;
          bestCost = c;
          improved = true;
        }
      }
    }
  }
  return fixedEnd ? [...order, fixedEnd] : order;
}

// WFC2 capability is distinct from WFC1; unpadded canonical Base64URL.
const FORECAST_B64='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
function forecastBase64Url(bytes){let out='',acc=0,bits=0;for(const b of bytes){acc=(acc<<8)|b;bits+=8;while(bits>=6){bits-=6;out+=FORECAST_B64[(acc>>>bits)&63];}acc&=(1<<bits)-1;}if(bits)out+=FORECAST_B64[(acc<<(6-bits))&63];return out;}
// Live WFC2 controls. Phone UTC is corroborated by raw GPS at the receiver.
export function buildForecastClock(utc,seq){if(!Number.isInteger(utc)||utc<1577836800||utc>4102444799)throw new RangeError('Forecast UTC');return signClp3(`CLP3:V:T2:${utc.toString(16).padStart(8,'0')}`,seq,'Forecast clock');}
export function buildWeatherPreferenceQuery(enabled,seq){if(typeof enabled!=='boolean')throw TypeError('Weather preference');return signClp3(`CLP3:V:Q2:${+enabled}`,seq,'Read weather setting');}
export function buildWeatherPreferenceSet(expected,enabled,seq){if(typeof expected!=='boolean'||typeof enabled!=='boolean')throw TypeError('Weather preference');return signClp3(`CLP3:V:S2:${2*+expected + +enabled}`,seq,'Set weather preference');}

// H2/WFC3 uses the same bounded framing and common T2 clock control, but
// version-specific capability, stage, inventory and clear operations.
export function buildHabitualWeatherGrant(seq){return signClp3('CLP3:V:L2',seq,'Allow habitual forecast transfer');}
export function buildH2ForecastProbe(seq){return signClp3('CLP3:V:P:3',seq,'H2 forecast capability');}
function h2Begin(batch,length,seq,replace){if(!Number.isInteger(batch)||batch<1||batch>65535||!Number.isInteger(length)||length<16||length>1488||(length-16)%92)throw new RangeError('H2 begin');return signClp3(`CLP3:V:${replace===2?'U':replace?'R':'B'}3:${hex4(batch)}:${length}`,seq,'H2 forecast begin');}
export function buildH2ForecastBegin(batch,length,seq){return h2Begin(batch,length,seq,false);}
export function buildH2ForecastReplace(batch,length,seq){return h2Begin(batch,length,seq,true);}
export function buildH2ForecastRecover(batch,length,seq){return h2Begin(batch,length,seq,2);}
export function buildH2RecoveryProbe(seq){return signClp3('CLP3:V:K3',seq,'Dynamic forecast recovery capability');}
export function buildH2HabitualReceipt(batch,bytes,seq){if(!Number.isInteger(batch)||batch<1||batch>65535||!(bytes instanceof Uint8Array)||bytes.length<108||bytes[3]!==51||bytes[4]!==3)throw new RangeError('Habitual receipt');const crc=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(12,true);return signClp3(`CLP3:V:J3:${hex4(batch)}:${crc.toString(16).padStart(8,'0')}`,seq,'Verify habitual commit');}
export function buildH2ForecastChunk(batch,index,bytes,seq){if(!Number.isInteger(batch)||batch<1||batch>65535||!Number.isInteger(index)||index<0||index>=25||!(bytes instanceof Uint8Array)||bytes.length<1||bytes.length>60)throw new RangeError('H2 chunk');return signClp3(`CLP3:V:D3:${hex4(batch)}:${index}:${forecastBase64Url(bytes)}`,seq,'H2 forecast data');}
export function buildH2ForecastCommit(batch,seq){if(!Number.isInteger(batch)||batch<1||batch>65535)throw new RangeError('H2 commit');return signClp3(`CLP3:V:E3:${hex4(batch)}`,seq,'H2 forecast commit');}
export function buildH2ForecastInventory(bytes,seq){if(!(bytes instanceof Uint8Array)||bytes.length<16||bytes.length>1488||(bytes.length-16)%92||bytes[3]!==51||bytes[4]!==3)throw new RangeError('H2 inventory');const crc=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(12,true);return signClp3(`CLP3:V:I3:${crc.toString(16).padStart(8,'0')}:${bytes.length}`,seq,'H2 forecast inventory');}
export function buildH2ForecastClear(seq){return signClp3('CLP3:V:X3',seq,'Clear H2 forecast cache');}
