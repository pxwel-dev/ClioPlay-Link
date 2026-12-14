/** Open-Meteo observations and hazard mapping for ClioPlay Link. */

import {privacyCell,ACTIVE_PRIVACY_KM} from './batched-weather.js';
import {distanceKm} from './adaptive-weather.js';
import {guardedWeatherFetch} from './weather-network.js';
export function currentWeatherRegion(lat,lon){return privacyCell([lat,lon],ACTIVE_PRIVACY_KM);}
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
export async function fetchOpenMeteoWeather(lat, lon, fetcher = guardedWeatherFetch, {signal,isAllowed=()=>true}={}) {
  const allowed=()=>isAllowed()===true&&!signal?.aborted;
  if (!allowed()) return null;
  const controller=new AbortController(),abort=()=>controller.abort();
  try {
    const point=currentWeatherRegion(lat,lon);
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${point[0].toFixed(2)}&longitude=${point[1].toFixed(2)}&current=temperature_2m,weather_code,wind_speed_10m,wind_gusts_10m,visibility,precipitation&forecast_days=1&temperature_unit=celsius&wind_speed_unit=kmh&precipitation_unit=mm`;
    signal?.addEventListener('abort',abort,{once:true});
    const timer=setTimeout(abort,6000);
    try {
      if(!allowed())return null;
      const res = await fetcher(url, {signal:controller.signal,cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'});
      if (!res.ok) return null;
      const data = await res.json();
      if(!allowed()||controller.signal.aborted)return null;
      if(!Number.isFinite(data?.latitude)||!Number.isFinite(data?.longitude)||distanceKm(point,[data.latitude,data.longitude])>25)return null;
      const cur=data.current;
      if(!cur||!['temperature_2m','weather_code','wind_speed_10m','wind_gusts_10m','visibility','precipitation'].every(k=>Number.isFinite(cur[k])))return null;
      return wmoToClioWeather(cur);
    }finally{clearTimeout(timer);}
  } catch {return null;} finally {signal?.removeEventListener('abort',abort);}
}

export function weatherGlyphEmoji(cond) {
  return ["☀️", "☁️", "🌫️", "🌧️", "⛈️", "❄️", "⚡", "🧊"][cond] || "☁️";
}
