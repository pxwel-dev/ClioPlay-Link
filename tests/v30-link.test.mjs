import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  CLIO_LANGUAGES, DEFAULT_CAR_PREFS, crc16CcittText, crc16CcittBytes,
  buildClp3Dest, buildClp3TripStop, buildClp3Fave, buildClp3Prefs,
  buildClp3Cancel, buildClp3SkipStop, buildClp3Clock,
  buildClp3QrStart, buildClp3QrAck, buildClp3QrDone, buildClp3Ping,
  packCarPrefs, unpackCarPrefs, diffCarPrefs, optimizeStops2Opt, haversineMeters
} from "../protocol.js";
import {
  b64UrlEncode, parseConnectQrUrl, parseSyncFrame, QrSyncAssembler,
  decodeSyncBundle, isPointInMapBbox, computePendingSyncDelta
} from "../qr-sync.js";
import { computeItineraryProgress } from "../trip-rail.js";
import { LANGUAGES, isRtlLanguage, detectOsLanguage, indexForLanguage, languageForIndex } from "../i18n.js";
import { buildClp3TripPackets, promoteStopToDestination } from "../trip-store.js";
import { buildBackupPayload, restoreBackupPayload, savePlace, savePreset, loadPlaces, loadPresets, loadCarState, SAVED_KEY, SAVED_MAX } from "../places-store.js";
import { ClioTransport } from "../transport.js";
import { QrScannerController } from "../qr-scanner.js";

function memoryStorage() {
  const map = new Map();
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: k => { map.delete(k); }
  };
}

test("CLP3 packet builders produce valid CRC-16-CCITT signed frames matching clioa2dp.c", () => {
  const verify = pkt => {
    assert.equal(pkt.album, "CLIOPLAY-NAV");
    const lastColon = pkt.title.lastIndexOf(":");
    const body = pkt.title.slice(0, lastColon);
    const crcHex = pkt.title.slice(lastColon + 1);
    assert.equal(crcHex, crc16CcittText(body).toString(16).toUpperCase().padStart(4, "0"));
  };
  const d = buildClp3Dest(54.9783, -1.6178, "Café Łódź", 0x0042, "N");
  verify(d);
  assert.match(d.title, /^CLP3:N:5497830:-161780:0042:[0-9A-F]{4}$/);
  assert.equal(d.artist, "Café Łódź");

  const t = buildClp3TripStop(1, 3, 0x0a, 55.0145, -1.6942, "Kingston Park", 0x0043);
  verify(t);
  assert.match(t.title, /^CLP3:T:1:3:0A:5501450:-169420:0043:[0-9A-F]{4}$/);

  const f = buildClp3Fave(1, 54.99, -1.60, "Home", 0x0044);
  verify(f);
  assert.match(f.title, /^CLP3:F:1:5499000:-160000:0044:[0-9A-F]{4}$/);

  const p = buildClp3Prefs({ ...DEFAULT_CAR_PREFS, bright: 75, language: 7, navChimes: 2 }, 0x0045);
  verify(p);
  assert.match(p.title, /^CLP3:P:[0-9A-F]{24}:0045:[0-9A-F]{4}$/);
  const p5 = buildClp3Prefs({ ...DEFAULT_CAR_PREFS, dayBright: 85, nightBright: 40, dayContrast: 15, nightContrast: 25, fastWake: true, sleepTimeout: 360, navAutonomy: 1, navAutoDest: false, navAutoTraffic: true, navAutoUsual: false }, 0x0045, { v5: true });
  verify(p5);
  assert.match(p5.title, /^CLP3:P:[0-9A-F]{38}:0045:[0-9A-F]{4}$/);
  assert.equal(p5.artist, "Settings v5");

  verify(buildClp3Cancel(0x46));
  verify(buildClp3SkipStop(0x47));
  verify(buildClp3Clock(1764288000, 60, 0x48));
  verify(buildClp3QrStart(0x49));
  verify(buildClp3QrAck(2, 0x4a));
  verify(buildClp3QrDone(0x4b));
  verify(buildClp3Ping(0x4c));
  assert.match(buildClp3Ping(0x4c).title, /^CLP3:H:3:004C:[0-9A-F]{4}$/);

  let seq = 1;
  const sched = buildClp3TripPackets([
    { name: "Stop 1", lat: 54.97, lon: -1.61 },
    { name: "End", lat: 55.01, lon: -1.69 }
  ], () => seq++, 7);
  assert.equal(sched.length, 2);
  assert.match(sched[0].packet.title, /^CLP3:T:0:2:07:/);
  assert.match(sched[1].packet.title, /^CLP3:T:1:2:07:/);
});

test("12-byte, 13-byte, 19-byte, and 24-byte car prefs packer matches ClioPlay clio_prefs_pack()/unpack() bit-for-bit", () => {
  const sample = {
    ...DEFAULT_CAR_PREFS,
    bright: 65, dayBright: 65, nightBright: 65, dayContrast: 0, nightContrast: 0,
    theme: 1, units: 2, cameras: 2, navChimes: 2,
    autozoom: false, clockAuto: false, topSwap: true, bottomSwap: true,
    learnHistory: false, navAutonomy: 2, destPred: false, diversions: false,
    navAutoDest: true, navAutoTraffic: true, navAutoUsual: true, debug: true,
    language: 17, gpsHud: true,
    autoSolar: false, autoLights: true, avoidMotorways: true,
    avoidTolls: true, avoidFerries: false, tripSummary: true, laneGuidance: true,
    fastWake: false, sleepTimeout: 1440,
    dayStart: 390, nightStart: 1290, tzMin: -300
  };
  const bytes = packCarPrefs(sample);
  assert.equal(bytes.length, 12);
  assert.equal(bytes[0], 1);
  assert.equal(bytes[1], 65);
  assert.equal(bytes[2], 1 | (2 << 2) | (2 << 4) | (2 << 6));
  assert.equal(bytes[3], 4 | 8 | 128);
  assert.equal(bytes[4], 17);
  assert.equal(bytes[5], 1 | 4 | 8 | 16 | 64 | 128);
  assert.deepEqual(unpackCarPrefs(bytes, true), sample);
  const v5Sample = {
    ...sample,
    dayBright: 90, bright: 90, nightBright: 45, dayContrast: 20, nightContrast: 35,
    fastWake: true, sleepTimeout: 720,
    navAutonomy: 1, navAutoDest: false, navAutoTraffic: true, navAutoUsual: false
  };
  const v5Bytes = packCarPrefs(v5Sample, { v5: true });
  assert.equal(v5Bytes.length, 19);
  assert.equal(v5Bytes[12], 1 | 8 | 32);
  assert.equal(v5Bytes[13], 90);
  assert.equal(v5Bytes[14], 45);
  assert.equal(v5Bytes[15], 20);
  assert.equal(v5Bytes[16], 35);
  assert.equal(v5Bytes[17] | (v5Bytes[18] << 8), 720);
  assert.deepEqual(unpackCarPrefs(v5Bytes, true), v5Sample);
  // 24-byte v6 Dashboard + Road guidance + Controls round-trip
  const v6Sample = {
    ...v5Sample,
    mapRight: true, wideMap: true, dashArrival: false, dashMediaStatus: true,
    glass: 3, dashMotion: 1, dashWidgetsOff: 1 << 6,
    motorwaySigns: false, freeDrivingSigns: true, briefSigns: true,
    advanceWarning: 2, phoneCalls: true, reverseKnob: true
  };
  const v6Bytes = packCarPrefs(v6Sample, { v6: true });
  assert.equal(v6Bytes.length, 24);
  assert.equal(v6Bytes[19], 1 | 2 | 8 | (3 << 4) | (1 << 6));
  assert.equal(v6Bytes[20], 1 << 6);
  assert.equal(v6Bytes[21], 1 | 4 | (2 << 3) | 32 | 64);
  assert.equal(v6Bytes[22], 0);
  assert.equal(v6Bytes[23], 0);
  assert.deepEqual(unpackCarPrefs(v6Bytes, true), v6Sample);
  const v6Pkt = buildClp3Prefs(v6Sample, 42, { v6: true });
  assert.equal(v6Pkt.artist, "Settings v6");
  assert.match(v6Pkt.title, /^CLP3:P:[0-9A-F]{48}:002A:[0-9A-F]{4}$/);
  const badV6 = new Uint8Array(v6Bytes);
  badV6[20] = 0xf3; // all non-phone widgets disabled -> rejected
  assert.equal(unpackCarPrefs(badV6, true), null);
  // 13-byte legacy v5 frame still unpacks cleanly
  const legacy13 = v5Bytes.slice(0, 13);
  legacy13[12] = 1 | 8;
  assert.equal(unpackCarPrefs(legacy13, true).navAutonomy, 1);
  assert.equal(unpackCarPrefs(legacy13, true).fastWake, false);
  const badV5 = new Uint8Array(v5Bytes);
  badV5[12] = 3; // invalid navAutonomy=3
  assert.equal(unpackCarPrefs(badV5, true), null);
  assert.equal(unpackCarPrefs(new Uint8Array(12)), null); // version 0 invalid
  assert.deepEqual(diffCarPrefs(sample, { ...sample, dayBright: 80, units: 1, avoidTolls: false, navAutonomy: 0, mapRight: true }), ["dayBright", "units", "navAutonomy", "avoidTolls", "mapRight"]);
});

test("Connect QR parser, CS1 stacked assembler, binary decoder & out-of-map bbox work end-to-end", () => {
  const conn = parseConnectQrUrl("https://pxwel-dev.github.io/ClioPlay-Send/#q=C1.3.0.0.GB.21.5000.5880.-620.180");
  assert.deepEqual(conn, {
    kind: "connect",
    version: "3.0.0",
    regionIso: "GB",
    units: 2,
    imperial: true,
    mapBbox: { minLat: 50, maxLat: 58.8, minLon: -6.2, maxLon: 1.8 }
  });
  assert.equal(isPointInMapBbox(54.9783, -1.6178, conn.mapBbox), true);
  assert.equal(isPointInMapBbox(48.8566, 2.3522, conn.mapBbox), false);

  // Build synthetic CS v1 bundle with header + Faves + CRC-16
  const prefsBytes = packCarPrefs({ ...DEFAULT_CAR_PREFS, dayBright: 90, bright: 90, language: 7 });
  const faveName = new TextEncoder().encode("Café");
  const faveSec = new Uint8Array(1 + 9 + faveName.length);
  const fv = new DataView(faveSec.buffer);
  faveSec[0] = 1;
  fv.setInt32(1, 5497830, true);
  fv.setInt32(5, -161780, true);
  faveSec[9] = faveName.length;
  faveSec.set(faveName, 10);

  const navV5Sec = new Uint8Array([1, 1 | 8 | 32, 90, 45, 15, 30, 360 & 0xff, (360 >> 8) & 0xff]); // autonomy=1, autoTraffic=true, fastWake=true, day/night calibration, sleep=360m
  const raw = new Uint8Array(29 + 3 + faveSec.length + 3 + navV5Sec.length + 2);
  const rv = new DataView(raw.buffer);
  raw[0] = 0x43; raw[1] = 0x53; raw[2] = 1; raw[3] = 7;
  raw[4] = 5; raw[5] = 0; raw[6] = 0;
  raw[7] = 0x47; raw[8] = 0x42; // GB
  rv.setInt16(9, 5000, true); rv.setInt16(11, 5880, true);
  rv.setInt16(13, -620, true); rv.setInt16(15, 180, true);
  raw.set(prefsBytes, 17);
  raw[29] = 0x01;
  rv.setUint16(30, faveSec.length, true);
  raw.set(faveSec, 32);
  const navPos = 32 + faveSec.length;
  raw[navPos] = 0x0e;
  rv.setUint16(navPos + 1, navV5Sec.length, true);
  raw.set(navV5Sec, navPos + 3);
  rv.setUint16(raw.length - 2, crc16CcittBytes(raw.subarray(0, raw.length - 2)), true);

  // Split into 2 stacked frames and assemble out-of-order!
  const f1 = parseSyncFrame(`CS1:AB:1/2:${b64UrlEncode(raw.subarray(20))}`);
  const f0 = parseSyncFrame(`CS1:AB:0/2:${b64UrlEncode(raw.subarray(0, 20))}`);
  const asm = new QrSyncAssembler();
  let st = asm.addFrame(f1);
  assert.equal(st.complete, false);
  assert.equal(st.nextMissing, 0);
  st = asm.addFrame(f0);
  assert.equal(st.complete, true);
  const bundle = asm.assemble();
  assert.equal(bundle.version, "5.0.0");
  assert.equal(bundle.regionIso, "GB");
  assert.equal(bundle.prefs.bright, 90);
  assert.equal(bundle.prefs.dayBright, 90);
  assert.equal(bundle.prefs.nightBright, 45);
  assert.equal(bundle.prefs.dayContrast, 15);
  assert.equal(bundle.prefs.nightContrast, 30);
  assert.equal(bundle.prefs.fastWake, true);
  assert.equal(bundle.prefs.sleepTimeout, 360);
  assert.equal(bundle.prefs.navAutonomy, 1);
  assert.equal(bundle.prefs.navAutoDest, false);
  assert.equal(bundle.prefs.navAutoTraffic, true);
  assert.equal(bundle.prefs.navAutoUsual, false);
  assert.equal(bundle.prefs.language, 7);
  assert.equal(bundle.favourites.length, 1);
  assert.equal(bundle.favourites[0].name, "Café");
});

test("Pending-sync delta tracker detects phone-only additions, renames, deletes & pref changes", () => {
  const snap = {
    prefs: { ...DEFAULT_CAR_PREFS },
    favourites: [
      { name: "Home", lat: 54.99, lon: -1.60 },
      { name: "Old Gym", lat: 54.98, lon: -1.62 }
    ]
  };
  const phone = {
    carPrefs: { ...DEFAULT_CAR_PREFS, dayBright: 50, bright: 50 },
    savedPlaces: [
      { name: "Home Sweet Home", lat: 54.99, lon: -1.60, role: "home" }, // renamed!
      { name: "New Cafe", lat: 54.97, lon: -1.61 } // added!
      // Old Gym deleted!
    ]
  };
  const delta = computePendingSyncDelta(phone, snap);
  assert.equal(delta.toAddOrRename.length, 2);
  assert.equal(delta.toDelete.length, 1);
  assert.equal(delta.toDelete[0].place.name, "Old Gym");
  assert.deepEqual(delta.changedPrefKeys, ["dayBright"]);
  assert.equal(delta.totalChanges, 4);
  assert.equal(delta.isPlaceSynced(phone.savedPlaces[1]), false);
});

test("Offline 2-opt stop optimiser shortens zig-zag multi-stop itinerary while keeping final destination fixed", () => {
  const origin = { lat: 54.95, lon: -1.60 };
  const stops = [
    { name: "Far North", lat: 55.10, lon: -1.60 },
    { name: "Close South", lat: 54.96, lon: -1.60 },
    { name: "Mid", lat: 55.02, lon: -1.60 },
    { name: "Final Airport", lat: 55.04, lon: -1.70 }
  ];
  const opt = optimizeStops2Opt(stops, { origin, keepFinalFixed: true });
  assert.equal(opt[opt.length - 1].name, "Final Airport");
  const dist = arr => {
    let s = haversineMeters(origin.lat, origin.lon, arr[0].lat, arr[0].lon);
    for (let i = 0; i + 1 < arr.length; i++) s += haversineMeters(arr[i].lat, arr[i].lon, arr[i + 1].lat, arr[i + 1].lon);
    return s;
  };
  assert.ok(dist(opt) < dist(stops));
  assert.equal(opt[0].name, "Close South");
});

test("Live itinerary progress marks passed stops within 120 m and advances active index", () => {
  const stops = [
    { name: "Stop 1", lat: 54.97, lon: -1.61 },
    { name: "Stop 2", lat: 55.00, lon: -1.62 }
  ];
  const prog = computeItineraryProgress(stops, { lat: 54.9702, lon: -1.6101 });
  assert.equal(prog.passedIndices.has(0), true);
  assert.equal(prog.activeIndex, 1);
});

test("1-file JSON backup exports & restores saved places, presets and car prefs", () => {
  const store = memoryStorage();
  savePlace(store, { name: "Home", lat: 54.99, lon: -1.60, role: "home" });
  savePreset(store, "Weekend Loop", [{ name: "A", lat: 54.97, lon: -1.61 }, { name: "B", lat: 55.01, lon: -1.65 }]);
  const json = JSON.stringify(buildBackupPayload(store));
  const fresh = memoryStorage();
  restoreBackupPayload(fresh, json);
  assert.equal(loadPlaces(fresh, SAVED_KEY, SAVED_MAX)[0].name, "Home");
  assert.equal(loadPresets(fresh)[0].name, "Weekend Loop");
  assert.ok(loadCarState(fresh).carPrefs.bright >= 10);
});

test("All 18 ClioPlay languages exist with 100% key parity, placeholder parity & RTL flags", async () => {
  assert.equal(LANGUAGES.length, 18);
  assert.deepEqual(LANGUAGES, CLIO_LANGUAGES);
  assert.equal(isRtlLanguage("ar"), true);
  assert.equal(isRtlLanguage("he"), true);
  assert.equal(isRtlLanguage("en"), false);
  assert.equal(detectOsLanguage(["zh-CN", "en-US"]), "zh-Hans");
  assert.equal(detectOsLanguage(["pl-PL"]), "pl");
  assert.equal(languageForIndex(indexForLanguage("ja")), "ja");

  const en = JSON.parse(await readFile(new URL("../locales/en.json", import.meta.url), "utf8"));
  const enKeys = Object.keys(en).sort();
  assert.ok(enKeys.length >= 150);
  const ph = s => [...String(s).matchAll(/\{[a-zA-Z0-9_]+\}/g)].map(m => m[0]).sort();

  for (const code of LANGUAGES) {
    const dict = JSON.parse(await readFile(new URL(`../locales/${code}.json`, import.meta.url), "utf8"));
    const keys = Object.keys(dict).sort();
    assert.deepEqual(keys, enKeys, `Locale ${code} key mismatch`);
    for (const k of enKeys) {
      assert.equal(typeof dict[k], "string", `${code}.${k} must be string`);
      assert.ok(dict[k].trim().length > 0, `${code}.${k} must not be empty`);
      assert.deepEqual(ph(dict[k]), ph(en[k]), `${code}.${k} placeholder mismatch`);
    }
  }
});

test("DOM IDs in app.js and data-i18n keys in index.html are 100% consistent", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const appJs = await readFile(new URL("../app.js", import.meta.url), "utf8");
  const en = JSON.parse(await readFile(new URL("../locales/en.json", import.meta.url), "utf8"));
  const htmlIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
  const missingIds = [...new Set([...appJs.matchAll(/\$\("([^"]+)"\)/g)].map(m => m[1]).filter(id => !htmlIds.has(id)))];
  assert.deepEqual(missingIds, []);
  const missingHtmlI18n = [...new Set([...html.matchAll(/data-i18n(?:-[a-z]+)?="([^"]+)"/g)].map(m => m[1]).filter(k => !(k in en)))];
  assert.deepEqual(missingHtmlI18n, []);
});

test("CS1 stacked assembler supports 24-frame V5 bundles (69 B chunks)", () => {
  const prefsBytes = packCarPrefs({ ...DEFAULT_CAR_PREFS, bright: 80 });
  const raw = new Uint8Array(29 + 2);
  const rv = new DataView(raw.buffer);
  raw[0] = 0x43; raw[1] = 0x53; raw[2] = 1; raw[3] = 0;
  raw[4] = 3; raw[5] = 0; raw[6] = 1;
  raw[7] = 0x47; raw[8] = 0x42;
  rv.setInt16(9, 5000, true); rv.setInt16(11, 5880, true);
  rv.setInt16(13, -620, true); rv.setInt16(15, 180, true);
  raw.set(prefsBytes, 17);
  rv.setUint16(raw.length - 2, crc16CcittBytes(raw.subarray(0, raw.length - 2)), true);

  // Split across 24 synthetic frames (some 1-2 bytes) to verify total up to 32
  const total = 24;
  const asm = new QrSyncAssembler();
  let off = 0;
  for (let i = 0; i < total; i++) {
    const remaining = raw.length - off;
    const take = i === total - 1 ? remaining : Math.max(1, Math.min(remaining - (total - 1 - i), 2));
    const slice = raw.subarray(off, off + take);
    off += take;
    const f = parseSyncFrame(`CS1:5E:${i}/${total}:${b64UrlEncode(slice)}`);
    assert.ok(f, `frame ${i}/${total} should parse`);
    const st = asm.addFrame(f);
    assert.equal(st.accepted, true);
    if (i < total - 1) assert.equal(st.nextMissing, i + 1);
    else assert.equal(st.complete, true);
  }
  const bundle = asm.assemble();
  assert.equal(bundle.version, "3.0.1");
  assert.equal(bundle.prefs.bright, 80);
});

test("ClioTransport.ensureSessionAlive resumes paused audio and ackQrFrame retries with fresh seq", async () => {
  let seq = 10;
  let playCalls = 0;
  const published = [];
  const handlers = {};
  const prevNav = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const prevWin = Object.getOwnPropertyDescriptor(globalThis, "window");
  const prevMeta = Object.getOwnPropertyDescriptor(globalThis, "MediaMetadata");
  try {
    const fakeMediaSession = {
      metadata: null,
      playbackState: "none",
      setActionHandler(k, fn) { handlers[k] = fn; },
      setPositionState() {}
    };
    Object.defineProperty(globalThis, "navigator", {
      value: { mediaSession: fakeMediaSession },
      configurable: true
    });
    Object.defineProperty(globalThis, "MediaMetadata", {
      value: class MediaMetadata { constructor(init) { Object.assign(this, init); published.push(init.title); } },
      configurable: true
    });
    Object.defineProperty(globalThis, "window", {
      value: { MediaMetadata: globalThis.MediaMetadata },
      configurable: true
    });
    const audioEl = {
      paused: true,
      ended: false,
      play: async () => { playCalls++; audioEl.paused = false; },
      pause: () => { audioEl.paused = true; }
    };
    const tx = new ClioTransport({ audioEl, nextSeq: () => seq++ });
    tx.sessionOpen = true;
    const ok = await tx.ensureSessionAlive();
    assert.equal(ok, true);
    assert.equal(playCalls, 1);

    // Override _sendOne timing check by intercepting second publish to ACK immediately
    const origPub = tx._publishMetadata.bind(tx);
    tx._drainSignals=async()=>"ready"; // isolate fresh sequence test from real-time drain
    let pubCount = 0;
    tx._publishMetadata = (pkt, dur) => {
      origPub(pkt, dur);
      pubCount++;
      if (pubCount === 2) queueMicrotask(() => handlers.nexttrack?.());
    };
    const res = await tx._sendOne(
      buildClp3QrAck(1, seq++),
      { ackTimeoutMs: 40, retryOnce: true, makeRetryPacket: () => buildClp3QrAck(1, seq++) }
    );
    assert.equal(res.status, "ack");
    assert.equal(published.length, 2);
    assert.notEqual(published[0], published[1], "retry packet must have a fresh seq/title for iOS AVRCP");
  } finally {
    if (prevNav) Object.defineProperty(globalThis, "navigator", prevNav);
    else delete globalThis.navigator;
    if (prevWin) Object.defineProperty(globalThis, "window", prevWin);
    else delete globalThis.window;
    if (prevMeta) Object.defineProperty(globalThis, "MediaMetadata", prevMeta);
    else delete globalThis.MediaMetadata;
  }
});

test("QrScannerController pipelines queued ackQrFrame immediately when next frame is scanned mid-ACK", async () => {
  const acked = [];
  let releaseFirst;
  const transport = {
    sessionOpen: true,
    ackQrFrame(idx) {
      acked.push(idx);
      if (idx === 1) return new Promise(r => { releaseFirst = () => r({ ok: true }); });
      return Promise.resolve({ ok: true });
    },
    finishQrSync: async () => ({ ok: true }),
    closeSession() {}
  };
  const statusEl = { textContent: "" };
  const ctrl = new QrScannerController({
    modalEl: { hidden: false },
    videoEl: null,
    canvasEl: null,
    statusEl,
    dotsEl: null,
    closeBtn: null,
    transport,
    t: k => k
  });
  ctrl.active = true;
  await ctrl._handlePayload(`CS1:AB:0/3:${b64UrlEncode(new Uint8Array([1, 2, 3]))}`);
  assert.deepEqual(acked, [1]);
  // Frame 1 scanned BEFORE ackQrFrame(1) finishes -> should queue target 2!
  await ctrl._handlePayload(`CS1:AB:1/3:${b64UrlEncode(new Uint8Array([4, 5, 6]))}`);
  assert.deepEqual(acked, [1]);
  releaseFirst();
  await new Promise(r => setTimeout(r, 10));
  assert.deepEqual(acked, [1, 2], "queued ackQrFrame(2) must fire immediately on completion");
});

test("QR frame requests advance on camera proof without waiting for AVRCP, and retry only a missing index", async () => {
  let seq=1;
  const tx=new ClioTransport({audioEl:{},nextSeq:()=>seq++});
  tx.sessionOpen=true;
  tx.ensureSessionAlive=async()=>true;
  const sent=[];
  tx._publishMetadata=packet=>sent.push(packet.title);
  tx._drainSignals=async()=>{throw Error("no neutral fence between optical frames")};
  const scan=new QrScannerController({transport:tx,statusEl:{},modalEl:{}});
  scan.active=true;
  const read=async i=>{
    await scan._handlePayload(`CS1:AB:${i}/4:${b64UrlEncode(Uint8Array.of(i+1))}`);
    await new Promise(resolve=>setImmediate(resolve));
  };
  await read(0);
  await read(0);
  assert.equal(sent.length,1);
  assert.match(sent[0],/^CLP3:Q:A:1:/);
  assert.equal(tx.busy,false);
  assert.ok(!tx.pendingAck);
  await read(1);
  assert.match(sent[1],/^CLP3:Q:A:2:/);
  tx._onAvrcpSignal(true); // late frame 1 feedback cannot skip frame 2
  scan.lastAckSentAt-=600;
  await read(1);
  assert.match(sent[2],/^CLP3:Q:A:2:/);
  assert.notEqual(sent[1],sent[2]);
  await read(2);
  assert.match(sent[3],/^CLP3:Q:A:3:/);
  assert.equal(scan.assembler.frames.size,3);
});

test("QR TLV 0x11 decodes ClioPlay v6.0 dashboard/guidance/system prefs and promoteStopToDestination moves stop to final", () => {
  const prefsBytes = packCarPrefs(DEFAULT_CAR_PREFS);
  const v6Sec = new Uint8Array([1, 1 | 2 | 8 | (3 << 4) | (1 << 6), 1 << 6, 1 | 4 | (2 << 3) | 32 | 64, 0, 0]);
  const raw = new Uint8Array(29 + 3 + v6Sec.length + 2);
  const rv = new DataView(raw.buffer);
  raw[0] = 0x43; raw[1] = 0x53; raw[2] = 1; raw[3] = 7;
  raw[4] = 6; raw[5] = 0; raw[6] = 0;
  raw[7] = 0x47; raw[8] = 0x42;
  rv.setInt16(9, 5000, true); rv.setInt16(11, 5880, true);
  rv.setInt16(13, -620, true); rv.setInt16(15, 180, true);
  raw.set(prefsBytes, 17);
  raw[29] = 0x11;
  rv.setUint16(30, v6Sec.length, true);
  raw.set(v6Sec, 32);
  rv.setUint16(raw.length - 2, crc16CcittBytes(raw.subarray(0, raw.length - 2)), true);
  const bundle = decodeSyncBundle(raw);
  assert.ok(bundle);
  assert.equal(bundle.version, "6.0.0");
  assert.equal(bundle.prefs.mapRight, true);
  assert.equal(bundle.prefs.wideMap, true);
  assert.equal(bundle.prefs.dashArrival, false);
  assert.equal(bundle.prefs.dashMediaStatus, true);
  assert.equal(bundle.prefs.glass, 3);
  assert.equal(bundle.prefs.dashMotion, 1);
  assert.equal(bundle.prefs.dashWidgetsOff, 1 << 6);
  assert.equal(bundle.prefs.motorwaySigns, false);
  assert.equal(bundle.prefs.freeDrivingSigns, true);
  assert.equal(bundle.prefs.briefSigns, true);
  assert.equal(bundle.prefs.advanceWarning, 2);
  assert.equal(bundle.prefs.phoneCalls, true);
  assert.equal(bundle.prefs.reverseKnob, true);

  const stops = [
    { name: "Stop A", lat: 54.97, lon: -1.61, via: true },
    { name: "Stop B", lat: 54.98, lon: -1.62 },
    { name: "Dest C", lat: 54.99, lon: -1.63 }
  ];
  const promoted = promoteStopToDestination(stops, 0);
  assert.deepEqual(promoted.map(s => s.name), ["Stop B", "Dest C", "Stop A"]);
  assert.equal(promoted[2].via, undefined);
  assert.equal(promoteStopToDestination(stops, 2), stops);
});
