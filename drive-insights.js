/* Raw GPS epochs are the identity. A calendar offset is a reversible view.
 * Never sum phone receipts into the bounded authoritative car snapshot. */
const DATE_OFFSET_LIMIT = 20000;
const DAY_MS = 86400000;
const EPOCH_2000 = Date.UTC(2000, 0, 1);
const EPOCH_2100 = Date.UTC(2100, 0, 1);
const finite = Number.isFinite;
const timed = x => finite(x) && x >= EPOCH_2000 && x < EPOCH_2100;
export function validDateOffset(days) {
  return Number.isInteger(days) && Math.abs(days) <= DATE_OFFSET_LIMIT;
}
export function correctedDriveTime(rawMs, days = 0) {
  if (!timed(rawMs) || !validDateOffset(days)) return null;
  const corrected = rawMs + days * DAY_MS;
  return timed(corrected) ? corrected : null;
}
export function correctedWeekCounts(counts, days = 0) {
  const shift = validDateOffset(days) ? ((days % 7) + 7) % 7 : 0;
  return Array.from({ length: 7 }, (_, i) => counts?.[(i - shift + 7) % 7] || 0);
}
const serial = x => Number.isInteger(x?.journeySerial) && x.journeySerial > 0 ? x.journeySerial : 0;
const coord = (a, b) => finite(a) && finite(b) && Math.abs(a) <= 90 && Math.abs(b) <= 180;
function closeCoords(aLat, aLon, bLat, bLon, metres = 150) {
  if (!coord(aLat, aLon) || !coord(bLat, bLon)) return false;
  const rad = Math.PI / 180;
  const x = Math.sin((aLat - bLat) * rad / 2) ** 2 +
    Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin((aLon - bLon) * rad / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, x)))) <= metres;
}
function rawEnd(drive) {
  if (!timed(drive.departMs) || !finite(drive.durS) || drive.durS < 0 || drive.durS >= 65535) return null;
  return drive.departMs + drive.durS * 1000;
}
function exactMetrics(a, b) { return a.distM === b.distM && a.durS === b.durS; }
/* Stable serials identify committed journeys, but serials can restart after a
 * model reset. Require corroborating raw time or exact metrics and endpoint. */
function receiptMatchScore(r, d) {
  const a = serial(r), b = serial(d), end = rawEnd(d);
  const location = r.hasCoords && closeCoords(r.endLat, r.endLon, d.lat, d.lon);
  const dt = timed(r.endMs) && timed(end) ? Math.abs(r.endMs - end) : Infinity;
  if (a && b) {
    if (a !== b || !exactMetrics(r, d)) return -1;
    // The duration field in recent drives is capped at 65535 seconds. In that
    // exceptional case preserve the receipt separately rather than guessing.
    if (dt === 0 || (!timed(r.endMs) && !timed(end) && location)) return 0;
    return -1;
  }
  // Legacy receipts used another tracker; a nearby endpoint and compatible
  // end time AND duration are necessary. No name-only or distance-only match.
  if (dt === 0 && exactMetrics(r, d) && (!r.hasCoords || location)) return 1;
  if (location && dt <= 120000 && finite(r.durS) && finite(d.durS) &&
      Math.abs(r.durS - d.durS) <= 120) return 2 + dt / 120000 + Math.abs(r.durS - d.durS) / 120;
  return -1;
}
function receiptRow(r) {
  return { name: r.name || "", lat: r.hasCoords ? r.endLat : null,
    lon: r.hasCoords ? r.endLon : null, hasCoords: Boolean(r.hasCoords) && coord(r.endLat, r.endLon),
    whenMs: timed(r.endMs) ? r.endMs : null, distM: r.distM || 0, durS: r.durS || 0,
    ...(r.dynamics ? {receipt:r} : {}),
    avgMph10: r.avgMph10 || 0, maxMph10: r.maxMph10 || 0, journeySerial: serial(r) };
}
function newestFirst(rows) {
  return rows.sort((a, b) => (b.whenMs ?? -Infinity) - (a.whenMs ?? -Infinity) ||
    (b.journeySerial || 0) - (a.journeySerial || 0));
}
/* One receipt can enrich at most one learned journey. The car's distance and
 * duration always win, even for legacy receipts calculated differently. */
export function buildDriveLists(tripLog = [], recentDrives = []) {
  const receipts = Array.isArray(tripLog) ? tripLog.filter(r => r && typeof r === "object") : [];
  const drives = Array.isArray(recentDrives) ? recentDrives.filter(d => d && typeof d === "object") : [];
  const used = new Set();
  const candidates = [];
  drives.forEach((d, di) => receipts.forEach((r, ri) => {
    const score = receiptMatchScore(r, d);
    if (score >= 0) candidates.push({ di, ri, score });
  }));
  candidates.sort((a, b) => a.score - b.score || a.di - b.di || a.ri - b.ri);
  const matched = new Map();
  for (const { di, ri } of candidates) {
    if (matched.has(di) || used.has(ri)) continue;
    matched.set(di, receipts[ri]); used.add(ri);
  }
  const recent = drives.map((d, i) => {
    const r = matched.get(i);
    // Legacy average speed was derived from a different distance; don't present
    // it as authoritative. Recalculate it from the car's metrics when matched.
    const avg = r && d.durS > 0 ? Math.round(d.distM * 22.3693629 / d.durS) : 0;
    return { name: d.name || r?.name || "", lat: d.lat, lon: d.lon,
      hasCoords: coord(d.lat, d.lon), whenMs: rawEnd(d) ?? (timed(d.departMs) ? d.departMs : null),
      distM: d.distM || 0, durS: d.durS || 0, avgMph10: avg,
      ...(r?.dynamics ? {receipt:r} : {}),
      maxMph10: r?.maxMph10 || 0, journeySerial: serial(d) };
  });
  return { recent: newestFirst(recent), receipts: newestFirst(receipts.filter((_, i) => !used.has(i)).map(receiptRow)) };
}
/* The combined display is deliberately not a new aggregate or stored history.
 * Keep the bounded car snapshot and independent phone receipts as separate inputs. */
export function buildDriveHistory(car = {}) {
  const { recent, receipts } = buildDriveLists(car?.tripLog,
    car?.insights?.journeyCount ? car.insights.recentDrives : []);
  return { drives: newestFirst([...recent, ...receipts]), receiptCount: receipts.length };
}
/* Phone-only receipt persistence. Never deduplicate different days simply
 * because they have the same destination or distance. Preserve an older
 * committed receipt over a later interim review of the same journey. */
export function upsertTripReceipt(log, receipt, now = Date.now()) {
  const prev = Array.isArray(log) ? log.filter(x => x && typeof x === "object") : [];
  if (!receipt || typeof receipt !== "object") return prev.slice(0, 30);
  const r = { ...receipt, syncedAt: now };
  const match = x => {
    const a = serial(x), b = serial(r);
    const sameEnd = timed(x.endMs) && timed(r.endMs) && x.endMs === r.endMs;
    const samePlace = x.hasCoords && r.hasCoords && closeCoords(x.endLat, x.endLon, r.endLat, r.endLon, 30);
    if (a && b && a !== b) return false;
    if (a && b && a === b && exactMetrics(x, r) && (sameEnd || (!timed(x.endMs) && !timed(r.endMs) && samePlace))) return true;
    if (sameEnd && exactMetrics(x, r) && (!x.hasCoords && !r.hasCoords || samePlace)) return true;
    // Legacy data with different trackers: a committed replacement is allowed
    // only with corroborating time, start/end coordinates and duration.
    if (Boolean(a) !== Boolean(b) && timed(x.endMs) && timed(r.endMs) &&
        Math.abs(x.endMs - r.endMs) <= 120000 && samePlace &&
        closeCoords(x.startLat, x.startLon, r.startLat, r.startLon, 150) &&
        Math.abs(x.durS - r.durS) <= 120) return true;
    // An undated receipt without stable ID is ambiguous. Suppress only a
    // byte-equivalent rescan in a short window, not a future repeat drive.
    if (!a && !b && !timed(x.endMs) && !timed(r.endMs) && finite(x.syncedAt) &&
        now >= x.syncedAt && now - x.syncedAt <= 60000) {
      return ["distM", "durS", "movingS", "avgMph10", "maxMph10", "startLat", "startLon", "endLat", "endLon", "hasCoords", "completed", "name"]
        .every(k => x[k] === r[k]);
    }
    return false;
  };
  const i = prev.findIndex(match);
  if (i < 0) return [r, ...prev].slice(0, 30);
  const old = prev[i];
  const chosen = serial(old) && !serial(r) ? { ...old, syncedAt: now } : r;
  if (!chosen.dynamics && old.dynamics && serial(old) && serial(old) === serial(chosen))
    chosen.dynamics = old.dynamics;
  return [chosen, ...prev.slice(0, i), ...prev.slice(i + 1)].slice(0, 30);
}
