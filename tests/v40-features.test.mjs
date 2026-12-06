import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  DEFAULT_CAR_PREFS, crc16CcittText, crc16CcittBytes, packCarPrefs,
  buildClp3TripStop, buildClp3Weather, buildClp3Incident, buildClp3ClearIncidents
} from "../protocol.js";
import { decodeSyncBundle } from "../qr-sync.js";
import {
  parseScenicFile, reverseScenicStops, exportStopsToGpx,
  loadScenicDrives, saveScenicDrive, deleteScenicDrive
} from "../gpx-import.js";
import {
  wmoToClioWeather, fetchOpenMeteoWeather,
  loadBlockedRoads, saveBlockedRoads, closuresSignature,
  getClosuresSyncState, markBlockedRoadsSynced,
  BLOCKED_ROADS_KEY, LW_COND, LW_HAZ
} from "../live-road.js";
import { ClioTransport } from "../transport.js";

function memoryStorage() {
  const m = new Map();
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: k => { m.delete(k); }
  };
}

test("CS1 TLV 0x05 Last Trip Receipt decodes distance, duration, speeds, coords & UTF-8 name", () => {
  const prefsBytes = packCarPrefs({ ...DEFAULT_CAR_PREFS, bright: 80 });
  const destName = new TextEncoder().encode("Alnwick Castle");
  const sec = new Uint8Array(38 + destName.length);
  const sv = new DataView(sec.buffer);
  sec[0] = 7;                        // completed | hasCoords | hasTime
  sv.setUint32(1, 54320, true);      // distM = 54.32 km
  sv.setUint32(5, 2820, true);       // durS = 47 min
  sv.setUint32(9, 2500, true);       // movingS
  sv.setUint16(13, 431, true);       // avgMph10 = 43.1 mph
  sv.setUint16(15, 680, true);       // maxMph10 = 68.0 mph
  sv.setUint32(17, 850000000, true); // endEpoch (secs since 2000)
  sv.setInt32(21, 5497830, true);    // startLat
  sv.setInt32(25, -161780, true);    // startLon
  sv.setInt32(29, 5541560, true);    // endLat
  sv.setInt32(33, -170610, true);    // endLon
  sec[37] = destName.length;
  sec.set(destName, 38);

  const raw = new Uint8Array(29 + 3 + sec.length + 2);
  const rv = new DataView(raw.buffer);
  raw[0] = 0x43; raw[1] = 0x53; raw[2] = 1; raw[3] = 0;
  raw[4] = 4; raw[5] = 0; raw[6] = 0;
  raw[7] = 0x47; raw[8] = 0x42;
  rv.setInt16(9, 5000, true); rv.setInt16(11, 5880, true);
  rv.setInt16(13, -620, true); rv.setInt16(15, 180, true);
  raw.set(prefsBytes, 17);
  raw[29] = 0x05;
  rv.setUint16(30, sec.length, true);
  raw.set(sec, 32);
  rv.setUint16(raw.length - 2, crc16CcittBytes(raw.subarray(0, raw.length - 2)), true);

  const bundle = decodeSyncBundle(raw);
  assert.equal(bundle.version, "4.0.0");
  assert.ok(bundle.lastTrip);
  assert.equal(bundle.lastTrip.completed, true);
  assert.equal(bundle.lastTrip.distM, 54320);
  assert.equal(bundle.lastTrip.durS, 2820);
  assert.equal(bundle.lastTrip.movingS, 2500);
  assert.equal(bundle.lastTrip.name, "Alnwick Castle");
  assert.ok(Math.abs(bundle.lastTrip.endLat - 55.4156) < 1e-4);
});

test("GPX & KML Scenic Drive importer simplifies dense tracks to <=24 via-points, reverses & round-trips GPX", () => {
  // Build a 120-point zig-zag mountain pass GPX track
  let trkpts = "";
  for (let i = 0; i < 120; i++) {
    const lat = 55.0 + i * 0.004 + Math.sin(i * 0.35) * 0.015;
    const lon = -2.2 + i * 0.003 + Math.cos(i * 0.2) * 0.012;
    trkpts += `<trkpt lat="${lat.toFixed(5)}" lon="${lon.toFixed(5)}"></trkpt>`;
  }
  const gpx = `<?xml version="1.0"?><gpx version="1.1"><trk><name>Northumberland Pass</name><trkseg>${trkpts}</trkseg></trk></gpx>`;
  const parsed = parseScenicFile(gpx, "pass.gpx");
  assert.ok(parsed);
  assert.equal(parsed.name, "Northumberland Pass");
  assert.ok(parsed.stops.length >= 6 && parsed.stops.length <= 24);
  assert.equal(parsed.stops[parsed.stops.length - 1].via, false);
  assert.equal(parsed.stops[0].via, true);
  assert.ok(parsed.distM > 20000);

  // Reverse preserves final stop as non-via destination
  const rev = reverseScenicStops(parsed.stops);
  assert.equal(rev.length, parsed.stops.length);
  assert.equal(rev[rev.length - 1].via, false);
  assert.equal(rev[0].lat, parsed.stops[parsed.stops.length - 1].lat);

  // KML import (4 points with 1 collinear midpoint -> simplified cleanly to 3!)
  const kml = `<kml><Document><name>Alpine Loop</name><Placemark><LineString><coordinates>10.1,47.2,0 10.2,47.25,0 10.3,47.3,0 10.4,47.28,0</coordinates></LineString></Placemark></Document></kml>`;
  const kp = parseScenicFile(kml, "alpine.kml");
  assert.ok(kp);
  assert.equal(kp.name, "Alpine Loop");
  assert.ok(kp.stops.length >= 3 && kp.stops.length <= 4);

  // Export & re-parse GPX + Saved Scenic Drives store
  const exported = exportStopsToGpx(parsed.stops, parsed.name);
  assert.ok(exported.includes("<gpx"));
  assert.ok(exported.includes("Northumberland Pass"));
  const store = memoryStorage();
  saveScenicDrive(store, parsed);
  let drives = loadScenicDrives(store);
  assert.equal(drives.length, 1);
  assert.equal(drives[0].name, "Northumberland Pass");
  deleteScenicDrive(store, drives[0].id);
  assert.equal(loadScenicDrives(store).length, 0);
});

test("CLP3:T via flag, CLP3:W weather, and CLP3:I road closure packets carry valid CRC-16-CCITT", () => {
  const verify = pkt => {
    assert.equal(pkt.album, "CLIOPLAY-NAV");
    const i = pkt.title.lastIndexOf(":");
    const body = pkt.title.slice(0, i);
    const crc = pkt.title.slice(i + 1);
    assert.equal(crc, crc16CcittText(body).toString(16).toUpperCase().padStart(4, "0"));
  };

  // Via-point sets bit 8 in batch hex field (0x0105)
  const viaPkt = buildClp3TripStop(3, 18, 5, 55.12, -1.75, "Via 4", 0x101, true);
  verify(viaPkt);
  assert.match(viaPkt.title, /^CLP3:T:3:18:105:5512000:-175000:0101:[0-9A-F]{4}$/);

  const wPkt = buildClp3Weather({ cond: 7, tempC: -2, windKmh: 64, visKm: 1, hazMask: 0x13, ttlMin: 60 }, 0x102);
  verify(wPkt);
  assert.match(wPkt.title, /^CLP3:W:7:-2:64:1:19:60:0102:[0-9A-F]{4}$/);

  const iPkt = buildClp3Incident({ lat: 54.9783, lon: -1.6178, sev: 3, radM: 250, ttlMin: 90, label: "A1 Closed" }, 0, 0x103);
  verify(iPkt);
  assert.match(iPkt.title, /^CLP3:I:0:3:250:90:5497830:-161780:0103:[0-9A-F]{4}$/);
  assert.equal(iPkt.artist, "A1 Closed");

  const cPkt = buildClp3ClearIncidents(0x104);
  verify(cPkt);
  assert.match(cPkt.title, /^CLP3:I:8:0:250:60:0:0:0104:[0-9A-F]{4}$/);
});

test("Global Open-Meteo WMO mapper detects ice, fog, storm, heavy rain, wind & clear weather accurately", () => {
  const ice = wmoToClioWeather({ weather_code: 66, temperature_2m: -1, wind_speed_10m: 20, visibility: 5000, precipitation: 2.0 });
  assert.equal(ice.cond, LW_COND.ICE);
  assert.ok(ice.hazMask & LW_HAZ.ICE);

  const blackIce = wmoToClioWeather({ weather_code: 61, temperature_2m: 0, wind_speed_10m: 15, visibility: 6000, precipitation: 1.2 });
  assert.equal(blackIce.cond, LW_COND.ICE);
  assert.ok(blackIce.hazMask & LW_HAZ.ICE);

  const fog = wmoToClioWeather({ weather_code: 45, temperature_2m: 7, wind_speed_10m: 8, visibility: 220, precipitation: 0 });
  assert.equal(fog.cond, LW_COND.FOG);
  assert.ok(fog.hazMask & LW_HAZ.FOG);

  const storm = wmoToClioWeather({ weather_code: 95, temperature_2m: 18, wind_speed_10m: 65, visibility: 3000, precipitation: 9.0 });
  assert.equal(storm.cond, LW_COND.STORM);
  assert.ok((storm.hazMask & (LW_HAZ.STORM | LW_HAZ.HEAVY_RAIN | LW_HAZ.WIND)) === (LW_HAZ.STORM | LW_HAZ.HEAVY_RAIN | LW_HAZ.WIND));

  const clear = wmoToClioWeather({ weather_code: 0, temperature_2m: 21, wind_speed_10m: 10, visibility: 20000, precipitation: 0 });
  assert.equal(clear.cond, LW_COND.CLEAR);
  assert.equal(clear.hazMask, 0);
});

test("Open-Meteo fetcher and manual road closure persistence", async () => {
  const mockWeatherFetch = async () => Response.json({
    current: { temperature_2m: 4, weather_code: 65, wind_speed_10m: 35, wind_gusts_10m: 50, visibility: 4000, precipitation: 6.2 }
  });
  const w = await fetchOpenMeteoWeather(54.9783, -1.6178, mockWeatherFetch);
  assert.equal(w.cond, LW_COND.HEAVY_RAIN);
  assert.equal(w.tempC, 4);

  // Blocked road local storage persistence
  const store = memoryStorage();
  saveBlockedRoads(store, [{ lat: 54.97, lon: -1.61, sev: 3, radM: 250, ttlMin: 60, label: "Tyne Bridge Closed" }]);
  const loaded = loadBlockedRoads(store);
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].label, "Tyne Bridge Closed");

  assert.equal(loaded[0].source, "manual");
  assert.throws(() => buildClp3Incident({ ...loaded[0], sev: 2 }, 0, 1), RangeError);

  store.setItem(BLOCKED_ROADS_KEY, JSON.stringify([
    { lat: "54.97", lon: "-1.61", label: "Older saved closure" },
    { lat: 54.97, lon: -1.61, sev: 2 },
    { lat: 54.97, lon: -1.61, sev: 3, source: "external" }
  ]));
  const legacy = loadBlockedRoads(store);
  assert.equal(legacy.length, 1);
  assert.match(buildClp3Incident(legacy[0], 0, 1).title, /^CLP3:I:0:3:/);
});

test("clearing road closures sends a clear packet even without weather or closures", async () => {
  const packets = [];
  const transport = {
    _runBurst: fn => fn(),
    _buildLiveRoadPackets: ClioTransport.prototype._buildLiveRoadPackets,
    nextSeq: () => 1,
    _openSession: async () => {},
    _sendOne: async packet => {
      packets.push(packet);
      return { status: "ack" };
    }
  };
  const result = await ClioTransport.prototype.sendLiveRoad.call(transport, { clearFirst: true });
  assert.equal(result.status, "ack");
  assert.equal(packets.length, 1);
  assert.match(packets[0].title, /^CLP3:I:8:0:/);
});

test("unified live-road pipeline rides inside sendDestination, sendTrip & syncChanges in one session", async () => {
  const makeMockTransport = () => {
    let seq = 1;
    const sent = [];
    let opens = 0;
    const tx = {
      busy: false,
      cancelled: false,
      clp3Confirmed: true,
      clockSyncedThisSession: true,
      batchSeq: 1,
      getForceLegacy: () => false,
      getLegacySeconds: () => 4,
      nextSeq: () => seq++,
      _runBurst: fn => fn(),
      _openSession: async () => { opens++; },
      _maybeSyncClockInOpenSession: async () => {},
      _buildLiveRoadPackets: ClioTransport.prototype._buildLiveRoadPackets,
      _sendLiveRoadInOpenSession: ClioTransport.prototype._sendLiveRoadInOpenSession,
      _sendOne: async pkt => {
        sent.push(pkt.title);
        return { status: "ack", rttMs: 42 };
      }
    };
    return { tx, sent, getOpens: () => opens };
  };

  const liveRoad = {
    weather: { cond: 3, tempC: 11, windKmh: 22, visKm: 9, hazMask: 0, ttlMin: 60, summary: "Rain" },
    incidents: [{ lat: 54.97, lon: -1.61, sev: 3, radM: 250, ttlMin: 90, label: "Bridge Closed" }],
    clearFirst: true
  };

  // 1. sendDestination delivers Dest + Weather + Clear + Closure in ONE session!
  {
    const { tx, sent, getOpens } = makeMockTransport();
    const res = await ClioTransport.prototype.sendDestination.call(tx, 54.98, -1.62, "Quayside", "N", { liveRoad });
    assert.equal(res.ok, true);
    assert.equal(getOpens(), 1);
    assert.equal(sent.length, 4);
    assert.match(sent[0], /^CLP3:N:/);
    assert.match(sent[1], /^CLP3:W:/);
    assert.match(sent[2], /^CLP3:I:8:0:/);
    assert.match(sent[3], /^CLP3:I:0:3:/);
  }

  // 2. sendTrip delivers Stops + Weather + Clear + Closure in ONE session!
  {
    const { tx, sent, getOpens } = makeMockTransport();
    const stops = [
      { name: "Stop 1", lat: 54.97, lon: -1.61 },
      { name: "End", lat: 55.01, lon: -1.69 }
    ];
    const res = await ClioTransport.prototype.sendTrip.call(tx, stops, { liveRoad });
    assert.equal(res.ok, true);
    assert.equal(getOpens(), 1);
    assert.equal(sent.length, 5);
    assert.match(sent[0], /^CLP3:T:0:2:/);
    assert.match(sent[1], /^CLP3:T:1:2:/);
    assert.match(sent[2], /^CLP3:W:/);
    assert.match(sent[3], /^CLP3:I:8:0:/);
    assert.match(sent[4], /^CLP3:I:0:3:/);
  }

  // 3. syncChanges delivers Faves/Prefs + Weather + Closures (or Clear-only!) in ONE session!
  {
    const { tx, sent, getOpens } = makeMockTransport();
    const res = await ClioTransport.prototype.syncChanges.call(tx, {
      faveOps: [{ op: 1, place: { lat: 54.99, lon: -1.60, name: "Home" } }],
      prefs: { ...DEFAULT_CAR_PREFS, bright: 75 },
      liveRoad
    });
    assert.equal(res.ok, true);
    assert.equal(getOpens(), 1);
    assert.equal(sent.length, 5);
    assert.match(sent[0], /^CLP3:F:1:/);
    assert.match(sent[1], /^CLP3:P:/);
    assert.match(sent[2], /^CLP3:W:/);
    assert.match(sent[3], /^CLP3:I:8:0:/);
    assert.match(sent[4], /^CLP3:I:0:3:/);
  }

  // 4. Closure sync state tracks additions and clears accurately across sessions
  const store = memoryStorage();
  const c1 = saveBlockedRoads(store, [{ lat: 54.97, lon: -1.61, sev: 3, radM: 250, ttlMin: 90, label: "A1" }]);
  let st = getClosuresSyncState(store, c1);
  assert.equal(st.dirty, true);
  assert.equal(st.needsClear, false);
  markBlockedRoadsSynced(store, c1);
  st = getClosuresSyncState(store, c1);
  assert.equal(st.dirty, false);
  assert.equal(closuresSignature(c1).length > 0, true);
  const cleared = saveBlockedRoads(store, []);
  st = getClosuresSyncState(store, cleared);
  assert.equal(st.dirty, true);
  assert.equal(st.needsClear, true);
  markBlockedRoadsSynced(store, cleared);
  st = getClosuresSyncState(store, cleared);
  assert.equal(st.dirty, false);
  assert.equal(st.needsClear, false);
});

test("clean ClioPlay Link UI relocates GPX out of Navigate, removes standalone road-send button, and groups Car Settings into 5 categories", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const appJs = await readFile(new URL("../app.js", import.meta.url), "utf8");
  assert.equal(html.includes('id="sendLiveRoadBtn"'), false, "standalone road-send button must be removed");
  assert.equal(appJs.includes('sendLiveRoadBtn'), false, "app.js must not bind standalone road-send button");

  const navIdx = html.indexOf('id="viewNavigate"');
  const placesIdx = html.indexOf('id="viewPlaces"');
  const carIdx = html.indexOf('id="viewCar"');
  const scenicIdx = html.indexOf('id="scenicSection"');
  assert.ok(scenicIdx > placesIdx && scenicIdx < carIdx, "GPX Scenic Drives must live inside Places, not Navigate");
  assert.ok(navIdx < placesIdx);

  for (const cat of ["display", "hud", "navigation", "history", "system"]) {
    assert.ok(html.includes(`data-cat="${cat}"`), `Car Settings accordion missing category ${cat}`);
    assert.ok(html.includes(`data-cat-badge="${cat}"`), `Car Settings accordion missing modified badge ${cat}`);
  }
});
