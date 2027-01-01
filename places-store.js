import { intelligenceSnapshot } from "./intelligence.js";
import { validAppearance, normaliseThemeLibrary } from "./appearance.js";
import { validCoords, sanitiseAvrcpName } from "./parser.js";
import { DEFAULT_CAR_PREFS, normaliseCarPrefs } from "./protocol.js";

export const RECENT_KEY = "clp-recent-sends";
export const SAVED_KEY = "clp-saved-places";
const PRESETS_KEY = "clp-trip-presets";
export const CAR_STATE_KEY = "clp-car-state";
export const RECENT_MAX = 10;
const CAR_RECENT_MAX = 10; // QR section 0x03, separate from dated phone sends
export const SAVED_MAX = 25; // Matches ClioPlay clio040.c FAVE_MAX
const PRESETS_MAX = 12;
const SAME_PLACE_DEG = 0.00008;
const DAY_MS = 86400000;

export function samePlace(a, b) {
  return Boolean(a && b) &&
    Math.abs(a.lat - b.lat) <= SAME_PLACE_DEG &&
    Math.abs(a.lon - b.lon) <= SAME_PLACE_DEG;
}

export function storageAvailable(storage = globalThis.localStorage) {
  if (!storage) return false;
  const probe = "__clp_probe__";
  try {
    storage.setItem(probe, "1");
    storage.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}

function normaliseEntry(entry) {
  if (!entry || typeof entry !== "object") return null;
  const lat = Number(entry.lat);
  const lon = Number(entry.lon);
  if (!validCoords(lat, lon)) return null;
  const rawName = typeof entry.name === "string" ? entry.name.trim() : "";
  const name = rawName ? sanitiseAvrcpName(rawName) : "Phone destination";
  const action = entry.action === "S" ? "S" : "N";
  const at = Number.isFinite(Number(entry.at)) ? Number(entry.at) : 0;
  const out = { name, lat: Number(lat.toFixed(6)), lon: Number(lon.toFixed(6)), action, at };
  if (entry.role === "home" || entry.role === "work") out.role = entry.role;
  return out;
}

export function loadPlaces(storage, key, limit) {
  if (!storage) return [];
  try {
    const raw = storage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out = [];
    for (const item of parsed) {
      const clean = normaliseEntry(item);
      if (!clean || out.some(existing => samePlace(existing, clean))) continue;
      if (key === RECENT_KEY && item.phoneSend === true) clean.phoneSend = true;
      if (key === RECENT_KEY && Array.isArray(item.routeDays)) {
        const days = item.routeDays.slice(0, 3).filter(day => Number.isSafeInteger(day) && day >= 0);
        if (days.length) clean.routeDays = days;
      }
      out.push(clean);
      if (out.length >= limit) break;
    }
    return out;
  } catch {
    return [];
  }
}

function writePlaces(storage, key, list) {
  if (!storage) return;
  try { storage.setItem(key, JSON.stringify(list)); } catch { }
}

// Older Link builds recorded each QR destination as a phone send in a tight
// loop just after saving the scan. Only remove a date when both that batch
// and an independent sync timestamp are present. A shared minute is ambiguous.
export function loadRecents(storage, car) {
  const rows = loadPlaces(storage, RECENT_KEY, RECENT_MAX + CAR_RECENT_MAX);
  if (!car || rows.length < 2) return rows;
  const scans = [car.insightsSyncAt];
  if (Array.isArray(car.tripLog)) {
    for (const receipt of car.tripLog) scans.push(receipt?.syncedAt);
  }
  const affected = new Set();
  for (const scan of scans) {
    if (!Number.isSafeInteger(scan) || scan <= 0) continue;
    const batch = rows.filter(row => !row.phoneSend && row.action === "N" &&
      row.at >= scan && row.at - scan < 1000);
    for (const row of batch) {
      if (batch.some(other => other !== row && Math.abs(other.at - row.at) <= 250)) {
        affected.add(row);
      }
    }
  }
  if (affected.size) {
    for (const row of affected) row.at = 0;
    rows.sort((a, b) => b.at - a.at);
    writePlaces(storage, RECENT_KEY, rows);
  }
  return rows;
}

// Car recents contain only a name and coordinates. Keep their order after
// genuine sends and do not evict those sends when the car supplies a full list.
export function mergeCarRecents(storage, places) {
  const current = loadRecents(storage);
  const dated = current.filter(row => row.at);
  const undated = [];
  for (const place of places) {
    if (undated.length >= CAR_RECENT_MAX) break;
    const row = normaliseEntry({ name: place?.name, lat: place?.lat, lon: place?.lon });
    if (!row || dated.some(item => samePlace(item, row)) || undated.some(item => samePlace(item, row))) continue;
    const previous = current.find(item => samePlace(item, row));
    if (previous?.routeDays) row.routeDays = previous.routeDays;
    undated.push(row);
  }
  // The car can truncate this section to fit the QR byte budget.
  for (const row of current) {
    if (undated.length >= CAR_RECENT_MAX) break;
    if (!row.at && !undated.some(item => samePlace(item, row))) undated.push(row);
  }
  const next = [...dated, ...undated];
  writePlaces(storage, RECENT_KEY, next);
  return next;
}

export function recordRecent(storage, place, now = Date.now(), countRoutine = false) {
  const clean = normaliseEntry({ ...place, at: now });
  if (!clean) return loadRecents(storage);
  delete clean.role;
  clean.phoneSend = true;
  const current = loadRecents(storage);
  const previous = current.find(item => samePlace(item, clean));
  const today = Math.floor(now / DAY_MS);
  const days = previous?.routeDays?.filter(day => day <= today && day > today - 30) ?? [];
  if (countRoutine && clean.action === "N") days.push(today);
  if (days.length) clean.routeDays = [...new Set(days)].sort((a,b) => b-a).slice(0, 3);
  const rest = current.filter(item => item !== previous);
  const next = [clean, ...rest.filter(item => item.at).slice(0, RECENT_MAX - 1),
    ...rest.filter(item => !item.at)];
  writePlaces(storage, RECENT_KEY, next);
  return next;
}

export function forgetRecentRouteDays(storage) {
  const rows = loadRecents(storage);
  for (const row of rows) delete row.routeDays;
  writePlaces(storage, RECENT_KEY, rows);
  return rows;
}

export function clearRecents(storage) {
  if (storage) {
    try { storage.removeItem(RECENT_KEY); } catch { }
  }
  return [];
}

export function findSavedIndex(saved, lat, lon) {
  if (!validCoords(lat, lon)) return -1;
  return saved.findIndex(item => samePlace(item, { lat, lon }));
}

export function savePlace(storage, place, now = Date.now()) {
  const clean = normaliseEntry({ ...place, action: "N", at: now });
  if (!clean) return loadPlaces(storage, SAVED_KEY, SAVED_MAX);
  let current = loadPlaces(storage, SAVED_KEY, SAVED_MAX);
  if (clean.role) {
    current = current.map(item => (item.role === clean.role ? { ...item, role: undefined } : item));
  }
  const idx = findSavedIndex(current, clean.lat, clean.lon);
  let next;
  if (idx >= 0) {
    const merged = { ...current[idx], ...clean, role: clean.role || current[idx].role };
    if (!merged.role) delete merged.role;
    next = current.map((item, i) => (i === idx ? merged : item));
  } else {
    next = [clean, ...current].slice(0, SAVED_MAX);
  }
  writePlaces(storage, SAVED_KEY, next);
  return next;
}

export function setSavedPlaceRole(storage, index, role) {
  const current = loadPlaces(storage, SAVED_KEY, SAVED_MAX);
  if (index < 0 || index >= current.length) return current;
  const r = role === "home" || role === "work" ? role : "";
  const next = current.map((item, i) => {
    const copy = { ...item };
    if (r && copy.role === r && i !== index) delete copy.role;
    if (i === index) {
      if (r) copy.role = r;
      else delete copy.role;
    }
    return copy;
  });
  writePlaces(storage, SAVED_KEY, next);
  return next;
}

export function renameSavedPlace(storage, index, newName) {
  const current = loadPlaces(storage, SAVED_KEY, SAVED_MAX);
  if (index < 0 || index >= current.length) return current;
  const cleanName = sanitiseAvrcpName(String(newName || "").trim());
  if (!cleanName) return current;
  const next = current.map((item, i) => (i === index ? { ...item, name: cleanName } : item));
  writePlaces(storage, SAVED_KEY, next);
  return next;
}

export function removeSavedPlace(storage, index) {
  const current = loadPlaces(storage, SAVED_KEY, SAVED_MAX);
  if (index < 0 || index >= current.length) return current;
  const next = current.filter((_, i) => i !== index);
  writePlaces(storage, SAVED_KEY, next);
  return next;
}

export function replaceSavedPlaces(storage, list) {
  const out = [];
  for (const item of Array.isArray(list) ? list : []) {
    const clean = normaliseEntry({ ...item, action: "N" });
    if (!clean || out.some(e => samePlace(e, clean))) continue;
    out.push(clean);
    if (out.length >= SAVED_MAX) break;
  }
  writePlaces(storage, SAVED_KEY, out);
  return out;
}

/* Trip Presets */
export function loadPresets(storage) {
  if (!storage) return [];
  try {
    const raw = storage.getItem(PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(p => p && typeof p.name === "string" && Array.isArray(p.stops) && p.stops.length > 0)
      .slice(0, PRESETS_MAX)
      .map(p => ({
        id: String(p.id || p.name),
        name: sanitiseAvrcpName(p.name),
        stops: p.stops.map(normaliseEntry).filter(Boolean).slice(0, 10),
        at: Number(p.at) || 0
      }))
      .filter(p => p.stops.length > 0);
  } catch {
    return [];
  }
}

export function savePreset(storage, name, stops, now = Date.now()) {
  const cleanName = sanitiseAvrcpName(String(name || "").trim() || "Trip preset");
  const cleanStops = (Array.isArray(stops) ? stops : []).map(normaliseEntry).filter(Boolean).slice(0, 10);
  if (!cleanStops.length) return loadPresets(storage);
  const current = loadPresets(storage).filter(p => p.name.toLowerCase() !== cleanName.toLowerCase());
  const next = [{ id: `preset-${now}`, name: cleanName, stops: cleanStops, at: now }, ...current].slice(0, PRESETS_MAX);
  writePlaces(storage, PRESETS_KEY, next);
  return next;
}

export function removePreset(storage, index) {
  const current = loadPresets(storage);
  if (index < 0 || index >= current.length) return current;
  const next = current.filter((_, i) => i !== index);
  writePlaces(storage, PRESETS_KEY, next);
  return next;
}

/* Synced Car State & Pending-Sync Snapshot */
export function defaultCarState() {
  return {
    version: "",
    sentUpdateVersion: null,
    regionIso: "",
    units: 0,
    imperial: false,
    learnHistory: true,
    clockValid: false,
    mapBbox: null,
    lastSyncAt: 0,
    lastLinkAt: 0,
    carPrefs: { ...DEFAULT_CAR_PREFS },
    snapshot: null, // { prefs, favourites: [{name,lat,lon}] }
    insights: null,
    paceDetails: null,
    intelligenceBytes: null,
    coldByClass: null,
    insightsSyncAt: 0,
    dateOffsetDays: 0,
    tripLog: [],
    appearanceLibrary: []
  };
}

// Enforce the same history and weather choices on restored snapshots as
// on a new QR sync. Ordinary receipts remain independent of learning.
function redactProfile(car, weatherEnabled) {
  let changed = false;
  if (car.learnHistory === false) {
    if (car.insights?.dynamics) { delete car.insights.dynamics; changed = true; }
    if (Array.isArray(car.tripLog)) for (const trip of car.tripLog) {
      if (trip?.dynamics) { delete trip.dynamics; changed = true; }
    }
  } else if (!weatherEnabled && Array.isArray(car.insights?.dynamics?.groups) &&
             car.insights.dynamics.groups.length > 9) {
    car.insights.dynamics.groups.splice(9);
    changed = true;
  }
  return changed;
}

export function loadCarState(storage) {
  const base = defaultCarState();
  if (!storage) return base;
  try {
    const raw = storage.getItem(CAR_STATE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return base;
    const intelligenceBytes = intelligenceSnapshot(parsed.intelligenceBytes, parsed.learnHistory !== false, storage.getItem("clp-adaptive-weather-optin") !== "0");
    const coldByClass = parsed.learnHistory !== false && Array.isArray(parsed.coldByClass) && parsed.coldByClass.length === 8 ? parsed.coldByClass : null;
    if (redactProfile(parsed, storage.getItem("clp-adaptive-weather-optin") !== "0") ||
        JSON.stringify(parsed.intelligenceBytes ?? null) !== JSON.stringify(intelligenceBytes)) {
      try { storage.setItem(CAR_STATE_KEY, JSON.stringify({...parsed,intelligenceBytes,coldByClass})); } catch {}
    }
    return {
      ...base,
      ...parsed,
      intelligenceBytes,
      coldByClass,
      carPrefs: normaliseCarPrefs(parsed.carPrefs || base.carPrefs),
      appearanceLibrary: normaliseThemeLibrary(parsed.appearanceLibrary, parsed.appearanceCustom),
      snapshot: parsed.snapshot && typeof parsed.snapshot === "object"
        ? {
            prefs: parsed.snapshot.prefs ? normaliseCarPrefs(parsed.snapshot.prefs) : null,
            favourites: Array.isArray(parsed.snapshot.favourites)
              ? parsed.snapshot.favourites.map(normaliseEntry).filter(Boolean)
              : []
          }
        : null
    };
  } catch {
    return base;
  }
}

export function saveCarState(storage, state) {
  if (!storage) return state;
  try {
    const intelligenceBytes=intelligenceSnapshot(state.intelligenceBytes,state.learnHistory,storage.getItem("clp-adaptive-weather-optin")!=="0");
    const coldByClass = state.learnHistory !== false && Array.isArray(state.coldByClass) && state.coldByClass.length === 8 ? state.coldByClass : null;
    redactProfile(state, storage.getItem("clp-adaptive-weather-optin") !== "0");
    storage.setItem(CAR_STATE_KEY, JSON.stringify({...state,intelligenceBytes,coldByClass}));
  } catch { }
  return state;
}

/* 1-File JSON Backup & Restore */
export function buildBackupPayload(storage) {
  const car = loadCarState(storage);
  return {
    schema: "clioplay-link-backup-v1",
    exportedAt: new Date().toISOString(),
    savedPlaces: loadPlaces(storage, SAVED_KEY, SAVED_MAX),
    presets: loadPresets(storage),
    carPrefs: car.carPrefs,
    appearance: validAppearance(car.appearance) ? car.appearance : null,
    appearanceCustom: validAppearance(car.appearanceCustom) ? car.appearanceCustom : null,
    appearanceLibrary: normaliseThemeLibrary(car.appearanceLibrary, car.appearanceCustom)
  };
}

export function restoreBackupPayload(storage, rawText) {
  const parsed = typeof rawText === "string" ? JSON.parse(rawText) : rawText;
  if (!parsed || parsed.schema !== "clioplay-link-backup-v1") {
    throw new Error("Unsupported backup file");
  }
  const saved = Array.isArray(parsed.savedPlaces) ? replaceSavedPlaces(storage, parsed.savedPlaces) : loadPlaces(storage, SAVED_KEY, SAVED_MAX);
  let presets = loadPresets(storage);
  if (Array.isArray(parsed.presets)) {
    writePlaces(storage, PRESETS_KEY, parsed.presets.slice(0, PRESETS_MAX));
    presets = loadPresets(storage);
  }
  const carState = loadCarState(storage);
  if (parsed.carPrefs && typeof parsed.carPrefs === "object") {
    carState.carPrefs = normaliseCarPrefs(parsed.carPrefs);
  }
  if (validAppearance(parsed.appearance)) {
    carState.appearance = parsed.appearance;
    carState.appearanceBase = null;
    carState.appearanceConflict = false;
    carState.appearanceUnpairedEdit = true;
  }
  if (validAppearance(parsed.appearanceCustom) && parsed.appearanceCustom.enabled) {
    carState.appearanceCustom = parsed.appearanceCustom;
  }
  if(Array.isArray(parsed.appearanceLibrary)) carState.appearanceLibrary=normaliseThemeLibrary(parsed.appearanceLibrary);
  else if(validAppearance(parsed.appearanceCustom)&&parsed.appearanceCustom.enabled&&!carState.appearanceLibrary.length)
    carState.appearanceLibrary=normaliseThemeLibrary(null,parsed.appearanceCustom);
  saveCarState(storage, carState);
  return { savedPlaces: saved, presets, carState };
}
