/** Open-Meteo weather and manually marked road closures for ClioPlay Link. */

import { validCoords } from "./parser.js";

export const BLOCKED_ROADS_KEY = "clp-blocked-roads-v1";
export const BLOCKED_SYNC_SIG_KEY = "clp-blocked-sync-sig-v1";
export const LIVE_INC_MAX = 8;

export const LW_COND = Object.freeze({
  CLEAR: 0, CLOUD: 1, FOG: 2, RAIN: 3, HEAVY_RAIN: 4, SNOW: 5, STORM: 6, ICE: 7
});
export const LW_HAZ = Object.freeze({
  ICE: 1, FOG: 2, HEAVY_RAIN: 4, SNOW: 8, WIND: 16, STORM: 32
});
/**
 * Map Open-Meteo current observation (WMO weather_code, temp C, wind km/h,
 * gusts km/h, visibility m, precipitation mm) into ClioPlay CLP3:W fields.
 */
export function wmoToClioWeather(cur) {
  if (!cur || typeof cur !== "object") return null;
  const code = Number(cur.weather_code ?? 0);
  const tempC = Math.round(Number(cur.temperature_2m ?? 12));
  const wind = Math.round(Math.max(Number(cur.wind_speed_10m ?? 0), Number(cur.wind_gusts_10m ?? 0) * 0.85));
  const visM = Number.isFinite(Number(cur.visibility)) ? Number(cur.visibility) : 10000;
  const visKm = Math.max(0, Math.min(50, Math.round(visM / 1000)));
  const precip = Number(cur.precipitation ?? 0);

  let cond = LW_COND.CLEAR;
  let hazMask = 0;

  if (code === 0 || code === 1) {
    cond = LW_COND.CLEAR;
  } else if (code === 2 || code === 3) {
    cond = LW_COND.CLOUD;
  } else if (code === 45 || code === 48) {
    cond = LW_COND.FOG;
    if (visM < 450 || code === 48) hazMask |= LW_HAZ.FOG;
  } else if (code === 56 || code === 57 || code === 66 || code === 67) {
    cond = LW_COND.ICE;
    hazMask |= LW_HAZ.ICE;
  } else if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    cond = LW_COND.SNOW;
    hazMask |= LW_HAZ.SNOW;
    if (tempC <= 1) hazMask |= LW_HAZ.ICE;
  } else if (code >= 95 && code <= 99) {
    cond = LW_COND.STORM;
    hazMask |= LW_HAZ.STORM | LW_HAZ.HEAVY_RAIN;
  } else if (code === 65 || code === 82 || precip >= 4.0) {
    cond = LW_COND.HEAVY_RAIN;
    hazMask |= LW_HAZ.HEAVY_RAIN;
  } else if ((code >= 51 && code <= 63) || code === 80 || code === 81 || precip >= 0.2) {
    cond = LW_COND.RAIN;
  }

  // Freezing wet road / sub-zero black-ice risk anywhere on Earth
  if (tempC <= 1 && (precip > 0 || cond === LW_COND.RAIN || cond === LW_COND.HEAVY_RAIN || cond === LW_COND.FOG)) {
    hazMask |= LW_HAZ.ICE;
    if (cond === LW_COND.RAIN) cond = LW_COND.ICE;
  }
  if (visM < 300) hazMask |= LW_HAZ.FOG;
  if (wind >= 60) hazMask |= LW_HAZ.WIND;

  const names = ["Clear", "Cloudy", "Fog", "Rain", "Heavy rain", "Snow", "Storm", "Ice"];
  return {
    cond,
    tempC: Math.max(-50, Math.min(60, tempC)),
    windKmh: Math.max(0, Math.min(250, wind)),
    visKm,
    hazMask,
    ttlMin: 60,
    summary: names[cond] || "Weather",
    fetchedAt: Date.now()
  };
}

/**
 * Globally compatible zero-key live weather via Open-Meteo (works everywhere).
 */
export async function fetchOpenMeteoWeather(lat, lon, fetcher = fetch) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&current=temperature_2m,weather_code,wind_speed_10m,wind_gusts_10m,visibility,precipitation&forecast_days=1`;
  try {
    const res = await fetcher(url, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return null;
    const data = await res.json();
    return wmoToClioWeather(data?.current);
  } catch {
    return null;
  }
}

function isManualClosure(item) {
  return item?.lat != null && item.lon != null && validCoords(Number(item.lat), Number(item.lon)) &&
    (!item.source || item.source === "manual") && (item.sev == null || Number(item.sev) === 3);
}

export function loadBlockedRoads(storage) {
  if (!storage) return [];
  try {
    const raw = storage.getItem(BLOCKED_ROADS_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    const now = Date.now();
    return arr
      .filter(x => isManualClosure(x) && (!x.expiresAt || x.expiresAt > now))
      .slice(0, LIVE_INC_MAX)
      .map(x => ({ ...x, lat: Number(x.lat), lon: Number(x.lon), sev: 3 }));
  } catch {
    return [];
  }
}

export function saveBlockedRoads(storage, items) {
  const clean = (Array.isArray(items) ? items : [])
    .filter(x => isManualClosure(x))
    .slice(0, LIVE_INC_MAX)
    .map(x => ({
      id: x.id || `inc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      lat: Number(Number(x.lat).toFixed(5)),
      lon: Number(Number(x.lon).toFixed(5)),
      sev: 3,
      radM: Math.max(50, Math.min(5000, Math.round(Number(x.radM) || 250))),
      ttlMin: Math.max(10, Math.min(360, Math.round(Number(x.ttlMin) || 60))),
      label: String(x.label || "Road closed").slice(0, 40),
      source: "manual",
      expiresAt: x.expiresAt || (Date.now() + (Number(x.ttlMin) || 60) * 60000)
    }));
  try { storage?.setItem(BLOCKED_ROADS_KEY, JSON.stringify(clean)); } catch { }
  return clean;
}

export function closuresSignature(items, now = Date.now()) {
  const active = (Array.isArray(items) ? items : [])
    .filter(x => isManualClosure(x) && (!x.expiresAt || x.expiresAt > now))
    .slice(0, LIVE_INC_MAX);
  return active
    .map(x => `${Number(x.lat).toFixed(5)},${Number(x.lon).toFixed(5)},${Math.round(Number(x.radM) || 250)},${String(x.label || "Road closed").slice(0, 40)}`)
    .sort()
    .join("|");
}

export function loadSyncedClosuresSig(storage) {
  if (!storage) return "";
  try { return String(storage.getItem(BLOCKED_SYNC_SIG_KEY) || ""); } catch { return ""; }
}

export function markBlockedRoadsSynced(storage, items, now = Date.now()) {
  const sig = closuresSignature(items, now);
  try {
    if (sig) storage?.setItem(BLOCKED_SYNC_SIG_KEY, sig);
    else storage?.removeItem(BLOCKED_SYNC_SIG_KEY);
  } catch { }
  return sig;
}

export function getClosuresSyncState(storage, items, now = Date.now()) {
  const active = (Array.isArray(items) ? items : [])
    .filter(x => isManualClosure(x) && (!x.expiresAt || x.expiresAt > now))
    .slice(0, LIVE_INC_MAX);
  const currentSig = closuresSignature(active, now);
  const syncedSig = loadSyncedClosuresSig(storage);
  const dirty = currentSig !== syncedSig;
  const needsClear = active.length === 0 && Boolean(syncedSig);
  return { active, currentSig, syncedSig, dirty, needsClear };
}

export function weatherGlyphEmoji(cond) {
  return ["☀️", "☁️", "🌫️", "🌧️", "⛈️", "❄️", "⚡", "🧊"][cond] || "☁️";
}
