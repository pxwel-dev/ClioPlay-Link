import test from "node:test";
import assert from "node:assert/strict";
import { parseDestination, sanitiseAvrcpName, buildPacket } from "../parser.js";
import {
  RECENT_KEY, SAVED_KEY, RECENT_MAX, SAVED_MAX,
  storageAvailable, loadPlaces, loadRecents, mergeCarRecents, recordRecent, clearRecents, forgetRecentRouteDays,
  findSavedIndex, savePlace, removeSavedPlace
} from "../places-store.js";

function memoryStorage() {
  const map = new Map();
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: k => { map.delete(k); },
  };
}

test("parser handles DMS, cardinal coords, titled coords, geo RFC 5870, OSM directions, and Google !2d!3d", () => {
  const dms = parseDestination(`51°30'26.6"N 0°07'39.9"W`);
  assert.equal(dms.ok, true);
  assert.ok(Math.abs(dms.lat - 51.507389) < 0.0001 && Math.abs(dms.lon - -0.12775) < 0.0001);

  const cardinal = parseDestination("51.5074° N, 0.1278° W");
  assert.equal(cardinal.ok, true);
  assert.ok(Math.abs(cardinal.lat - 51.5074) < 0.0001 && Math.abs(cardinal.lon - -0.1278) < 0.0001);

  const titled = parseDestination("Office\n54.9783, -1.6178");
  assert.equal(titled.ok, true);
  assert.equal(titled.name, "Office");
  assert.equal(titled.lat, 54.9783);

  const geo = parseDestination("geo:51.5074,-0.1278;crs=wgs84;u=35?z=16&q=51.5074,-0.1278(Big+Ben)");
  assert.equal(geo.ok, true);
  assert.equal(geo.name, "Big Ben");

  const osmDir = parseDestination("https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=51.51,-0.13;51.5074,-0.1278");
  assert.equal(osmDir.ok, true);
  assert.equal(osmDir.provider, "OpenStreetMap");
  assert.equal(osmDir.lat, 51.5074);
  assert.equal(osmDir.lon, -0.1278);

  const altGoogle = parseDestination("https://www.google.co.uk/maps/place/Kareem's+Grill/data=!4m2!3m1!1s0x0!2d-1.60208!3d54.97032");
  assert.equal(altGoogle.ok, true);
  assert.equal(altGoogle.name, "Kareem's Grill");
  assert.equal(altGoogle.lat, 54.97032);
  assert.equal(altGoogle.lon, -1.60208);

  const ambiguous = parseDestination("https://www.google.com/maps/dir/A/B/data=!3d51.5!4d-0.1!3d52.0!4d-1.0");
  assert.equal(ambiguous.ok, false);
  assert.match(ambiguous.error, /more than one location/i);

  const consentLocal = parseDestination("https://consent.google.com/m?continue=https%3A%2F%2Fwww.google.de%2Fmaps%2Fplace%2FBrandenburger%2BTor%2F%4052.516275%2C13.377704%2C17z%2Fdata%3D!3d52.5162746!4d13.3777041");
  assert.equal(consentLocal.ok, true);
  assert.equal(consentLocal.name, "Brandenburger Tor");
  assert.equal(consentLocal.lat, 52.5162746);

  const appleQ = parseDestination("https://maps.apple/?q=51.5074,-0.1278&address=Westminster");
  assert.equal(appleQ.ok, true);
  assert.equal(appleQ.provider, "Apple Maps");
  assert.equal(appleQ.name, "Westminster");
});

test("sanitiseAvrcpName preserves international UTF-8 scripts and enforces 40-char / 160-byte bounds", () => {
  assert.equal(sanitiseAvrcpName("Café de Flore"), "Café de Flore");
  assert.equal(sanitiseAvrcpName("Łódź Fabryczna"), "Łódź Fabryczna");
  assert.equal(sanitiseAvrcpName("München Hauptbahnhof"), "München Hauptbahnhof");
  assert.equal(sanitiseAvrcpName("東京駅"), "東京駅");
  assert.equal(sanitiseAvrcpName("서울역"), "서울역");
  assert.equal(sanitiseAvrcpName("Москва"), "Москва");
  assert.equal(sanitiseAvrcpName("القاهرة"), "القاهرة");
  assert.equal(sanitiseAvrcpName("תל אביב"), "תל אביב");
  assert.equal(sanitiseAvrcpName("नई दिल्ली"), "नई दिल्ली");
  // Combining accent normalizes to precomposed NFC.
  assert.equal(sanitiseAvrcpName("Cafe\u0301"), "Café");
  // Control and zero-width chars are stripped and whitespace collapses.
  assert.equal(sanitiseAvrcpName("  Shell\u0007\tStation\u200B\nNorth "), "Shell Station North");
  assert.equal(sanitiseAvrcpName("   \u0000\u200B  "), "PHONE DESTINATION");
  // Clamps at 40 code points and <= 160 UTF-8 bytes without splitting surrogate pairs.
  const longEmoji = "🚗".repeat(50);
  const clamped = sanitiseAvrcpName(longEmoji);
  assert.equal([...clamped].length, 40);
  assert.equal(new TextEncoder().encode(clamped).length, 160);
  const packet = buildPacket(54.97032, -1.60208, "Łódź Café 東京", 0x1234, "S");
  assert.equal(packet.album, "CLIOPLAY-NAV");
  assert.equal(packet.artist, "Łódź Café 東京");
  assert.match(packet.title, /^CLP2:S:5497032:-160208:1234:[0-9A-F]{4}$/);
});

test("places-store handles storage probing and blocked storage gracefully", () => {
  const store = memoryStorage();
  assert.equal(storageAvailable(store), true);
  assert.equal(storageAvailable({ setItem() { throw Error("blocked"); }, removeItem() {} }), false);
  assert.deepEqual(loadPlaces({ getItem() { throw Error("blocked"); } }, SAVED_KEY, SAVED_MAX), []);
  store.setItem(SAVED_KEY, "{not json");
  assert.deepEqual(loadPlaces(store, SAVED_KEY, SAVED_MAX), []);
});

test("recent sends deduplicate, preserve stop/route action, cap at RECENT_MAX and clear", () => {
  const store = memoryStorage();
  for (let i = 0; i < RECENT_MAX + 3; i++) {
    recordRecent(store, { name: `Place ${i}`, lat: 50 + i * 0.01, lon: -1.5, action: i % 2 ? "S" : "N" }, 1000 + i);
  }
  let recents = loadPlaces(store, RECENT_KEY, RECENT_MAX);
  assert.equal(recents.length, RECENT_MAX);
  assert.equal(recents[0].name, `Place ${RECENT_MAX + 2}`);
  // Resending a nearby coordinate moves it to the top with its new name/action.
  recents = recordRecent(store, { name: "Updated Café", lat: 50.05003, lon: -1.50002, action: "S" }, 9999);
  assert.equal(recents.length, RECENT_MAX);
  assert.equal(recents[0].name, "Updated Café");
  assert.equal(recents[0].action, "S");
  assert.equal(recents.filter(p => Math.abs(p.lat - 50.05) < 0.001).length, 1);
  assert.deepEqual(clearRecents(store), []);
  assert.deepEqual(loadPlaces(store, RECENT_KEY, RECENT_MAX), []);
});

test("a QR scan preserves phone send time, action, name and routine days across reloads", () => {
  const store = memoryStorage();
  const sent = Date.UTC(2026, 11, 29, 8, 17);
  const phone = {name: "Phone stop", lat: 52.12, lon: -1.3};
  recordRecent(store, phone, sent, true);
  const [stop] = recordRecent(store, {...phone, action: "S"}, sent + 1000);
  const batch = [
    {name: "Truncated", lat: phone.lat + 0.00003, lon: phone.lon},
    {name: "Museum", lat: 52.2, lon: -1.2},
    {name: "Park", lat: 52.3, lon: -1.3}
  ];
  const first = mergeCarRecents(store, batch);
  assert.deepEqual(first[0], stop);
  assert.deepEqual(first.map(row => row.at), [sent + 1000, 0, 0]);
  assert.deepEqual(mergeCarRecents(store, batch), first);
  assert.deepEqual(loadRecents(store), first);
  // A shorter scan reorders undated entries without losing older places.
  assert.deepEqual(mergeCarRecents(store, [batch[2], batch[2]]), [stop, first[2], first[1]]);
  const next = recordRecent(store, batch[1], sent + 86400000);
  assert.deepEqual(next.map(row => row.at), [sent + 86400000, sent + 1000, 0]);
  assert.equal(next[0].name, "Museum");
  assert.equal(forgetRecentRouteDays(store).length, 3);
  clearRecents(store);
  assert.deepEqual(loadRecents(store), []);
});

test("a full car list and a full phone history do not displace one another", () => {
  const store = memoryStorage();
  const place = i => ({name: "Point " + i, lat: 50 + i / 100, lon: -1});
  for (let i = 0; i < RECENT_MAX; i++) recordRecent(store, place(i), 1000 + i);
  const sends = loadRecents(store);
  const car = Array.from({length: 10}, (_, i) => place(20 + i));
  const rows = mergeCarRecents(store, car);
  assert.deepEqual(rows.slice(0, RECENT_MAX), sends);
  assert.deepEqual(rows.slice(RECENT_MAX).map(row => row.name), car.map(row => row.name));
  recordRecent(store, place(11), 2000);
  assert.equal(loadRecents(store).length, RECENT_MAX + 10);
  assert.equal(forgetRecentRouteDays(store).length, RECENT_MAX + 10);
  assert.equal(mergeCarRecents(store, [place(40)]).length, RECENT_MAX + 10);
});

test("repair only legacy batches tied to a saved scan, once, before another scan replaces the evidence", () => {
  const store = memoryStorage();
  const scan = Date.UTC(2026, 11, 31, 22, 41);
  const older = scan - 86400000;
  const row = (i, at, extra = {}) => ({name: "Place " + i, lat: 51 + i / 100, lon: -1, at, action: "N", ...extra});
  const rows = [
    row(0, scan + 59000), row(1, scan + 12, {routeDays:[20001]}), row(2, scan + 9),
    row(3, scan + 5, {action:"S"}), row(4, older + 2), row(5, older + 2),
    row(6, older - 12345), row(7, older - 12345), row(8, older - 86400000)
  ];
  store.setItem(RECENT_KEY, JSON.stringify(rows));
  const car = {insightsSyncAt:scan, tripLog:[{syncedAt:older}, {syncedAt:older - 86400000}]};
  assert.deepEqual(loadRecents(store, {}).map(r => r.at), rows.map(r => r.at));
  const repaired = loadRecents(store, car);
  assert.deepEqual(repaired.map(r => r.at), [scan + 59000, scan + 5, older - 12345,
    older - 12345, older - 86400000, 0, 0, 0, 0]);
  assert.deepEqual(repaired.slice(-4).map(r => r.name), ["Place 1", "Place 2", "Place 4", "Place 5"]);
  assert.deepEqual(repaired.at(-4).routeDays, [20001]);
  assert.deepEqual(loadRecents(store), repaired);
  assert.deepEqual(loadRecents(store, car), repaired);
  const refreshed = mergeCarRecents(store, [rows[1], rows[2]]);
  assert.deepEqual(refreshed, repaired);
  recordRecent(store, rows[1], scan + 1);
  recordRecent(store, rows[2], scan + 2);
  assert.deepEqual(loadRecents(store, car).slice(0, 2).map(r => r.at), [scan + 2, scan + 1]);
});

test("routine evidence tracks opted-in route days without changing recent destinations", () => {
  const store = memoryStorage();
  const place = {name: "Café", lat: 54.9, lon: -1.7, action: "N"};
  const stamp = day => day * 86400000;
  assert.equal(recordRecent(store, place, stamp(100))[0].routeDays, undefined);
  recordRecent(store, place, stamp(101), true);
  recordRecent(store, place, stamp(101) + 1000, true);
  recordRecent(store, {...place,action:"S"}, stamp(102), true);
  recordRecent(store, place, stamp(103), true);
  assert.deepEqual(recordRecent(store, place, stamp(104), false)[0].routeDays, [103,101]);
  assert.deepEqual(recordRecent(store, place, stamp(135), true)[0].routeDays, [135]);
  assert.equal(forgetRecentRouteDays(store)[0].routeDays, undefined);
  assert.equal(loadPlaces(store, RECENT_KEY, RECENT_MAX)[0].name, "Café");
});

test("saved places add, update in place, remove and cap at SAVED_MAX", () => {
  const store = memoryStorage();
  let saved = savePlace(store, { name: "Home", lat: 54.9783, lon: -1.6178 });
  assert.equal(saved.length, 1);
  assert.equal(findSavedIndex(saved, 54.97834, -1.61776), 0);
  // Saving at same coordinates updates the name rather than creating a duplicate.
  saved = savePlace(store, { name: "Home (Łódź)", lat: 54.97834, lon: -1.61776 });
  assert.equal(saved.length, 1);
  assert.equal(saved[0].name, "Home (Łódź)");
  saved = removeSavedPlace(store, 0);
  assert.equal(saved.length, 0);
  for (let i = 0; i < SAVED_MAX + 4; i++) {
    saved = savePlace(store, { name: `Pin ${i}`, lat: 51 + i * 0.01, lon: -0.1 });
  }
  assert.equal(saved.length, SAVED_MAX);
});
