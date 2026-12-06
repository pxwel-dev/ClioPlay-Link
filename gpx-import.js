/**
 * GPX / KML Scenic Drive Importer & Curvature-Weighted Simplifier (ClioPlay Link v4.0).
 * Pure zero-dependency ES module: works identically in browsers and Node.js tests.
 * - Parses GPX 1.0/1.1 (<trkpt>, <rtept>, <wpt>, <ele>, <name>) and KML (<coordinates>, <Placemark>).
 * - Simplifies arbitrarily dense tracks (10,000+ GPS breadcrumbs) down to <= 22 optimal
 *   shaping points (`via: true`) + named stops/destination (`via: false`) so ClioPlay's
 *   on-device CH router faithfully reproduces the exact scenic road corridor.
 * - Persists a Saved Scenic Drives library in localStorage.
 */

export const SCENIC_KEY = "clp-scenic-drives-v1";
export const SCENIC_MAX_SAVED = 20;
export const SCENIC_MAX_TARGETS = 22;

const DEG2RAD = Math.PI / 180;
const EARTH_R = 6371000;

export function haversineMeters(aLat, aLon, bLat, bLon) {
  const dLat = (bLat - aLat) * DEG2RAD;
  const dLon = (bLon - aLon) * DEG2RAD;
  const s1 = Math.sin(dLat / 2);
  const s2 = Math.sin(dLon / 2);
  const h = s1 * s1 + Math.cos(aLat * DEG2RAD) * Math.cos(bLat * DEG2RAD) * s2 * s2;
  return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function bearingDeg(a, b) {
  const lat1 = a.lat * DEG2RAD, lat2 = b.lat * DEG2RAD;
  const dLon = (b.lon - a.lon) * DEG2RAD;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function turnAngleDeg(a, b, c) {
  const b1 = bearingDeg(a, b), b2 = bearingDeg(b, c);
  let d = Math.abs(b2 - b1);
  if (d > 180) d = 360 - d;
  return d;
}

function perpMeters(p, a, b) {
  const cosLat = Math.cos(((a.lat + b.lat) * 0.5) * DEG2RAD);
  const ax = a.lon * cosLat, ay = a.lat;
  const bx = b.lon * cosLat, by = b.lat;
  const px = p.lon * cosLat, py = p.lat;
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = 0;
  if (len2 > 1e-18) {
    t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  }
  const projLon = a.lon + t * (b.lon - a.lon);
  const projLat = a.lat + t * (b.lat - a.lat);
  return haversineMeters(p.lat, p.lon, projLat, projLon);
}

function decodeXmlEntities(str) {
  if (!str) return "";
  return String(str)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&apos;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function extractTagText(xml, tag) {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i");
  const m = re.exec(xml);
  return m ? decodeXmlEntities(m[1]) : "";
}

function validLatLon(lat, lon) {
  return Number.isFinite(lat) && Number.isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
}

function parseGpx(text, fallbackName) {
  const track = [];
  const waypoints = [];

  const trkName = extractTagText(text, "name") || fallbackName || "Scenic drive";

  // 1. Parse named <wpt> stops
  const wptRe = /<wpt\b([^>]*)>([\s\S]*?)<\/wpt>/gi;
  let m;
  while ((m = wptRe.exec(text)) !== null) {
    const attrs = m[1], body = m[2];
    const latM = /\blat\s*=\s*["']([^"']+)["']/i.exec(attrs);
    const lonM = /\blon\s*=\s*["']([^"']+)["']/i.exec(attrs);
    if (!latM || !lonM) continue;
    const lat = Number(latM[1]), lon = Number(lonM[1]);
    if (!validLatLon(lat, lon)) continue;
    const name = extractTagText(body, "name") || "Waypoint";
    waypoints.push({ lat, lon, name });
  }

  // 2. Parse <trkpt> (preferred) or <rtept>
  const collectPts = (tag) => {
    const pts = [];
    const re = new RegExp(`<${tag}\\b([^>]*)(?:\\/>|>([\\s\\S]*?)<\\/${tag}>)`, "gi");
    let pm;
    while ((pm = re.exec(text)) !== null) {
      const attrs = pm[1], body = pm[2] || "";
      const latM = /\blat\s*=\s*["']([^"']+)["']/i.exec(attrs);
      const lonM = /\blon\s*=\s*["']([^"']+)["']/i.exec(attrs);
      if (!latM || !lonM) continue;
      const lat = Number(latM[1]), lon = Number(lonM[1]);
      if (!validLatLon(lat, lon)) continue;
      const eleStr = body ? extractTagText(body, "ele") : "";
      const ele = eleStr !== "" && Number.isFinite(Number(eleStr)) ? Number(eleStr) : null;
      const name = body ? extractTagText(body, "name") : "";
      pts.push({ lat, lon, ele, name });
    }
    return pts;
  };

  let pts = collectPts("trkpt");
  if (pts.length < 2) pts = collectPts("rtept");
  if (pts.length < 2 && waypoints.length >= 2) {
    pts = waypoints.map(w => ({ lat: w.lat, lon: w.lon, ele: null, name: w.name }));
  }
  for (const p of pts) track.push(p);

  return { name: trkName, track, waypoints };
}

function parseKml(text, fallbackName) {
  const track = [];
  const waypoints = [];
  const docName = extractTagText(text, "name") || fallbackName || "Scenic drive";

  const pmRe = /<Placemark\b[^>]*>([\s\S]*?)<\/Placemark>/gi;
  let m;
  while ((m = pmRe.exec(text)) !== null) {
    const body = m[1];
    const nm = extractTagText(body, "name");
    const coordStr = extractTagText(body, "coordinates");
    if (!coordStr) continue;
    const tuples = coordStr.split(/\s+/).filter(Boolean);
    const parsed = [];
    for (const tup of tuples) {
      const parts = tup.split(",");
      if (parts.length < 2) continue;
      const lon = Number(parts[0]), lat = Number(parts[1]);
      const ele = parts.length >= 3 && Number.isFinite(Number(parts[2])) ? Number(parts[2]) : null;
      if (validLatLon(lat, lon)) parsed.push({ lat, lon, ele, name: nm });
    }
    if (parsed.length === 1 && /<Point\b/i.test(body)) {
      waypoints.push({ lat: parsed[0].lat, lon: parsed[0].lon, name: nm || "Waypoint" });
    } else if (parsed.length >= 2) {
      for (const p of parsed) track.push(p);
    }
  }
  if (track.length < 2) {
    const coordRe = /<coordinates\b[^>]*>([\s\S]*?)<\/coordinates>/gi;
    while ((m = coordRe.exec(text)) !== null) {
      const tuples = decodeXmlEntities(m[1]).split(/\s+/).filter(Boolean);
      for (const tup of tuples) {
        const parts = tup.split(",");
        if (parts.length < 2) continue;
        const lon = Number(parts[0]), lat = Number(parts[1]);
        const ele = parts.length >= 3 && Number.isFinite(Number(parts[2])) ? Number(parts[2]) : null;
        if (validLatLon(lat, lon)) track.push({ lat, lon, ele, name: "" });
      }
    }
  }
  return { name: docName, track, waypoints };
}

export function computeTrackStats(track) {
  let distM = 0, gainM = 0, hasEle = false;
  for (let i = 1; i < track.length; i++) {
    distM += haversineMeters(track[i - 1].lat, track[i - 1].lon, track[i].lat, track[i].lon);
    if (Number.isFinite(track[i].ele) && Number.isFinite(track[i - 1].ele)) {
      hasEle = true;
      const de = track[i].ele - track[i - 1].ele;
      if (de > 1.5) gainM += de;
    }
  }
  return { distM: Math.round(distM), gainM: hasEle ? Math.round(gainM) : 0 };
}

/**
 * Parse a GPX or KML text payload into a clean scenic drive preview + simplified stops.
 */
export function parseScenicFile(text, filename = "") {
  if (typeof text !== "string" || !text.trim()) return null;
  const fallback = String(filename || "").replace(/\.(gpx|kml|xml)$/i, "").replace(/[_-]+/g, " ").trim() || "Scenic drive";
  const isKml = /<kml\b/i.test(text) || (/\.kml$/i.test(filename) && !/<gpx\b/i.test(text));
  const raw = isKml ? parseKml(text, fallback) : parseGpx(text, fallback);
  if (!raw.track || raw.track.length < 2) return null;
  const stats = computeTrackStats(raw.track);
  const stops = simplifyScenicTrack(raw.track, raw.waypoints, SCENIC_MAX_TARGETS, raw.name);
  if (stops.length < 2) return null;
  return {
    name: raw.name || fallback,
    distM: stats.distM,
    gainM: stats.gainM,
    rawPointCount: raw.track.length,
    trace: decimateTraceForMap(raw.track, 240),
    stops
  };
}

function decimateTraceForMap(track, maxPts = 240) {
  if (track.length <= maxPts) return track.map(p => ({ lat: p.lat, lon: p.lon }));
  const out = [];
  const step = (track.length - 1) / (maxPts - 1);
  for (let i = 0; i < maxPts; i++) {
    const p = track[Math.round(i * step)];
    out.push({ lat: p.lat, lon: p.lon });
  }
  return out;
}

/**
 * Curvature-Weighted Iterative Douglas-Peucker simplifier:
 * Picks up to `maxTargets` (<= 24) road-shaping points along `track`.
 * - Named <wpt> stops near the track are anchored chronologically with `via: false`.
 * - Intermediate road-shaping points get `via: true` so ClioPlay silently passes
 *   through them at full road speed without popping an "Arrived at stop" modal!
 * - The final point is always `via: false`.
 */
export function simplifyScenicTrack(track, waypoints = [], maxTargets = SCENIC_MAX_TARGETS, routeName = "Scenic drive") {
  if (!Array.isArray(track) || track.length < 2) return [];
  const cap = Math.max(2, Math.min(24, Math.floor(maxTargets)));
  const n = track.length;

  // Always keep start (index 0) and end (index n-1); map any named waypoints onto closest track index.
  const fixed = new Map();
  fixed.set(0, { name: track[0].name || `${routeName} Start`, via: true });
  fixed.set(n - 1, { name: track[n - 1].name || routeName, via: false });

  if (Array.isArray(waypoints) && waypoints.length) {
    for (const wp of waypoints) {
      if (!validLatLon(wp.lat, wp.lon)) continue;
      let bestI = 0, bestD = Infinity;
      for (let i = 0; i < n; i++) {
        const d = haversineMeters(wp.lat, wp.lon, track[i].lat, track[i].lon);
        if (d < bestD) { bestD = d; bestI = i; }
      }
      if (bestD <= 1500) {
        if (bestI === n - 1) fixed.set(bestI, { name: wp.name || routeName, via: false });
        else if (bestI > 0 && fixed.size < cap - 1) fixed.set(bestI, { name: wp.name || "Stop", via: false });
      }
    }
  }

  // Greedily add highest curvature-weighted Douglas-Peucker error vertices until `cap` reached.
  const kept = Array.from(fixed.keys()).sort((a, b) => a - b);
  const MIN_SPACING_M = 250;

  while (kept.length < cap) {
    let bestIdx = -1, bestScore = 0;
    for (let s = 0; s < kept.length - 1; s++) {
      const i0 = kept[s], i1 = kept[s + 1];
      if (i1 - i0 <= 1) continue;
      const a = track[i0], b = track[i1];
      for (let i = i0 + 1; i < i1; i++) {
        const p = track[i];
        const dPerp = perpMeters(p, a, b);
        if (dPerp < 35) continue;
        // Skip vertices too close to an already-selected anchor
        if (haversineMeters(p.lat, p.lon, a.lat, a.lon) < MIN_SPACING_M) continue;
        if (haversineMeters(p.lat, p.lon, b.lat, b.lon) < MIN_SPACING_M) continue;
        // Curvature bonus: reward sharp hairpins / turns (1.0x..2.2x)
        const prev = track[Math.max(i0, i - 1)];
        const next = track[Math.min(i1, i + 1)];
        const ang = turnAngleDeg(prev, p, next);
        const curveBoost = 1 + Math.min(1.2, (ang / 90) * 0.8);
        const score = dPerp * curveBoost;
        if (score > bestScore) {
          bestScore = score;
          bestIdx = i;
        }
      }
    }
    if (bestIdx < 0) break;
    kept.push(bestIdx);
    kept.sort((a, b) => a - b);
  }

  // Also drop point 0 if we want ClioPlay to route from live car position -> first via/point
  // Keep start point as Via 1 when user is driving to the scenic route trailhead!
  let viaNum = 1;
  return kept.map((idx, pos) => {
    const p = track[idx];
    const meta = fixed.get(idx);
    const isLast = pos === kept.length - 1;
    const via = isLast ? false : (meta ? meta.via : true);
    const name = meta?.name || p.name || (isLast ? routeName : `Via ${viaNum++}`);
    return {
      name,
      lat: Number(p.lat.toFixed(6)),
      lon: Number(p.lon.toFixed(6)),
      via
    };
  });
}

export function reverseScenicStops(stops) {
  if (!Array.isArray(stops) || stops.length < 2) return Array.isArray(stops) ? stops.slice() : [];
  const rev = stops.slice().reverse().map((s, idx, arr) => ({
    ...s,
    via: idx === arr.length - 1 ? false : (idx === 0 ? true : Boolean(s.via))
  }));
  return rev;
}

export function exportStopsToGpx(stops, name = "ClioPlay Scenic Drive") {
  const esc = s => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const pts = (Array.isArray(stops) ? stops : [])
    .filter(s => validLatLon(Number(s?.lat), Number(s?.lon)))
    .map(s => `    <rtept lat="${Number(s.lat).toFixed(6)}" lon="${Number(s.lon).toFixed(6)}"><name>${esc(s.name || "Waypoint")}</name></rtept>`)
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="ClioPlay Link">\n  <rte>\n    <name>${esc(name)}</name>\n${pts}\n  </rte>\n</gpx>\n`;
}

export function loadScenicDrives(storage) {
  if (!storage) return [];
  try {
    const raw = storage.getItem(SCENIC_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.slice(0, SCENIC_MAX_SAVED) : [];
  } catch {
    return [];
  }
}

export function saveScenicDrive(storage, drive) {
  if (!drive || !Array.isArray(drive.stops) || drive.stops.length < 2) return loadScenicDrives(storage);
  const current = loadScenicDrives(storage);
  const id = drive.id || `drv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const entry = {
    id,
    name: String(drive.name || "Scenic drive").slice(0, 64),
    distM: Math.round(Number(drive.distM) || 0),
    gainM: Math.round(Number(drive.gainM) || 0),
    stops: drive.stops.slice(0, 24).map(s => ({
      name: String(s.name || "Via").slice(0, 40),
      lat: Number(Number(s.lat).toFixed(6)),
      lon: Number(Number(s.lon).toFixed(6)),
      via: Boolean(s.via)
    })),
    savedAt: Date.now()
  };
  const next = [entry, ...current.filter(d => d.id !== id && d.name !== entry.name)].slice(0, SCENIC_MAX_SAVED);
  try { storage?.setItem(SCENIC_KEY, JSON.stringify(next)); } catch { }
  return next;
}

export function deleteScenicDrive(storage, id) {
  const next = loadScenicDrives(storage).filter(d => d.id !== id);
  try { storage?.setItem(SCENIC_KEY, JSON.stringify(next)); } catch { }
  return next;
}
