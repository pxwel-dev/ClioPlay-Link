import {acquirePrivateBatchedForecast, privacyCell} from './batched-weather.js';
import {correctedDriveTime} from './drive-insights.js';
import {decodeH2} from './forecast-h2.js';
import {validCoords} from './parser.js';
import {guardedWeatherFetch} from './weather-network.js';

const DAY_MS = 86400000;
const HABITUAL_KM = 20;
const HABITUAL_LIMIT = 8;

/** Use saved Home/Work and areas with evidence on three recent days. A sent
 * route and a receipt on the same day contribute just once per public area. */
export function habitualForecastAreas({saved = [], recents = [], drives = [], offsetDays = 0, now = Date.now()} = {}) {
  const areas = new Map();
  const today = Math.floor(now / DAY_MS);
  const add = (place, days, savedRole = false) => {
    if (!validCoords(place.lat, place.lon)) return;
    const point = privacyCell([place.lat, place.lon], HABITUAL_KM);
    const key = String(point);
    const area = areas.get(key) ?? {point, days: new Set(), savedRole: false};
    area.savedRole ||= savedRole;
    for (const day of days) {
      if (day <= today && day > today - 30) area.days.add(day);
    }
    areas.set(key, area);
  };
  for (const place of saved) if (place.role === 'home' || place.role === 'work') add(place, [], true);
  for (const place of recents) if (place.routeDays?.length) add(place, place.routeDays);
  for (const drive of drives) {
    const when = correctedDriveTime(drive.whenMs, offsetDays);
    if (drive.hasCoords && when !== null && when <= now) add(drive, [Math.floor(when / DAY_MS)]);
  }
  return [...areas.values()]
    .filter(area => area.savedRole || area.days.size >= 3)
    .sort((a, b) => Number(b.savedRole) - Number(a.savedRole) || b.days.size - a.days.size ||
      a.point[0] - b.point[0] || a.point[1] - b.point[1])
    .slice(0, HABITUAL_LIMIT)
    .map(area => area.point);
}

export async function refreshHabitualWeather(points, {
  transport, isAllowed = () => false, isOnlineAllowed = () => false,
  signal, now = Date.now, fetcher = guardedWeatherFetch, onProgress
} = {}) {
  const allowed = () => !signal?.aborted && isAllowed() === true && isOnlineAllowed() === true;
  if (!allowed()) return {ok: false, status: 'denied'};
  if (!points.length) return {ok: true, status: 'no-areas'};
  if (typeof transport?.confirmHabitualWeather !== 'function' || typeof transport?.sendDurableH2ForecastSnapshot !== 'function') {
    return {ok: false, status: 'unsupported'};
  }
  const grant = await transport.confirmHabitualWeather({isAllowed: allowed});
  if (!allowed()) return {ok: false, status: 'denied'};
  if (!grant.ok) return {ok: false, status: 'habitual-disabled', stage: 'permission', transferStatus: grant.status};
  const plan = await acquirePrivateBatchedForecast(points, {
    bank: 2, isHabitualAllowed: allowed, isOnlineAllowed: allowed,
    now: () => Math.floor(now() / 1000), fetcher, signal
  });
  if (!allowed() || plan.status === 'denied') return {ok: false, status: 'denied'};
  if (!decodeH2(plan.snapshot).length) return {ok: false, status: 'no-usable-forecast', plan};
  const result = await transport.sendDurableH2ForecastSnapshot(plan.snapshot, {
    habitualAllowed: allowed, isAllowed: allowed, now: () => Math.floor(now() / 1000), onProgress
  });
  if (!allowed()) return {ok: false, status: 'denied'};
  return {ok: result.ok === true, status: result.ok ? 'committed' : result.status,
    stage: result.stage, transferStatus: result.transferStatus, done: result.done, total: result.total, plan};
}
