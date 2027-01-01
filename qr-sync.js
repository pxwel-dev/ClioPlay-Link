import { decodeDynamics, attachDynamics } from "./driving-dynamics.js";
import { decodeIntelligence, intelligenceSnapshot } from "./intelligence.js";
import { decodePaceDetails } from "./pace.js";
import { unpackAppearance } from "./appearance.js";
import {
  crc16CcittBytes, unpackCarPrefs, diffCarPrefs, normaliseCarPrefs,
  DASH_WIDGET_BITS, DASH_NON_PHONE_MASK
} from "./protocol.js";
import { samePlace } from "./places-store.js";
import { validDateOffset } from "./drive-insights.js";

const TEXT_DECODER = new TextDecoder("utf-8", { fatal: false });
const EPOCH_2000_MS = Date.UTC(2000, 0, 1, 0, 0, 0);

function b64UrlDecode(str) {
  if (typeof str !== "string" || !str.length) return new Uint8Array(0);
  const clean = str.replace(/-/g, "+").replace(/_/g, "/");
  const pad = clean.length % 4 ? "=".repeat(4 - (clean.length % 4)) : "";
  const bin = atob(clean + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function b64UrlEncode(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Parse Connect QR URL emitted by ClioPlay P_PAIR & P_PHONE_ACTIONS:
 *   https://pxwel-dev.github.io/ClioPlay-Send/#q=C1.<maj>.<min>.<pat>.<iso>.<units><imp>.<la0>.<la1>.<lo0>.<lo1>
 * Also accepts raw hash `#q=C1...` or payload `C1...`.
 */
export function parseConnectQrUrl(input) {
  if (typeof input !== "string") return null;
  let token = input.trim();
  const hashIdx = token.indexOf("#q=");
  if (hashIdx >= 0) token = token.slice(hashIdx + 3);
  else if (token.startsWith("q=")) token = token.slice(2);
  const ampIdx = token.indexOf("&");
  if (ampIdx >= 0) token = token.slice(0, ampIdx);
  const parts = token.split(".");
  if (parts.length !== 10 || parts[0] !== "C1") return null;
  const maj = Number(parts[1]), min = Number(parts[2]), pat = Number(parts[3]);
  if (![maj, min, pat].every(n => Number.isInteger(n) && n >= 0 && n <= 255)) return null;
  const iso = /^[A-Z]{2}$/.test(parts[4]) ? parts[4] : "";
  const up = parts[5];
  if (!/^[0-2][01]$/.test(up)) return null;
  const units = Number(up[0]);
  const imperial = up[1] === "1";
  const la0 = Number(parts[6]), la1 = Number(parts[7]), lo0 = Number(parts[8]), lo1 = Number(parts[9]);
  if (![la0, la1, lo0, lo1].every(n => Number.isInteger(n) && n >= -18000 && n <= 18000)) return null;
  const hasBbox = !(la0 === 0 && la1 === 0 && lo0 === 0 && lo1 === 0) && la0 < la1 && lo0 < lo1;
  return {
    kind: "connect",
    version: `${maj}.${min}.${pat}`,
    regionIso: iso,
    units,
    imperial,
    mapBbox: hasBbox ? { minLat: la0 / 100, maxLat: la1 / 100, minLon: lo0 / 100, maxLon: lo1 / 100 } : null
  };
}

/**
 * Parse a single stacked sync QR frame: `CS1:<sid2hex>:<idx>/<tot>:<base64url>`
 */
export function parseSyncFrame(text) {
  if (typeof text !== "string") return null;
  const m = /^CS1:([0-9A-Fa-f]{2}):(\d{1,2})\/(\d{1,2}):([A-Za-z0-9_-]+)$/.exec(text.trim());
  if (!m) return null;
  const sid = m[1].toUpperCase();
  const index = Number(m[2]);
  const total = Number(m[3]);
  if (!Number.isInteger(index) || !Number.isInteger(total) || total < 1 || total > 32 || index < 0 || index >= total) {
    return null;
  }
  let bytes;
  try { bytes = b64UrlDecode(m[4]); } catch { return null; }
  if (!bytes.length) return null;
  return { kind: "sync-frame", sid, index, total, bytes };
}

export class QrSyncAssembler {
  constructor() {
    this.reset();
  }
  reset() {
    this.sid = "";
    this.total = 0;
    this.frames = new Map();
  }
  addFrame(frame) {
    if (!frame || frame.kind !== "sync-frame") return { accepted: false, isNew: false };
    if (this.sid !== frame.sid || this.total !== frame.total) {
      this.sid = frame.sid;
      this.total = frame.total;
      this.frames = new Map();
    }
    const isNew = !this.frames.has(frame.index);
    if (isNew) this.frames.set(frame.index, frame.bytes);
    return {
      accepted: true,
      isNew,
      received: this.frames.size,
      total: this.total,
      complete: this.frames.size === this.total,
      nextMissing: this.nextMissingIndex()
    };
  }
  nextMissingIndex() {
    if (!this.total) return 0;
    for (let i = 0; i < this.total; i++) {
      if (!this.frames.has(i)) return i;
    }
    return -1;
  }
  assemble() {
    if (!this.total || this.frames.size !== this.total) return null;
    let totalLen = 0;
    for (let i = 0; i < this.total; i++) totalLen += this.frames.get(i).length;
    const merged = new Uint8Array(totalLen);
    let off = 0;
    for (let i = 0; i < this.total; i++) {
      const chunk = this.frames.get(i);
      merged.set(chunk, off);
      off += chunk.length;
    }
    return decodeSyncBundle(merged);
  }
}

export function decodeSyncBundle(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 31) return null;
  if (bytes[0] !== 0x43 || bytes[1] !== 0x53 || bytes[2] !== 1) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const payloadEnd = bytes.length - 2;
  const gotCrc = view.getUint16(payloadEnd, true);
  const expCrc = crc16CcittBytes(bytes.subarray(0, payloadEnd));
  if (gotCrc !== expCrc) return null;

  const flags = bytes[3];
  const version = `${bytes[4]}.${bytes[5]}.${bytes[6]}`;
  const isoRaw = String.fromCharCode(bytes[7], bytes[8]);
  const regionIso = /^[A-Z]{2}$/.test(isoRaw) ? isoRaw : "";
  const la0 = view.getInt16(9, true), la1 = view.getInt16(11, true);
  const lo0 = view.getInt16(13, true), lo1 = view.getInt16(15, true);
  const hasBbox = Boolean(flags & 1) && !(la0 === 0 && la1 === 0 && lo0 === 0 && lo1 === 0) && la0 < la1 && lo0 < lo1;
  const prefs = unpackCarPrefs(bytes.subarray(17, 29), bytes[4] >= 4);
  if (!prefs) return null;

  let seenWeatherPreference = false, seenNavPrefs = false, seenV6Prefs = false, seenHabitual = false, seenWeatherInventory = false;
  const out = {
    weatherRouteRegions: null,
    weatherInventory: null,
    habitualWeather: null,
    weatherEnabled: null,
    version,
    regionIso,
    deltaUpdates: Boolean(flags & 64),
    stereoUpdates: Boolean(flags & 128),
    updateVariant: flags & 16 ? Number(Boolean(flags & 32)) : null,
    mapOk: Boolean(flags & 1),
    imperial: Boolean(flags & 2),
    learnHistory: Boolean(flags & 4),
    clockValid: Boolean(flags & 8),
    mapBbox: hasBbox ? { minLat: la0 / 100, maxLat: la1 / 100, minLon: lo0 / 100, maxLon: lo1 / 100 } : null,
    prefs,
    favourites: [],
    activeTrip: null,
    recents: [],
    insights: null,
    paceDetails: null,
    intelligenceBytes: null,
    coldByClass: null,
    lastTrip: null,
    dateOffsetDays: null,
    appearance: null
  };

  let pos = 29;
  let journeySerials = [];
  let dynamics = null, seenDynamics = false;
  let coverage = null, seenCoverage = false;
  let seenPace = false, seenIntelligence = false, seenCold = false;
  while (pos + 3 <= payloadEnd) {
    const tag = bytes[pos];
    const blen = view.getUint16(pos + 1, true);
    pos += 3;
    if (pos + blen > payloadEnd) return null;
    const sec = bytes.subarray(pos, pos + blen);
    const sv = new DataView(sec.buffer, sec.byteOffset, sec.byteLength);

    if (tag === 0x0a) {
      if(seenWeatherPreference)return null;
      seenWeatherPreference=true;
      if(blen===2&&sec[0]===1&&sec[1]<=1)out.weatherEnabled=!!sec[1];
    } else if (tag === 0x0e) {
      if(seenNavPrefs)return null;
      seenNavPrefs=true;
      if((blen===2||blen===8)&&sec[0]===1&&(sec[1]&3)<=2){
        out.prefs.navAutonomy = sec[1] & 3;
        out.prefs.navAutoDest = Boolean(sec[1] & 4);
        out.prefs.navAutoTraffic = Boolean(sec[1] & 8);
        out.prefs.navAutoUsual = Boolean(sec[1] & 16);
        if (blen === 8) {
          const st = sec[6] | (sec[7] << 8);
          if (sec[2] >= 10 && sec[2] <= 100 && sec[3] >= 10 && sec[3] <= 100 &&
              sec[4] <= 100 && sec[5] <= 100 && st >= 15 && st <= 10080) {
            out.prefs.fastWake = Boolean(sec[1] & 32);
            out.prefs.bright = sec[2];
            out.prefs.dayBright = sec[2];
            out.prefs.nightBright = sec[3];
            out.prefs.dayContrast = sec[4];
            out.prefs.nightContrast = sec[5];
            out.prefs.sleepTimeout = st;
          }
        }
      }
    } else if (tag === 0x11) {
      if (seenV6Prefs) return null;
      seenV6Prefs = true;
      if (blen === 6 && sec[0] === 1 && ((sec[1] >> 6) & 3) <= 2 &&
          ((sec[3] >> 3) & 3) <= 2 && !(sec[3] & 128) &&
          (sec[2] & DASH_NON_PHONE_MASK) !== DASH_NON_PHONE_MASK) {
        let woff = sec[2] & 0xff;
        if ((woff & DASH_WIDGET_BITS.phone) !== DASH_WIDGET_BITS.phone) woff &= ~DASH_WIDGET_BITS.phone;
        out.prefs.mapRight = Boolean(sec[1] & 1);
        out.prefs.wideMap = Boolean(sec[1] & 2);
        out.prefs.dashArrival = Boolean(sec[1] & 4);
        out.prefs.dashMediaStatus = Boolean(sec[1] & 8);
        out.prefs.glass = (sec[1] >> 4) & 3;
        out.prefs.dashMotion = (sec[1] >> 6) & 3;
        out.prefs.dashWidgetsOff = woff;
        out.prefs.motorwaySigns = !(sec[3] & 1);
        out.prefs.freeDrivingSigns = !(sec[3] & 2);
        out.prefs.briefSigns = Boolean(sec[3] & 4);
        out.prefs.advanceWarning = (sec[3] >> 3) & 3;
        out.prefs.phoneCalls = Boolean(sec[3] & 32);
        out.prefs.reverseKnob = Boolean(sec[3] & 64);
      }
    } else if (tag === 0x0f) {
      if (seenCold) { out.coldByClass = null; }
      else {
        seenCold = true;
        if (blen === 25 && sec[0] === 1) {
          const rows = [];
          let valid = true, any = false;
          for (let i = 0; i < 8; i++) {
            const count = sec[1 + i * 3];
            const ratioQ8 = sv.getUint16(2 + i * 3, true);
            if (ratioQ8 !== 0 && (ratioQ8 < 128 || ratioQ8 > 640)) { valid = false; break; }
            if (count >= 3 && ratioQ8 >= 128 && ratioQ8 <= 640) any = true;
            rows.push({ count, ratioQ8 });
          }
          if (valid && any) out.coldByClass = rows;
        }
      }
    } else if(tag===0x0d){
      if(seenWeatherInventory)return null;seenWeatherInventory=true;
      if(blen===12&&sec[0]===1&&[0,2,3].includes(sec[1])&&sec[2]<16&&sec[3]+sec[4]<=16&&sec[4]<=8&&sec[5]<=sec[3]&&sec[6]<=sec[4]&&(sec[7]<=100||sec[7]===255)){
        const newest=sv.getUint16(8,true),oldest=sv.getUint16(10,true),ready=!!(sec[2]&1),clock=!!(sec[2]&2),habitual=!!(sec[2]&8);
        if(ready===(sec[1]!==0)&&(ready||sec[3]+sec[4]===0)&&(habitual||sec[4]===0)&&(sec[1]===3||sec[4]===0)&&(clock||sec[5]+sec[6]===0)&&((newest===65535&&oldest===65535&&sec[5]+sec[6]===0)||(newest<=oldest&&oldest<65535&&sec[5]+sec[6]>0)))out.weatherInventory={format:sec[1],ready,clock,activeRoute:!!(sec[2]&4),habitual,dynamic:sec[3],habits:sec[4],freshDynamic:sec[5],freshHabitual:sec[6],coverage:sec[7]===255?null:sec[7],newestMinutes:newest===65535?null:newest,oldestMinutes:oldest===65535?null:oldest};
      }
    } else if(tag===0x0c){
      if(seenHabitual)return null;seenHabitual=true;
      if(blen<6||sec[0]!==1||sec[5]>8||blen!==6+4*sec[5])return null;
      const epoch=sv.getUint32(1,true);if(!epoch||epoch>2147483647)return null;
      const cells=Array.from({length:sec[5]},(_,i)=>[sv.getInt16(6+i*4,true),sv.getInt16(8+i*4,true)]);
      if(!cells.every(([lat,lon],i)=>Math.abs(lat)<=9000&&lon>=-18000&&lon<18000&&(!i||lat>cells[i-1][0]||lat===cells[i-1][0]&&lon>cells[i-1][1])))return null;
      out.habitualWeather={epoch,points:cells.map(([lat,lon])=>[lat/100,lon/100])};
    } else if (tag === 0x09) {
      if (out.weatherRouteRegions) return null;
      const n=sec[1];
      if(blen>=2&&sec[0]===1&&n>=1&&n<=16&&blen===2+n*4){
        const cells=Array.from({length:n},(_,i)=>[sv.getInt16(2+i*4,true),sv.getInt16(4+i*4,true)]);
        if(cells.every(([lat,lon],i)=>Math.abs(lat)<=9000&&lon>=-18000&&lon<18000&&(!i||lat>cells[i-1][0]||lat===cells[i-1][0]&&lon>cells[i-1][1])))
          out.weatherRouteRegions=cells.map(([lat,lon])=>[lat/100,lon/100]);
      }
    } else if (tag === 0x01 && blen >= 1) {
      const cnt = sec[0];
      let p = 1;
      for (let i = 0; i < cnt && p + 9 <= blen; i++) {
        const lat = sv.getInt32(p, true) / 1e5;
        const lon = sv.getInt32(p + 4, true) / 1e5;
        const nlen = sec[p + 8];
        p += 9;
        if (p + nlen > blen) break;
        const name = TEXT_DECODER.decode(sec.subarray(p, p + nlen)) || "Saved place";
        p += nlen;
        out.favourites.push({ name, lat, lon });
      }
    } else if (tag === 0x02 && blen >= 9) {
      const cnt = sec[0];
      const totalDistM = sv.getUint32(1, true);
      const totalDurS = sv.getUint32(5, true);
      let p = 9;
      const stops = [];
      for (let i = 0; i < cnt && p + 17 <= blen; i++) {
        const lat = sv.getInt32(p, true) / 1e5;
        const lon = sv.getInt32(p + 4, true) / 1e5;
        const legDistM = sv.getUint32(p + 8, true);
        const legDurS = sv.getUint32(p + 12, true);
        const nlen = sec[p + 16];
        p += 17;
        if (p + nlen > blen) break;
        const name = TEXT_DECODER.decode(sec.subarray(p, p + nlen)) || "Stop";
        p += nlen;
        stops.push({ name, lat, lon, legDistM, legDurS });
      }
      if (stops.length) out.activeTrip = { totalDistM, totalDurS, stops };
    } else if (tag === 0x03 && blen >= 1) {
      const cnt = sec[0];
      let p = 1;
      for (let i = 0; i < cnt && p + 9 <= blen; i++) {
        const lat = sv.getInt32(p, true) / 1e5;
        const lon = sv.getInt32(p + 4, true) / 1e5;
        const nlen = sec[p + 8];
        p += 9;
        if (p + nlen > blen) break;
        const name = TEXT_DECODER.decode(sec.subarray(p, p + nlen)) || "Recent";
        p += nlen;
        out.recents.push({ name, lat, lon });
      }
    } else if (tag === 0x04 && blen >= 52) {
      const journeyCount = sv.getUint16(0, true);
      const totalDistM = sv.getUint32(2, true);
      const totalDurS = sv.getUint32(6, true);
      const longestDistM = sv.getUint32(10, true);
      const dayCounts = [];
      for (let i = 0; i < 7; i++) dayCounts.push(sv.getUint16(14 + i * 2, true));
      const hour2Counts = Array.from(sec.subarray(28, 40));
      const clsPace = {
        motorway: sec[40],
        aRoad: sec[41],
        bRoad: sec[42],
        local: sec[43]
      };
      const coldPace = sec[44];
      const learnedRoads = sv.getUint16(45, true);
      const learnedParking = sec[47];
      const learnedStops = sec[48];
      const learnedHazards = sec[49];
      // Bytes 50–51 are reserved; older captures may contain retired data.
      let p = 52;
      const topPlaces = [];
      if (p < blen) {
        const tn = sec[p++];
        for (let i = 0; i < tn && p + 11 <= blen; i++) {
          const lat = sv.getInt32(p, true) / 1e5;
          const lon = sv.getInt32(p + 4, true) / 1e5;
          const visits = sv.getUint16(p + 8, true);
          const nlen = sec[p + 10];
          p += 11;
          if (p + nlen > blen) break;
          const name = TEXT_DECODER.decode(sec.subarray(p, p + nlen));
          p += nlen;
          topPlaces.push({ lat, lon, visits, name });
        }
      }
      const hazards = [];
      if (p < blen) {
        const hn = sec[p++];
        for (let i = 0; i < hn && p + 10 <= blen; i++) {
          const lat = sv.getInt32(p, true) / 1e5;
          const lon = sv.getInt32(p + 4, true) / 1e5;
          const count = sec[p + 8];
          const coldCount = sec[p + 9];
          p += 10;
          hazards.push({ lat, lon, count, coldCount });
        }
      }
      const recentDrives = [];
      if (p < blen) {
        const dn = sec[p++];
        for (let i = 0; i < dn && p + 19 <= blen; i++) {
          const lat = sv.getInt32(p, true) / 1e5;
          const lon = sv.getInt32(p + 4, true) / 1e5;
          const departEpoch2000 = sv.getUint32(p + 8, true);
          const distM = sv.getUint32(p + 12, true);
          const durS = sv.getUint16(p + 16, true);
          const nlen = sec[p + 18];
          p += 19;
          if (p + nlen > blen) break;
          const name = TEXT_DECODER.decode(sec.subarray(p, p + nlen));
          p += nlen;
          recentDrives.push({
            lat, lon,
            departMs: departEpoch2000 === 0xffffffff ? null : EPOCH_2000_MS + departEpoch2000 * 1000,
            distM, durS, name
          });
        }
      }
      out.insights = {
        journeyCount, totalDistM, totalDurS, longestDistM,
        dayCounts, hour2Counts, clsPace, coldPace,
        learnedRoads, learnedParking, learnedStops, learnedHazards,
        topPlaces, hazards, recentDrives
      };
    } else if (tag === 0x10) {
      if (!seenCoverage && blen === 34 && sec[0] === 1 && !(sec[1] & ~7)) {
        const [used, complete, damaged, unfinished, ...groups] =
          Array.from({length: 8}, (_, i) => sv.getUint32(2 + i * 4, true));
        coverage = {used, complete, damaged, unfinished, groups, exact: !!(sec[1] & 1),
          pending: !!(sec[1] & 2), fault: !!(sec[1] & 4)};
      } else coverage = null;
      seenCoverage = true;
    } else if (tag === 0x12) {
      dynamics = seenDynamics ? null : decodeDynamics(sec);
      seenDynamics = true;
    } else if (tag === 0x0b) {
      out.intelligenceBytes = !seenIntelligence && decodeIntelligence(sec) ? Array.from(sec) : null;
      seenIntelligence = true;
    } else if (tag === 0x08) {
      // Optional, all-or-nothing; repeated or unsupported data is unavailable.
      out.paceDetails = seenPace ? null : decodePaceDetails(sec);
      seenPace = true;
    } else if (tag === 0x07 && blen >= 4 && sec[0] === 1) {
      const offset = sv.getInt16(1, true), count = sec[3];
      // Optional data never invalidates a valid legacy bundle.
      if (validDateOffset(offset) && count <= 6 && blen === 4 + count * 4) {
        out.dateOffsetDays = offset;
        journeySerials = Array.from({ length: count }, (_, i) => sv.getUint32(4 + i * 4, true));
      }
    } else if (tag === 0x06) {
      if (out.appearance) return null;
      out.appearance = unpackAppearance(sec);
      // An unsupported appearance section never invalidates legacy data.
    } else if (tag === 0x05 && blen >= 38) {
      const fl = sec[0];
      const distM = sv.getUint32(1, true);
      const durS = sv.getUint32(5, true);
      const movingS = sv.getUint32(9, true);
      const avgMph10 = sv.getUint16(13, true);
      const maxMph10 = sv.getUint16(15, true);
      const endEpoch = sv.getUint32(17, true);
      const startLat = sv.getInt32(21, true) / 1e5;
      const startLon = sv.getInt32(25, true) / 1e5;
      const endLat = sv.getInt32(29, true) / 1e5;
      const endLon = sv.getInt32(33, true) / 1e5;
      const nlen = sec[37];
      const name = (38 + nlen <= blen && nlen > 0)
        ? TEXT_DECODER.decode(sec.subarray(38, 38 + nlen))
        : "";
      out.lastTrip = {
        completed: Boolean(fl & 1),
        hasCoords: Boolean(fl & 2),
        hasTime: Boolean(fl & 4),
        distM, durS, movingS, avgMph10, maxMph10,
        endMs: (fl & 4) && endEpoch !== 0xffffffff ? EPOCH_2000_MS + endEpoch * 1000 : null,
        startLat, startLon, endLat, endLon, name,
        journeySerial: 38 + nlen + 4 === blen ? sv.getUint32(38 + nlen, true) : 0
      };
    }
    pos += blen;
  }
  attachDynamics(out, dynamics);
  if (!out.learnHistory) out.paceDetails = null;
  if(!out.learnHistory||out.weatherEnabled!==true)out.habitualWeather=null;
  if(out.weatherEnabled!==true)out.weatherInventory=null;
  out.intelligenceBytes = intelligenceSnapshot(out.intelligenceBytes, out.learnHistory, out.weatherEnabled === true);
  if (out.learnHistory && out.insights && coverage) {
    const model = decodeIntelligence(out.intelligenceBytes);
    // A union lies between the largest subclass and the sum, capped by total drives.
    const valid = coverage.used === model?.count && coverage.used <= coverage.complete &&
      [[1],[2,3],[4,5],[6,7]].every((ids,i) => {
        const counts = ids.map(id => model.rows[id].journeys);
        return coverage.groups[i] >= Math.max(...counts) &&
          coverage.groups[i] <= Math.min(coverage.used, counts.reduce((a,b) => a+b,0));
      });
    if (coverage.exact ? valid : (coverage.pending || coverage.fault))
      out.insights.coverage = coverage;
  }
  if (!out.learnHistory) out.coldByClass = null;
  if (out.insights) out.insights.recentDrives.forEach((d, i) => {
    d.journeySerial = journeySerials[i] || 0;
  });
  return out;
}

export function isPointInMapBbox(lat, lon, bbox) {
  if (!bbox || !Number.isFinite(lat) || !Number.isFinite(lon)) return true;
  return lat >= bbox.minLat - 0.02 && lat <= bbox.maxLat + 0.02 &&
    lon >= bbox.minLon - 0.02 && lon <= bbox.maxLon + 0.02;
}

/**
 * Compute exact pending sync delta between phone state and last car-confirmed snapshot.
 */
export function computePendingSyncDelta(phoneState, carSnapshot) {
  const phoneFaves = Array.isArray(phoneState?.savedPlaces) ? phoneState.savedPlaces : [];
  const carFaves = Array.isArray(carSnapshot?.favourites) ? carSnapshot.favourites : [];

  const toAddOrRename = [];
  for (const pf of phoneFaves) {
    const match = carFaves.find(cf => samePlace(cf, pf));
    if (!match || match.name !== pf.name) {
      toAddOrRename.push({ op: pf.role === "home" ? 1 : pf.role === "work" ? 2 : 0, place: pf, isRename: Boolean(match) });
    }
  }
  const toDelete = [];
  if (carSnapshot) {
    for (const cf of carFaves) {
      if (!phoneFaves.some(pf => samePlace(pf, cf))) {
        toDelete.push({ op: 3, place: cf });
      }
    }
  }

  const changedPrefKeys = carSnapshot?.prefs
    ? diffCarPrefs(normaliseCarPrefs(phoneState?.carPrefs), carSnapshot.prefs)
    : [];

  const unsyncedPlaceCount = toAddOrRename.length + toDelete.length;
  const totalChanges = unsyncedPlaceCount + (changedPrefKeys.length ? 1 : 0);
  return {
    toAddOrRename,
    toDelete,
    changedPrefKeys,
    unsyncedPlaceCount,
    prefsDirty: changedPrefKeys.length > 0,
    totalChanges,
    isPlaceSynced(place) {
      if (!carSnapshot) return false;
      const m = carFaves.find(cf => samePlace(cf, place));
      return Boolean(m && m.name === place.name);
    }
  };
}
