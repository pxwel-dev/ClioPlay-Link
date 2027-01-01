import { LocalDiagnostics } from "./diagnostics.js";
const localDiagnostics=new LocalDiagnostics();
import { mountGuide } from "./guide.js";
import {
  packAppearance, hasAppearance, routeInks, CUSTOM_PRESET, preset, presetIndex, cloneAppearance, validAppearance,
  equalAppearance, mergeAppearance, applyAppearance, normaliseThemeLibrary
} from "./appearance.js";
import { mountAppearanceEditor } from "./appearance-editor.js";
import { parseDestination, parseShareParams, sanitiseAvrcpName, validCoords } from "./parser.js";
import { expandMapLink } from "./short-links.js";
import {
  DEFAULT_CAR_PREFS, DASH_WIDGET_BITS, DASH_NON_PHONE_MASK,
  normaliseCarPrefs, optimizeStops2Opt, formatDistance, formatDuration
} from "./protocol.js";
import {
  parseConnectQrUrl, isPointInMapBbox, computePendingSyncDelta
} from "./qr-sync.js";
import {
  SAVED_KEY, SAVED_MAX, samePlace, loadRecents, mergeCarRecents,
  storageAvailable, loadPlaces, recordRecent, clearRecents, forgetRecentRouteDays,
  findSavedIndex, savePlace, setSavedPlaceRole, renameSavedPlace, removeSavedPlace, replaceSavedPlaces,
  loadPresets, savePreset, removePreset,
  loadCarState, saveCarState, buildBackupPayload, restoreBackupPayload
} from "./places-store.js";
import {
  TRIP_MAX, loadTrip, saveTrip, clearTrip, addTripStop, moveTripStop, promoteStopToDestination, removeTripStop,
  loadParkedSpot, saveParkedSpot, clearParkedSpot
} from "./trip-store.js";
import {
  parseScenicFile, reverseScenicStops, exportStopsToGpx,
  loadScenicDrives, saveScenicDrive, deleteScenicDrive
} from "./gpx-import.js";
import { fetchOpenMeteoWeather, currentWeatherRegion, weatherGlyphEmoji, LW_HAZ } from "./weather.js";
import { mountWeatherControls, weatherText } from "./weather-controls.js";
import { habitualForecastAreas } from "./habitual-weather.js";
import { ClioTransport, mediaSupported } from "./transport.js";
import { QrScannerController } from "./qr-scanner.js";
import { ClioMiniMap } from "./mini-map.js";
import { renderTripRail } from "./trip-rail.js";
import { intelligenceSnapshot, redactIntelligenceWeather } from "./intelligence.js";
import { renderTripDynamics } from "./driving-dynamics.js";
import { renderInsights } from "./insights.js";
import { buildDriveHistory, correctedDriveTime, upsertTripReceipt, validDateOffset } from "./drive-insights.js";
import {
  LANGUAGES, LANGUAGE_LABELS, detectOsLanguage, languageForIndex,
  loadLanguage, getCurrentLanguage, t, applyTranslations
} from "./i18n.js";
import { carUpdateStatus, showUpdate, updateOffer } from "./software-update.js";
import { initReleaseNotice, compareVersions } from "./release-notice.js";

let guideController = null;

const resolverEndpoint = document.querySelector('meta[name="map-link-resolver"]')?.content.trim() || "";
const $ = id => document.getElementById(id);

const ICONS = {
  send: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2 11 13M22 2l-7 20-4-9-9-4 20-7Z"/></svg>`,
  wave: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.55a11 11 0 0 1 14.08 0M8.53 16.11a6 6 0 0 1 6.95 0M12 20h.01"/></svg>`,
  check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>`,
  bookmark: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16Z"/></svg>`,
  clock: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`,
  park: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M10 16V8h3a2.5 2.5 0 0 1 0 5h-3"/></svg>`,
  home: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 10 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><path d="M9 22V12h6v10"/></svg>`,
  work: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/></svg>`,
  plus: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg>`,
  up: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m18 15-6-6-6 6"/></svg>`,
  down: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>`,
  close: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg>`,
  trash: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2m-9 0 1 14h8l1-14"/></svg>`,
  edit: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`,
  route: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/></svg>`,
  flag: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M4 21V4"/><path d="M4 5h12l-2.5 4L16 13H4"/></svg>`
};

const canStore = storageAvailable();
const stored = (k, fb) => { try { return localStorage.getItem(k) ?? fb; } catch { return fb; } };
const remember = (k, v) => { try { localStorage.setItem(k, String(v)); } catch { } };

function nextSequence() {
  let n = (Number(stored("clp-seq", "0")) + 1) & 0xffff;
  if (!n) n = 1;
  remember("clp-seq", n);
  return n;
}

const CAR_PREF_CATEGORIES = {
  display: ["dayBright", "nightBright", "dayContrast", "nightContrast", "theme", "autoSolar", "autoLights", "dayStart", "nightStart"],
  dashboard: ["mapRight", "wideMap", "dashArrival", "glass", "dashMotion", "dashMediaStatus", "dashWidgetsOff"],
  hud: [],
  navigation: ["units", "cameras", "navChimes", "avoidMotorways", "avoidTolls", "avoidFerries", "motorwaySigns", "laneGuidance", "freeDrivingSigns", "briefSigns", "advanceWarning"],
  history: ["learnHistory", "navAutonomy", "destPred", "diversions", "navAutoDest", "navAutoTraffic", "navAutoUsual"],
  system: ["phoneCalls", "reverseKnob", "language", "tripSummary", "clockAuto", "tzMin", "fastWake", "sleepTimeout", "debug"]
};

const DASH_WIDGET_CONTROLS = [
  ["prefWidgetGps", DASH_WIDGET_BITS.gps, false],
  ["prefWidgetWeather", DASH_WIDGET_BITS.weather, false],
  ["prefWidgetQuickGo", DASH_WIDGET_BITS.quickGo, false],
  ["prefWidgetIntel", DASH_WIDGET_BITS.intel, false],
  ["prefWidgetTrip", DASH_WIDGET_BITS.trip, false],
  ["prefWidgetNearby", DASH_WIDGET_BITS.nearby, false],
  ["prefWidgetPhone", DASH_WIDGET_BITS.phone, true]
];

const initialCar = loadCarState(canStore ? localStorage : null);
const state = {
  activeTab: "navigate",
  placesSubtab: "saved",
  settingsScope: "car",
  savedPlaces: canStore ? loadPlaces(localStorage, SAVED_KEY, SAVED_MAX) : [],
  recentPlaces: canStore ? loadRecents(localStorage, initialCar) : [],
  presets: canStore ? loadPresets(localStorage) : [],
  tripStops: canStore ? loadTrip(localStorage) : [],
  parkedSpot: canStore ? loadParkedSpot(localStorage) : null,
  car: initialCar,
  sendAction: "N",
  legacySeconds: Number(stored("clp-send-seconds", "4")) || 4,
  forceLegacy: stored("clp-force-legacy", "0") === "1",
  onlineEnabled: stored("clp-online-enabled", "1") !== "0",
  appTheme: stored("clp-app-theme", "system"),
  appLang: stored("clp-app-lang", ""),
  phoneGps: null,
  gpsWatchId: null,
  passedStops: new Set(),
  currentProvider: "Destination",
  currentConfidence: "exact",
  shortDestination: null,
  activeLookup: null,
  searchLookup: null,
  sending: false,
  activeSendStopIndex: -1,
  completedSendIndices: new Set(),
  latestRelease: null,
  pendingConnectPing: false,
  overlayPins: [],
  liveWeather: null,
  liveWeatherKey: ""
};

let deferredInstall = null;
let parseTimer = null;
let searchTimer = null;
let toastTimer = null;
let sentResetTimer = null;
let miniMap = null;
let transport = null;
let adaptiveWeather = null;
let syncingToCar = false;
let syncedTripKey = null;
let syncedDestinationKey = null;
let scannedWeatherRoute=null;
let scanner = null;

function isImperial() {
  if (state.car?.carPrefs?.units === 2) return true;
  if (state.car?.carPrefs?.units === 1) return false;
  return Boolean(state.car?.imperial);
}

function resolveDarkTheme() {
  if (state.appTheme === "dark") return true;
  if (state.appTheme === "light") return false;
  return window.matchMedia?.("(prefers-color-scheme: light)")?.matches ? false : true;
}

let appearanceEditor = null;
let appearanceSending = false;
let appearanceStatus = "";
function appearancePending() {
  const { appearance, appearanceBase } = state.car;
  return validAppearance(appearance) && (validAppearance(appearanceBase)
    ? !equalAppearance(appearance, appearanceBase) : hasAppearance(appearance) || Boolean(state.car.appearanceUnpairedEdit));
}
function rememberCustomAppearance() {
  const { appearance } = state.car;
  if (validAppearance(appearance) && presetIndex(appearance) === CUSTOM_PRESET) {
    state.car.appearanceCustom = cloneAppearance(appearance);
  }
}
function renderAppearance() { appearanceEditor?.render(); }
function applyTheme() {
  const dark = resolveDarkTheme();
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  applyAppearance(document.documentElement,state.car.appearance,dark);
  const meta = $("themeColorMeta");
  if (meta) meta.content = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim() || (dark ? "#070b11" : "#e8eef5");
  miniMap?.scheduleDraw();
}

function showToast(text, duration = 2600) {
  const el = $("appToast");
  if (!el) return;
  clearTimeout(toastTimer);
  el.textContent = text;
  el.hidden = false;
  toastTimer = setTimeout(() => { el.hidden = true; }, duration);
}

function setBtStatus(cls, text) {
  const pill = $("btStatusPill");
  const label = $("btStatusText");
  if (pill) pill.className = `status-pill ${cls}`;
  if (label) label.textContent = text;
}

function vibrate(p) {
  try { navigator.vibrate?.(p); } catch { }
}

function openCarScanner() {
  if (syncingToCar || adaptiveWeather?.busy) { showToast(weatherText("aw_busy")); return; }
  return scanner.open({ triggerCarPill: true });
}

function currentCoords() {
  const la = $("latInput").value.trim(), lo = $("lonInput").value.trim();
  if (!la || !lo) return null;
  const lat = Number(la), lon = Number(lo);
  return validCoords(lat, lon) ? { lat, lon } : null;
}

function bindTabKeys(listId, buttonIds) {
  const list = $(listId);
  if (listId === "primaryTabs" && typeof window.matchMedia === "function") {
    const landscape = window.matchMedia("(orientation: landscape) and (min-width: 568px)");
    const updateOrientation = () => list.setAttribute("aria-orientation", landscape.matches ? "vertical" : "horizontal");
    updateOrientation();
    if (landscape.addEventListener) landscape.addEventListener("change", updateOrientation);
    else landscape.addListener?.(updateOrientation);
  }
  list.addEventListener("keydown", event => {
    const i = buttonIds.indexOf(event.target.id);
    if (i < 0) return;
    const rtl = document.documentElement.dir === "rtl";
    const vertical = list.getAttribute("aria-orientation") === "vertical";
    const delta = vertical
      ? (event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0)
      : (event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0);
    let next;
    if (event.key === "Home") next = 0;
    else if (event.key === "End") next = buttonIds.length - 1;
    else if (delta) next = (i + (rtl && !vertical ? -delta : delta) + buttonIds.length) % buttonIds.length;
    else return;
    event.preventDefault();
    const button = $(buttonIds[next]);
    button.click();
    button.focus();
  });
}

function switchTab(tab) {
  state.activeTab = tab;
  const map = { navigate: "viewNavigate", places: "viewPlaces", car: "viewCar", settings: "viewSettings", guide: "viewGuide" };
  const nav = { navigate: "navNavigate", places: "navPlaces", car: "navCar", settings: "navSettings", guide: "navGuide" };
  for (const k of Object.keys(map)) {
    const active = k === tab;
    $(map[k]).hidden = !active;
    $(nav[k]).classList.toggle("selected", active);
    $(nav[k]).setAttribute("aria-selected", String(active));
    $(nav[k]).tabIndex = active ? 0 : -1;
  }
  if (tab === "navigate") {
    requestAnimationFrame(() => miniMap?.resize());
  } else if (tab === "places") {
    renderPlaces();
  }
  window.scrollTo({ top: 0, behavior: "instant" });
}

/* ==================== Live Foreground-Only GPS Watch ==================== */
function startGpsWatch() {
  if (!("geolocation" in navigator) || state.gpsWatchId !== null) return;
  if (document.hidden) return;
  // Only start continuous watch automatically if a trip is active or user already granted location
  if (!state.tripStops.length && !state.phoneGps) return;
  try {
    state.gpsWatchId = navigator.geolocation.watchPosition(
      pos => {
        state.phoneGps = {
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          heading: Number.isFinite(pos.coords.heading) ? pos.coords.heading : null,
          accuracy: Number.isFinite(pos.coords.accuracy) ? Math.round(pos.coords.accuracy) : null,
          fixAt:pos.timestamp
        };
        syncMiniMap(false);
        if (state.tripStops.length) renderTrip();
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 12000 }
    );
  } catch { }
}

function stopGpsWatch() {
  if (state.gpsWatchId !== null && "geolocation" in navigator) {
    try { navigator.geolocation.clearWatch(state.gpsWatchId); } catch { }
    state.gpsWatchId = null;
  }
}

function requestOneGpsFix() {
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) {
      reject(new Error("Location unavailable"));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      pos => resolve({
        lat: pos.coords.latitude,
        lon: pos.coords.longitude,
        heading: Number.isFinite(pos.coords.heading) ? pos.coords.heading : null,
        accuracy: Number.isFinite(pos.coords.accuracy) ? Math.round(pos.coords.accuracy) : null,
        fixAt:pos.timestamp
      }),
      err => reject(new Error(err?.code === 1 ? "Location permission denied" : "Could not get GPS fix")),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 8000 }
    );
  });
}

/* ==================== Mini-Map and Weather ==================== */
function syncMiniMap(fit = false) {
  const coords = currentCoords();
  const hasMap = Boolean(coords || state.tripStops.length || state.overlayPins.length);
  $("miniMapCard").hidden = !hasMap;
  $("mapHintPill").hidden = !coords;
  if (!hasMap || !miniMap) return;
  miniMap.resize();
  miniMap.setState({
    pin: coords ? { ...coords, name: $("nameInput").value.trim(), draggable: true } : null,
    stops: state.tripStops,
    phoneGps: state.phoneGps,
    overlayPins: state.overlayPins,
    mapBbox: state.car.mapBbox,
    fit
  });
}

function freshWeatherGps(){const fix=state.phoneGps;return fix&&Number.isFinite(fix.fixAt)&&Date.now()>=fix.fixAt&&Date.now()-fix.fixAt<=300000?fix:null;}
async function ensureWeatherOriginGps({requestLocation = false} = {}) {
  const existing = freshWeatherGps();
  if (existing) return existing;
  if (!navigator.geolocation) return null;
  let canQuery = navigator.geolocation._silent === true;
  if (!canQuery && navigator.permissions?.query) {
    try {
      const p = await navigator.permissions.query({ name: "geolocation" });
      canQuery = p?.state === "granted";
    } catch { /* unsupported */ }
  }
  if (!canQuery && !requestLocation) return null;
  try {
    const fix = await Promise.race([
      requestOneGpsFix(),
      new Promise(resolve => setTimeout(() => resolve(null), requestLocation ? 10000 : 2000))
    ]);
    if (fix && Number.isFinite(fix.lat) && Number.isFinite(fix.lon)) {
      state.phoneGps = fix;
      return fix;
    }
    return null;
  } catch { return null; }
}
function weatherAnchor() {
  const c = currentCoords();
  if (c) return c;
  if (state.tripStops.length) return state.tripStops[state.tripStops.length - 1];
  if (freshWeatherGps()) return freshWeatherGps();
  return null;
}

function formatWeatherSummary(w) {
  if (!w) return "";
  const tempTxt = isImperial() ? `${Math.round(w.tempC * 9 / 5 + 32)}°F` : `${w.tempC}°C`;
  const windTxt = isImperial() ? `${Math.round(w.windKmh * 0.6214)} mph` : `${w.windKmh} km/h`;
  return `${weatherGlyphEmoji(w.cond)} ${tempTxt} · ${w.summary} · ${windTxt}`;
}

function renderWeather() {
  const w = weatherAllowed() && state.liveWeatherKey === weatherKey(weatherAnchor()) ? state.liveWeather : null;
  $("weatherCard").hidden = !w;
  if (!w) return;
  $("liveWeatherPill").textContent = formatWeatherSummary(w);
  const hazards = $("liveHazardBadges");
  hazards.replaceChildren();
  for (const [bit, key] of [
    [LW_HAZ.ICE, "live_haz_ice"], [LW_HAZ.STORM, "live_haz_storm"],
    [LW_HAZ.FOG, "live_haz_fog"], [LW_HAZ.HEAVY_RAIN, "live_haz_rain"],
    [LW_HAZ.SNOW, "live_haz_snow"], [LW_HAZ.WIND, "live_haz_wind"]
  ]) {
    if (!(w.hazMask & bit)) continue;
    const chip = document.createElement("span");
    chip.className = "live-hazard-chip";
    chip.textContent = t(key);
    hazards.append(chip);
  }
  hazards.hidden = !hazards.childElementCount;
}

let weatherRequest;
function weatherAllowed(){return state.onlineEnabled && adaptiveWeather?.enabled===true && !document.hidden;}
function stopLegacyWeather(){weatherRequest?.controller.abort();weatherRequest=null;state.liveWeather=null;state.liveWeatherKey='';renderWeather();}
function weatherKey(anchor) {
  return anchor ? currentWeatherRegion(anchor.lat,anchor.lon).join(",") : "";
}

async function refreshWeather() {
  const anchor = weatherAnchor();
  const key = weatherKey(anchor);
  if (!weatherAllowed() || !key) {
    renderWeather();
    return null;
  }
  if (state.liveWeatherKey !== key) {
    state.liveWeather = null;
    state.liveWeatherKey = key;
    renderWeather();
  }
  if (state.liveWeather && Date.now() - state.liveWeather.fetchedAt < 600000) return state.liveWeather;
  if (weatherRequest?.key === key) return weatherRequest.promise;
  weatherRequest?.controller.abort();
  const request = { key,controller:new AbortController() };
  request.promise = fetchOpenMeteoWeather(anchor.lat, anchor.lon, undefined,{signal:request.controller.signal,isAllowed:weatherAllowed}).then(weather => {
    if (weatherAllowed() && weatherRequest===request && weatherKey(weatherAnchor()) === key && weather) {
      state.liveWeatherKey = key;
      state.liveWeather = weather;
      renderWeather();
      return weather;
    }
    return null;
  }).finally(() => {
    if (weatherRequest === request) weatherRequest = null;
  });
  weatherRequest = request;
  return request.promise;
}

async function prepareWeatherForSend() {
  if (!weatherAllowed() || !weatherAnchor()) return null;
  const weather = await Promise.race([
    refreshWeather(),
    new Promise(resolve => setTimeout(() => resolve(null), 1800))
  ]);
  if(!weatherAllowed())return null;
  return weather || (state.liveWeatherKey === weatherKey(weatherAnchor()) && state.liveWeather && Date.now()-state.liveWeather.fetchedAt<600000 ? state.liveWeather : null);
}

/* ==================== Omnibox: Local + Free OSM Search + Link Parser ==================== */
function setMessage(text, tone = "") {
  const el = $("parseMessage");
  el.textContent = !tone && (text === t("prompt_idle") || text === t("prompt_idle_trip")) ? "" : text;
  el.className = `message${tone ? ` ${tone}` : ""}`;
}

function hideSearchResults() {
  $("searchResults").hidden = true;
  $("searchResults").replaceChildren();
}

function looksLikeUrlOrCoords(raw) {
  const s = raw.trim();
  if (!s) return false;
  if (/https?:\/\/|^geo:|maps\.app\.goo\.gl|goo\.gl|apple\.com|comaps\.at|waze\.com|osm\.org|openstreetmap/i.test(s)) return true;
  if (/^-?\d{1,3}(?:\.\d+)?\s*[°,\s]\s*[NSns]?\s*[,\s]\s*-?\d{1,3}(?:\.\d+)?/.test(s)) return true;
  return false;
}

function localSearchMatches(query) {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const hits = [];
  if (state.parkedSpot && state.parkedSpot.name.toLowerCase().includes(q)) {
    hits.push({ tag: t("parked_title"), name: state.parkedSpot.name, sub: `${state.parkedSpot.lat.toFixed(4)}, ${state.parkedSpot.lon.toFixed(4)}`, lat: state.parkedSpot.lat, lon: state.parkedSpot.lon });
  }
  for (const p of state.savedPlaces) {
    if (p.name.toLowerCase().includes(q) || (p.role && p.role.includes(q))) {
      hits.push({ tag: t("subtab_saved"), name: p.name, sub: `${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}`, lat: p.lat, lon: p.lon });
    }
  }
  for (const p of state.recentPlaces) {
    if (p.name.toLowerCase().includes(q) && !hits.some(h => Math.abs(h.lat - p.lat) < 0.0001 && Math.abs(h.lon - p.lon) < 0.0001)) {
      hits.push({ tag: t("subtab_recent"), name: p.name, sub: `${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}`, lat: p.lat, lon: p.lon });
    }
  }
  return hits.slice(0, 4);
}

function renderSearchResults(items) {
  const ul = $("searchResults");
  if (!items.length) {
    hideSearchResults();
    return;
  }
  ul.replaceChildren();
  for (const item of items) {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "search-result-btn";
    const tag = document.createElement("span");
    tag.className = "search-result-tag";
    tag.textContent = item.tag;
    const copy = document.createElement("span");
    copy.className = "search-result-copy";
    const st = document.createElement("strong");
    st.textContent = item.name;
    const sm = document.createElement("small");
    sm.textContent = item.sub;
    copy.append(st, sm);
    btn.append(tag, copy);
    btn.addEventListener("click", () => {
      hideSearchResults();
      loadDestination(item.lat, item.lon, item.name, item.tag, "exact");
    });
    li.appendChild(btn);
    ul.appendChild(li);
  }
  ul.hidden = false;
}

async function queryOnlinePlaces(query) {
  state.searchLookup?.abort();
  const localHits = localSearchMatches(query);
  if (localHits.length) renderSearchResults(localHits);

  if (!state.onlineEnabled || (typeof navigator !== "undefined" && navigator.onLine === false)) {
    if (!localHits.length) setMessage(t("search_offline_hint"));
    return;
  }
  if (query.trim().length < 3) return;

  const ctrl = new AbortController();
  state.searchLookup = ctrl;
  $("expandSpinner").hidden = false;
  setMessage(t("search_searching"));

  const biasLat = state.phoneGps?.lat ?? (state.car.mapBbox ? (state.car.mapBbox.minLat + state.car.mapBbox.maxLat) / 2 : null);
  const biasLon = state.phoneGps?.lon ?? (state.car.mapBbox ? (state.car.mapBbox.minLon + state.car.mapBbox.maxLon) / 2 : null);

  const results = [];
  try {
    // Photon supports interactive search suggestions.
    const params = new URLSearchParams({ q: query.trim(), limit: "6" });
    if (biasLat !== null && biasLon !== null) {
      params.set("lat", biasLat.toFixed(4));
      params.set("lon", biasLon.toFixed(4));
    }
    const r = await fetch(`https://photon.komoot.io/api/?${params}`, { signal: ctrl.signal });
    if (r.ok) {
      const data = await r.json();
      for (const feat of data.features || []) {
        const [lon, lat] = feat.geometry?.coordinates || [];
        if (!validCoords(lat, lon)) continue;
        const p = feat.properties || {};
        const name = p.name || p.street || p.city || "Place";
        const sub = [p.street, p.city || p.town || p.county, p.country].filter(Boolean).join(", ");
        results.push({ tag: "OSM", name, sub: sub || `${lat.toFixed(4)}, ${lon.toFixed(4)}`, lat, lon });
      }
    }
  } catch { }

  if (state.searchLookup === ctrl) {
    state.searchLookup = null;
    $("expandSpinner").hidden = true;
    const combined = [...localHits, ...results].slice(0, 7);
    if (combined.length) {
      renderSearchResults(combined);
      setMessage(t(state.tripStops.length ? "prompt_idle_trip" : "prompt_idle"));
    } else {
      hideSearchResults();
      setMessage(t("search_no_results"), "warning");
    }
  }
}

function resetShortLink() {
  state.activeLookup?.abort();
  state.activeLookup = null;
  state.shortDestination = null;
  $("expandSpinner").hidden = true;
  $("shortLinkActions").hidden = true;
  $("openShortLink").removeAttribute("href");
  $("expandLink").disabled = false;
}

async function resolveShortDestination() {
  if (!state.shortDestination || !resolverEndpoint || state.activeLookup) return;
  const source = state.shortDestination;
  const ctrl = new AbortController();
  state.activeLookup = ctrl;
  const timer = setTimeout(() => ctrl.abort(), 9500);
  $("expandSpinner").hidden = false;
  $("expandLink").disabled = true;
  $("shortLinkActions").hidden = true;
  try {
    const expanded = await expandMapLink(source.shortLink, resolverEndpoint, ctrl.signal);
    if (state.activeLookup !== ctrl) return;
    const parsed = parseDestination(expanded);
    if (parsed.ok) {
      resetShortLink();
      loadDestination(parsed.lat, parsed.lon, parsed.name || source.sharedName || "Phone destination", parsed.provider, parsed.confidence);
    } else {
      $("openShortLink").href = expanded;
      $("shortLinkActions").hidden = false;
      setMessage(parsed.error, "error");
    }
  } catch {
    if (state.activeLookup === ctrl) {
      $("shortLinkActions").hidden = false;
      setMessage("Could not expand short link.", "error");
    }
  } finally {
    clearTimeout(timer);
    if (state.activeLookup === ctrl) {
      state.activeLookup = null;
      $("expandSpinner").hidden = true;
      $("expandLink").disabled = false;
    }
  }
}

function handleOmniboxInput() {
  clearTimeout(parseTimer);
  clearTimeout(searchTimer);
  resetShortLink();
  const raw = $("destinationInput").value.trim();
  $("clearInputButton").hidden = !raw && !currentCoords();

  if (!raw) {
    hideSearchResults();
    clearDestination();
    setMessage(t(state.tripStops.length ? "prompt_idle_trip" : "prompt_idle"));
    return;
  }

  // Check if user pasted a ClioPlay Connect QR URL directly!
  const conn = parseConnectQrUrl(raw);
  if (conn) {
    $("destinationInput").value = "";
    applyConnectQr(conn);
    return;
  }

  // Try deterministic link/coordinate parser first
  const parsed = parseDestination(raw);
  if (parsed.ok) {
    hideSearchResults();
    loadDestination(parsed.lat, parsed.lon, parsed.name || "Phone destination", parsed.provider, parsed.confidence);
    return;
  }
  if (parsed.shortLink) {
    hideSearchResults();
    clearDestination();
    state.shortDestination = parsed;
    $("openShortLink").href = parsed.shortLink;
    $("expandLink").hidden = !resolverEndpoint;
    if (resolverEndpoint && state.onlineEnabled) {
      resolveShortDestination();
    } else {
      $("shortLinkActions").hidden = false;
      setMessage(parsed.error || "Tap Expand to resolve short link.");
    }
    return;
  }

  if (looksLikeUrlOrCoords(raw)) {
    hideSearchResults();
    clearDestination();
    setMessage(parsed.error, "error");
    return;
  }

  // Otherwise treat as a live place search!
  const localHits = localSearchMatches(raw);
  if (localHits.length) renderSearchResults(localHits);
  else hideSearchResults();
  searchTimer = setTimeout(() => queryOnlinePlaces(raw), 320);
}

/* ==================== Active Destination & Map Coverage Check ==================== */
function loadDestination(lat, lon, name, provider = "Destination", confidence = "exact") {
  syncedDestinationKey = null;
  $("latInput").value = Number(lat).toFixed(6);
  $("lonInput").value = Number(lon).toFixed(6);
  $("nameInput").value = name || "Phone destination";
  state.currentProvider = provider;
  state.currentConfidence = confidence;
  state.overlayPins = [];
  updateDestinationCard();
  syncMiniMap(true);
  setMessage(`${provider} · ${Number(lat).toFixed(5)}, ${Number(lon).toFixed(5)}`, "success");
  refreshWeather().catch(() => {});
}

function clearDestination() {
  $("latInput").value = "";
  $("lonInput").value = "";
  $("nameInput").value = "";
  $("destinationCard").hidden = true;
  $("outOfMapBanner").hidden = true;
  $("clearInputButton").hidden = !$("destinationInput").value.trim();
  updateSendDock();
  renderQuickPlaces();
  syncMiniMap(false);
}

function updateDestinationCard() {
  const coords = currentCoords();
  $("clearInputButton").hidden = !coords && !$("destinationInput").value.trim();
  if (!coords) {
    $("destinationCard").hidden = true;
    $("outOfMapBanner").hidden = true;
    updateSendDock();
    renderQuickPlaces();
    return;
  }

  const name = $("nameInput").value.trim() || "Phone destination";
  $("sourceReadout").textContent = state.currentProvider;
  $("previewName").textContent = name;
  $("previewCoords").textContent = `${coords.lat.toFixed(6)}, ${coords.lon.toFixed(6)}`;

  const badge = $("confidenceBadge");
  if (state.currentConfidence === "exact") {
    badge.textContent = "Exact";
    badge.className = "confidence-tag exact";
    badge.hidden = false;
  } else {
    badge.textContent = "Check pin";
    badge.className = "confidence-tag warn";
    badge.hidden = false;
  }

  // Pre-drive Out-of-Map Check against car's synced mapBbox!
  const inside = isPointInMapBbox(coords.lat, coords.lon, state.car.mapBbox);
  $("outOfMapBanner").hidden = inside;

  // Name counter (40 chars / 160 UTF-8 bytes)
  const cp = [...name.normalize("NFC")].length;
  const bytes = new TextEncoder().encode(name.normalize("NFC")).length;
  $("nameCounter").textContent = `${cp} / 40`;
  $("nameCounter").classList.toggle("over", cp > 40 || bytes > 160);

  // Bookmark button
  const savedIdx = findSavedIndex(state.savedPlaces, coords.lat, coords.lon);
  const saveBtn = $("savePlaceButton");
  saveBtn.hidden = !canStore;
  saveBtn.classList.toggle("saved", savedIdx >= 0);
  $("savePlaceLabel").textContent = savedIdx >= 0 ? t("btn_saved") : t("btn_save");

  // Add to trip button
  const full = state.tripStops.length >= TRIP_MAX;
  $("addToTripButton").disabled = state.sending || full;
  $("addToTripLabel").textContent = full
    ? t("btn_trip_full")
    : (state.tripStops.length ? t("btn_add_stop_n", { n: state.tripStops.length + 1 }) : t("btn_start_trip"));

  $("destinationCard").hidden = false;
  updateSendDock();
  renderQuickPlaces();
}

/* ==================== Quick Places, Trip Rail & Send Dock ==================== */
function renderQuickPlaces() {
  const hasDest = Boolean(currentCoords());
  const strip = $("quickPlacesStrip");
  const listEl = $("quickPlacesList");
  const items = [];
  if (state.parkedSpot) items.push({ kind: "parked", item: state.parkedSpot });
  const home = state.savedPlaces.find(p => p.role === "home");
  const work = state.savedPlaces.find(p => p.role === "work");
  if (home) items.push({ kind: "home", item: home });
  if (work) items.push({ kind: "work", item: work });
  for (const p of state.savedPlaces) {
    if (p === home || p === work) continue;
    items.push({ kind: "saved", item: p });
    if (items.length >= 6) break;
  }
  for (const p of state.recentPlaces) {
    if (items.length >= 6) break;
    if (findSavedIndex(state.savedPlaces, p.lat, p.lon) >= 0) continue;
    items.push({ kind: "recent", item: p });
  }
  if (hasDest || !items.length) {
    strip.hidden = true;
    return;
  }
  listEl.replaceChildren();
  for (const entry of items) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `quick-chip ${entry.kind}`;
    const icon = state.tripStops.length
      ? ICONS.plus
      : (entry.kind === "parked" ? ICONS.park : entry.kind === "home" ? ICONS.home : entry.kind === "work" ? ICONS.work : entry.kind === "saved" ? ICONS.bookmark : ICONS.clock);
    btn.innerHTML = icon;
    const span = document.createElement("span");
    span.textContent = entry.item.name;
    btn.appendChild(span);
    btn.addEventListener("click", () => {
      if (state.tripStops.length) {
        enqueueTripStop(entry.item);
      } else {
        loadDestination(entry.item.lat, entry.item.lon, entry.item.name, entry.kind === "parked" ? t("parked_title") : t("subtab_saved"));
      }
    });
    listEl.appendChild(btn);
  }
  strip.hidden = false;
}

function persistTrip() {
  if (canStore) saveTrip(localStorage, state.tripStops);
  if (!state.tripStops.length) markTripForSync();
}

function markTripForSync() {
  syncedTripKey = "";
  remember("clp-route-sync-key", syncedTripKey);
}

function enqueueTripStop(stop, { clearComposer = false } = {}) {
  if (state.tripStops.length >= TRIP_MAX) {
    showToast(t("btn_trip_full"));
    return false;
  }
  const next = addTripStop(state.tripStops, stop);
  if (next === state.tripStops) return false;
  state.tripStops = next;
  persistTrip();
  if (clearComposer) {
    $("destinationInput").value = "";
    clearDestination();
  }
  startGpsWatch();
  renderTrip();
  syncMiniMap(true);
  vibrate(10);
  return true;
}

function renderTrip() {
  const card = $("tripCard");
  if (!state.tripStops.length) {
    card.hidden = true;
    state.passedStops.clear();
    updateDestinationCard();
    updateSendDock();
    syncMiniMap(false);
    return;
  }
  card.hidden = false;
  $("tripCountPill").textContent = `${state.tripStops.length} / ${TRIP_MAX}`;
  $("optimiseTripButton").hidden = state.tripStops.length < 3 || state.sending;
  $("reverseTripButton").hidden = state.tripStops.length < 2 || state.sending;
  $("exportGpxButton").hidden = state.tripStops.length < 2 || state.sending;
  $("savePresetButton").disabled = state.sending;
  $("clearTripButton").disabled = state.sending;

  const prog = renderTripRail($("tripList"), {
    stops: state.tripStops,
    phoneGps: state.phoneGps,
    passedIndices: state.passedStops,
    sending: state.sending,
    activeSendStopIndex: state.activeSendStopIndex,
    completedSendIndices: state.completedSendIndices,
    imperial: isImperial(),
    t,
    icons: ICONS,
    onSelectStop: (_idx, stop) => {
      miniMap?.focusPoint(stop.lat, stop.lon, 15.5);
    },
    onMoveStop: (idx, delta) => {
      if (state.sending) return;
      const next = moveTripStop(state.tripStops, idx, delta);
      if (next === state.tripStops) return;
      state.tripStops = next;
      state.passedStops.clear();
      persistTrip();
      renderTrip();
      syncMiniMap(false);
      vibrate(8);
    },
    onPromoteStop: idx => {
      if (state.sending) return;
      const next = promoteStopToDestination(state.tripStops, idx);
      if (next === state.tripStops) return;
      state.tripStops = next;
      state.passedStops.clear();
      persistTrip();
      renderTrip();
      syncMiniMap(true);
      vibrate(10);
      showToast(t("set_as_destination"));
    },
    onRemoveStop: idx => {
      if (state.sending) return;
      const next = removeTripStop(state.tripStops, idx);
      if (next === state.tripStops) return;
      state.tripStops = next;
      state.passedStops.clear();
      persistTrip();
      renderTrip();
      syncMiniMap(true);
    }
  });
  state.passedStops = prog.passedIndices;
  updateSendDock();
  renderQuickPlaces();
}

function currentRoutePlan() {
  const name = $("nameInput").value.trim() || "Phone destination";
  const coords = currentCoords();
  const stops = state.tripStops.length
    ? state.tripStops.map(({lat, lon, name, via}) => ({lat, lon, name, via:Boolean(via)}))
    : null;
  if (!stops && !coords) return null;
  const action = stops ? "N" : state.sendAction;
  const key = JSON.stringify(stops ? [action, ...stops] : [action, {...coords, name}]);
  return {stops, coords, name, action, key};
}

function rememberSyncedRoute(plan) {
  if (plan.stops) {
    syncedTripKey = plan.key;
    remember("clp-route-sync-key", plan.key);
  } else {
    syncedDestinationKey = plan.key;
  }
}

function pendingRoute() {
  const plan = currentRoutePlan();
  const baseline = plan?.stops ? syncedTripKey : syncedDestinationKey;
  return plan && plan.key !== baseline ? plan : null;
}

function updateSendDock() {
  const isTrip = state.tripStops.length > 0;
  const coords = currentCoords();
  const hasPlan = Boolean(currentRoutePlan());
  $("actionSection").hidden = isTrip || !coords;
  $("sendDock").hidden = !hasPlan && !state.sending && !$("sendButton").classList.contains("sent");
  $("sendDock").classList.toggle("is-docked", hasPlan);
  const btn = $("sendButton");
  btn.classList.toggle("trip-mode", isTrip);

  // Show compact remote car controls whenever CLP3 link was seen or car has been synced
  const linked = Boolean(transport?.clp3Confirmed || state.car.lastSyncAt || state.car.lastLinkAt);
  $("remoteStrip").hidden = !linked || state.sending;

  updatePendingBadges();
  if (state.sending || btn.classList.contains("sent")) return;

  const supported = mediaSupported();

  if (isTrip) {
    btn.disabled = syncingToCar || !supported;
    $("sendLabel").textContent = t("btn_sync_to_car_clean");
    $("sendSubtext").textContent = supported && state.tripStops.length > 1
      ? t("send_trip_n", { n: state.tripStops.length }) : (supported ? "" : t("status_unsupported"));
  } else {
    btn.disabled = syncingToCar || !coords || !supported;
    $("sendLabel").textContent = t("btn_sync_to_car_clean");
    $("sendSubtext").textContent = !coords
      ? t("send_choose_first")
      : (supported ? "" : t("status_unsupported"));
  }
}

function setSendAction(action) {
  state.sendAction = action === "S" ? "S" : "N";
  const isNew = state.sendAction === "N";
  $("routeNewButton").classList.toggle("selected", isNew);
  $("addStopButton").classList.toggle("selected", !isNew);
  $("routeNewButton").setAttribute("aria-pressed", String(isNew));
  $("addStopButton").setAttribute("aria-pressed", String(!isNew));
  updatePendingBadges();
}

/* ==================== CLP3 Transmission Actions ==================== */
function showSendComplete(label, subtext) {
  const btn = $("sendButton");
  btn.classList.remove("sending");
  btn.classList.add("sent");
  $("sendProgressFill").style.width = "100%";
  $("sendIcon").innerHTML = ICONS.check;
  $("sendLabel").textContent = label;
  $("sendSubtext").textContent = subtext;
  setBtStatus("linked", t("status_sent"));
  vibrate([14, 36, 14]);
  clearTimeout(sentResetTimer);
  sentResetTimer = setTimeout(() => {
    btn.classList.remove("sent");
    $("sendProgressFill").style.width = "0%";
    $("sendIcon").innerHTML = ICONS.send;
    state.completedSendIndices.clear();
    setBtStatus(transport?.clp3Confirmed ? "linked" : "ready", transport?.clp3Confirmed ? t("status_linked") : t("status_ready"));
    renderTrip();
    updateSendDock();
  }, 2400);
}

async function sendRoute(plan, { deferComplete = false } = {}) {
  const {stops, coords, name, action} = plan;
  const isTrip = Boolean(stops);
  state.sending = true;
  state.activeSendStopIndex = -1;
  state.completedSendIndices.clear();
  clearTimeout(sentResetTimer);

  const btn = $("sendButton");
  btn.disabled = true;
  btn.classList.remove("sent");
  btn.classList.add("sending");
  $("sendIcon").innerHTML = ICONS.wave;
  $("sendProgressFill").style.width = "10%";
  $("sendLabel").textContent = t("send_sending");
  $("cancelTripButton").hidden = !isTrip;
  setBtStatus("sending", t("status_sending"));
  vibrate(12);

  try {
    const weather = state.forceLegacy ? null : prepareWeatherForSend;
    if (isTrip) {
      const res = await transport.sendTrip(stops, {
        weather,
        onStep: (stepIdx, total, stopIdx, phase) => {
          if (phase === "sending") {
            state.activeSendStopIndex = stopIdx;
            $("sendProgressFill").style.width = `${Math.round(((stepIdx + 0.35) / total) * 100)}%`;
            $("sendSubtext").textContent = `${stepIdx + 1} / ${total} · ${stops[stopIdx]?.name || ""}`;
          } else if (phase === "done") {
            state.completedSendIndices.add(stopIdx);
            $("sendProgressFill").style.width = `${Math.round(((stepIdx + 1) / total) * 100)}%`;
          }
          renderTrip();
        }
      });
      state.sending = false;
      state.activeSendStopIndex = -1;
      $("cancelTripButton").hidden = true;
      if (res.ok) {
        if (canStore) {
          const last = stops.at(-1);
          state.recentPlaces = recordRecent(localStorage, { ...last, action: "N" }, Date.now(),
            res.status === "ack" && adaptiveWeather?.habitualEnabled === true && state.car.learnHistory);
          state.car.lastLinkAt = Date.now();
          saveCarState(localStorage, state.car);
          renderPlaces();
          renderCarTab();
        }
        renderWeather();
        if (deferComplete && res.status === "ack") {
          $("sendProgressFill").style.width = "85%";
          $("sendLabel").textContent = weatherText("aw_working");
          $("sendSubtext").textContent = `${stops.length} ${t("trip_heading")}`;
          setBtStatus("sending", weatherText("aw_working"));
        } else {
          showSendComplete(t("send_confirmed"), `${stops.length} ${t("trip_heading")}`);
        }
      } else if (res.status === "nack") {
        btn.classList.remove("sending");
        $("sendIcon").innerHTML = ICONS.send;
        $("sendProgressFill").style.width = "0%";
        showToast(t("send_out_of_map"), 3600);
        setBtStatus("error", t("status_ready"));
        updateSendDock();
      } else {
        btn.classList.remove("sending");
        $("sendIcon").innerHTML = ICONS.send;
        $("sendProgressFill").style.width = "0%";
        setBtStatus("ready", t("status_ready"));
        updateSendDock();
      }
      return res;
    } else {
      const res = await transport.sendDestination(coords.lat, coords.lon, name, action, {
        weather,
        onProgress: pct => { $("sendProgressFill").style.width = `${pct.toFixed(0)}%`; }
      });
      state.sending = false;
      if (res.ok) {
        if (canStore) {
          state.recentPlaces = recordRecent(localStorage, { name, lat: coords.lat, lon: coords.lon, action }, Date.now(),
            res.status === "ack" && adaptiveWeather?.habitualEnabled === true && state.car.learnHistory);
          if (res.status === "ack") {
            state.car.lastLinkAt = Date.now();
            saveCarState(localStorage, state.car);
          }
          renderPlaces();
          renderCarTab();
        }
        renderWeather();
        if (deferComplete && res.status === "ack") {
          $("sendProgressFill").style.width = "85%";
          $("sendLabel").textContent = weatherText("aw_working");
          $("sendSubtext").textContent = t("send_confirmed_rtt", { ms: res.rttMs });
          setBtStatus("sending", weatherText("aw_working"));
        } else {
          showSendComplete(
            t("send_confirmed"),
            res.status === "ack" ? t("send_confirmed_rtt", { ms: res.rttMs }) : t("status_sent")
          );
        }
      } else if (res.status === "nack") {
        btn.classList.remove("sending");
        $("sendIcon").innerHTML = ICONS.send;
        $("sendProgressFill").style.width = "0%";
        showToast(t("send_out_of_map"), 3600);
        setBtStatus("error", t("status_ready"));
        updateSendDock();
      } else {
        btn.classList.remove("sending");
        $("sendIcon").innerHTML = ICONS.send;
        $("sendProgressFill").style.width = "0%";
        setBtStatus("ready", t("status_ready"));
        updateSendDock();
      }
      return res;
    }
  } catch (err) {
    state.sending = false;
    $("cancelTripButton").hidden = true;
    btn.classList.remove("sending");
    $("sendIcon").innerHTML = ICONS.send;
    $("sendProgressFill").style.width = "0%";
    setBtStatus("ready", t("status_ready"));
    updateSendDock();
    showToast(err?.message || "Bluetooth transfer failed");
    return {ok:false,status:"error"};
  }
}

/* ==================== Places Tab & Pending-Sync Delta ==================== */
function getDelta() {
  return computePendingSyncDelta(
    { savedPlaces: state.savedPlaces, carPrefs: state.car.carPrefs },
    state.car.snapshot
  );
}

function updatePendingBadges() {
  const delta = getDelta();
  const hasSnapshot = Boolean(state.car.snapshot);
  const pending = (hasSnapshot ? delta.totalChanges : state.savedPlaces.length)
    + Number(Boolean(pendingRoute())) + Number(Boolean(adaptiveWeather?.pending))
    + Number(appearancePending());
  const busy = syncingToCar || adaptiveWeather?.busy;
  $("syncPlacesToCarLabel").textContent = busy ? t("status_sending") : pending
    ? t("btn_sync_to_car", { n: pending }) : t("btn_sync_to_car_clean");
  $("syncPlacesToCarBtn").disabled = Boolean(busy);
  $("applyCarPrefsBtn").disabled = Boolean(busy);
  $("stickyApplyBar").hidden = !delta.prefsDirty && !adaptiveWeather?.pending && !appearancePending();
  $("resetCarPrefsBtn").hidden = !delta.prefsDirty;
  $("applyCarPrefsBtn").textContent = t("btn_sync_to_car_clean");

  const cBadge = $("carBadge");
  const updateAvail = Boolean(
    state.latestRelease && state.car.version &&
    compareVersions(state.latestRelease.version, state.car.version) > 0
  );
  if (pending) {
    cBadge.textContent = String(pending);
    cBadge.hidden = false;
  } else if (updateAvail) {
    cBadge.textContent = "!";
    cBadge.hidden = false;
  } else {
    cBadge.hidden = true;
  }
}

function renderParked() {
  const spot = state.parkedSpot;
  $("parkHereButton").hidden = !("geolocation" in navigator);
  if (!spot) {
    $("parkedTitle").textContent = t("parked_title");
    $("parkedMeta").textContent = t("parked_empty");
    $("walkBackLink").hidden = true;
    $("loadParkedButton").hidden = true;
    $("clearParkedButton").hidden = true;
    return;
  }
  $("parkedTitle").textContent = spot.name || t("parked_title");
  const distStr = state.phoneGps ? `${formatDistance(
    Math.hypot(spot.lat - state.phoneGps.lat, (spot.lon - state.phoneGps.lon) * Math.cos(spot.lat * Math.PI / 180)) * 111320,
    isImperial()
  )} · ` : "";
  const when = spot.at ? new Date(spot.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
  $("parkedMeta").textContent = `${distStr}${when} · ${spot.lat.toFixed(5)}, ${spot.lon.toFixed(5)}`;
  // Walking directions back to the parked car in OS default map app
  const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent);
  $("walkBackLink").href = isIos
    ? `https://maps.apple.com/?daddr=${spot.lat},${spot.lon}&dirflg=w`
    : `https://www.google.com/maps/dir/?api=1&destination=${spot.lat},${spot.lon}&travelmode=walking`;
  $("walkBackLink").hidden = false;
  $("loadParkedButton").hidden = false;
  $("clearParkedButton").hidden = false;
}

function renderPlaces() {
  renderParked();
  const delta = getDelta();
  const hasSnapshot = Boolean(state.car.snapshot);

  // Pinned Home & Work
  const home = state.savedPlaces.find(p => p.role === "home");
  const work = state.savedPlaces.find(p => p.role === "work");
  $("pinnedHomeSub").textContent = home ? home.name : t("pin_set_hint");
  $("pinnedWorkSub").textContent = work ? work.name : t("pin_set_hint");

  // Sub-tabs
  const scenicCount = canStore ? loadScenicDrives(localStorage).length : 0;
  const driveHistory = buildDriveHistory(state.car);
  const dateOffsetDays = validDateOffset(state.car.dateOffsetDays) ? state.car.dateOffsetDays : 0;
  const imperial = isImperial();
  const formatSpeed = mph10 => {
    if (!Number.isFinite(mph10) || mph10 <= 0) return "";
    return imperial ? `${Math.round(mph10 / 10)} mph` : `${Math.round((mph10 * 1.60934) / 10)} km/h`;
  };
  const unifiedRecents = [];
  for (const drv of driveHistory.drives) {
    const corrected = correctedDriveTime(drv.whenMs, dateOffsetDays);
    const when = corrected !== null
      ? new Date(corrected).toLocaleString([], { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
      : "";
    const avg = formatSpeed(drv.avgMph10);
    const top = formatSpeed(drv.maxMph10);
    const spd = avg ? (top ? `${avg} · max ${top}` : avg) : "";
    unifiedRecents.push({
      name: drv.name || (drv.hasCoords ? `${drv.lat.toFixed(4)}, ${drv.lon.toFixed(4)}` : t("subtab_recent")),
      lat: drv.lat,
      lon: drv.lon,
      hasCoords: Boolean(drv.hasCoords), receipt: drv.receipt, when,
      meta: [when, formatDistance(drv.distM, imperial), formatDuration(drv.durS), spd].filter(Boolean).join(" · "),
      sortMs: corrected ?? drv.whenMs ?? 0
    });
  }
  for (const r of state.recentPlaces) {
    const dup = unifiedRecents.find(item =>
      item.hasCoords && samePlace(item, r) &&
      (!r.at || (item.sortMs && Math.abs(item.sortMs - r.at) <= 900000))
    );
    if (dup) {
      if (!dup.name && r.name) dup.name = r.name;
      continue;
    }
    const when = r.at
      ? new Date(r.at).toLocaleString([], { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
      : "";
    unifiedRecents.push({
      name: r.name,
      lat: r.lat,
      lon: r.lon,
      hasCoords: true,
      meta: [when, `${r.lat.toFixed(5)}, ${r.lon.toFixed(5)}`].filter(Boolean).join(" · "),
      sortMs: r.at || 0
    });
  }
  unifiedRecents.sort((a, b) => (b.sortMs || 0) - (a.sortMs || 0));

  const tabs = [
    ["saved", $("savedTabButton"), state.savedPlaces.length],
    ["recent", $("recentTabButton"), unifiedRecents.length],
    ["presets", $("presetsTabButton"), state.presets.length + scenicCount]
  ];
  for (const [k, btn, cnt] of tabs) {
    const active = state.placesSubtab === k;
    btn.classList.toggle("selected", active);
    btn.setAttribute("aria-selected", String(active));
    btn.tabIndex = active ? 0 : -1;
    const base = t(`subtab_${k}`);
    btn.textContent = cnt ? `${base} (${cnt})` : base;
  }
  $("clearRecentsButton").hidden = state.placesSubtab !== "recent" || !state.recentPlaces.length;
  $("recentRoutesToolbar").hidden = $("clearRecentsButton").hidden;
  $("scenicSection").hidden = state.placesSubtab !== "presets";

  const ul = $("placesList");
  const emptyEl = $("placesEmpty");
  ul.replaceChildren();

  if (state.placesSubtab === "presets") {
    if (!state.presets.length) {
      emptyEl.hidden = scenicCount > 0;
      $("placesEmptyTitle").textContent = t("empty_presets");
      $("placesEmptyText").textContent = "";
      updatePendingBadges();
      return;
    }
    emptyEl.hidden = true;
    state.presets.forEach((preset, idx) => {
      const li = document.createElement("li");
      li.className = "place-row";
      const loadBtn = document.createElement("button");
      loadBtn.type = "button";
      loadBtn.className = "place-load";
      loadBtn.innerHTML = `<span class="place-avatar">${ICONS.route}</span>`;
      const txt = document.createElement("span");
      txt.className = "place-text";
      const strong = document.createElement("strong");
      strong.textContent = preset.name;
      const small = document.createElement("small");
      small.textContent = preset.stops.map(s => s.name).join(" → ");
      txt.append(strong, small);
      loadBtn.appendChild(txt);
      loadBtn.addEventListener("click", () => {
        state.tripStops = preset.stops.map(s => ({ ...s }));
        markTripForSync();
        persistTrip();
        startGpsWatch();
        renderTrip();
        syncMiniMap(true);
        switchTab("navigate");
        showToast(preset.name);
      });
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "place-icon-btn danger";
      delBtn.innerHTML = ICONS.trash;
      delBtn.addEventListener("click", () => {
        state.presets = removePreset(localStorage, idx);
        renderPlaces();
      });
      li.append(loadBtn, delBtn);
      ul.appendChild(li);
    });
    updatePendingBadges();
    return;
  }

  const isSaved = state.placesSubtab === "saved";
  const list = isSaved ? state.savedPlaces : unifiedRecents;
  if (!list.length) {
    emptyEl.hidden = false;
    $("placesEmptyTitle").textContent = isSaved ? t("empty_saved") : t("empty_recent");
    $("placesEmptyText").textContent = "";
    updatePendingBadges();
    return;
  }
  emptyEl.hidden = true;

  list.forEach((item, idx) => {
    const li = document.createElement("li");
    li.className = "place-row";
    const hasCoords = isSaved ? true : Boolean(item.hasCoords);

    const loadBtn = document.createElement("button");
    loadBtn.type = "button";
    loadBtn.className = "place-load";
    const av = document.createElement("span");
    av.className = `place-avatar${isSaved ? "" : " recent"}`;
    av.innerHTML = item.role === "home" ? ICONS.home : item.role === "work" ? ICONS.work : (isSaved ? ICONS.bookmark : ICONS.clock);

    const txt = document.createElement("span");
    txt.className = "place-text";
    const titleLine = document.createElement("span");
    titleLine.className = "place-title-line";
    const strong = document.createElement("strong");
    strong.textContent = item.name;
    titleLine.appendChild(strong);
    if (isSaved && hasSnapshot && !delta.isPlaceSynced(item)) {
      const badge = document.createElement("span");
      badge.className = "phone-only-dot";
      badge.textContent = t("badge_phone_only");
      titleLine.appendChild(badge);
    }
    const small = document.createElement("small");
    small.textContent = isSaved ? `${item.lat.toFixed(5)}, ${item.lon.toFixed(5)}` : item.meta;
    txt.append(titleLine, small);
    if (!isSaved && item.receipt?.dynamics && state.car.learnHistory) {
      li.append(renderTripDynamics(item.receipt, state.car.tripLog, imperial, t, item.name, item.when));
    } else loadBtn.append(av);
    loadBtn.append(txt);
    if (hasCoords) {
      loadBtn.addEventListener("click", () => {
        loadDestination(item.lat, item.lon, item.name, isSaved ? t("subtab_saved") : t("subtab_recent"));
        switchTab("navigate");
      });
    } else {
      loadBtn.disabled = true;
    }

    const acts = document.createElement("div");
    acts.className = "place-actions";

    if (hasCoords) {
      const addTripBtn = document.createElement("button");
      addTripBtn.type = "button";
      addTripBtn.className = "place-icon-btn";
      addTripBtn.innerHTML = ICONS.plus;
      addTripBtn.title = t("action_add_stop");
      addTripBtn.addEventListener("click", () => {
        enqueueTripStop(item);
        showToast(item.name);
      });
      acts.appendChild(addTripBtn);
    }

    if (isSaved) {
      const renameBtn = document.createElement("button");
      renameBtn.type = "button";
      renameBtn.className = "place-icon-btn";
      renameBtn.innerHTML = ICONS.edit;
      renameBtn.addEventListener("click", () => {
        const next = prompt(t("label_car_name"), item.name);
        if (next && next.trim()) {
          state.savedPlaces = renameSavedPlace(localStorage, idx, next.trim());
          renderPlaces();
          renderCarTab();
        }
      });
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "place-icon-btn danger";
      delBtn.innerHTML = ICONS.trash;
      delBtn.addEventListener("click", () => {
        state.savedPlaces = removeSavedPlace(localStorage, idx);
        updateDestinationCard();
        renderPlaces();
        renderCarTab();
      });
      acts.append(renameBtn, delBtn);
    } else if (hasCoords) {
      const savedIdx = findSavedIndex(state.savedPlaces, item.lat, item.lon);
      const saveBtn = document.createElement("button");
      saveBtn.type = "button";
      saveBtn.className = `place-icon-btn${savedIdx >= 0 ? " saved" : ""}`;
      saveBtn.innerHTML = ICONS.bookmark;
      saveBtn.addEventListener("click", () => {
        const i = findSavedIndex(state.savedPlaces, item.lat, item.lon);
        state.savedPlaces = i >= 0
          ? removeSavedPlace(localStorage, i)
          : savePlace(localStorage, item);
        renderPlaces();
        renderCarTab();
      });
      acts.appendChild(saveBtn);
    }

    li.append(loadBtn, acts);
    ul.appendChild(li);
  });

  updatePendingBadges();
  renderQuickPlaces();
}

/* ==================== Car overview and Settings ==================== */
function minsToTimeInput(mins) {
  const m = Math.max(0, Math.min(1439, Math.round(Number(mins) || 0)));
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}
function timeInputToMins(str, fallback) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(str || ""));
  if (!m) return fallback;
  const h = Number(m[1]), mn = Number(m[2]);
  return (h >= 0 && h < 24 && mn >= 0 && mn < 60) ? (h * 60 + mn) : fallback;
}

function formatTzOffset(mins) {
  if (!mins) return "UTC±00:00";
  const sign = mins > 0 ? "+" : "-";
  const abs = Math.abs(mins);
  const h = String(Math.floor(abs / 60)).padStart(2, "0");
  const m = String(abs % 60).padStart(2, "0");
  return `UTC${sign}${h}:${m}`;
}

function populateTzOffsetSelect() {
  const sel = $("prefTzOffset");
  if (!sel) return;
  sel.replaceChildren();
  for (let mins = -720; mins <= 840; mins += 30) {
    const opt = document.createElement("option");
    opt.value = String(mins);
    opt.textContent = formatTzOffset(mins);
    sel.appendChild(opt);
  }
}

function ensureSelectOption(sel, value, label) {
  if (!sel) return;
  const s = String(value);
  if ([...sel.options].some(o => o.value === s)) return;
  const opt = document.createElement("option");
  opt.value = s;
  opt.textContent = label;
  sel.appendChild(opt);
}

function populateLanguageSelects() {
  for (const id of ["prefLanguage", "appLanguageSelect"]) {
    const sel = $(id);
    if (!sel) continue;
    sel.replaceChildren();
    LANGUAGES.forEach((code, idx) => {
      const opt = document.createElement("option");
      opt.value = id === "prefLanguage" ? String(idx) : code;
      opt.textContent = LANGUAGE_LABELS[code] || code;
      sel.appendChild(opt);
    });
  }
}

function switchSettingsScope(scope) {
  state.settingsScope = scope;
  for (const [key, suffix] of [["car", "Car"], ["phone", "Phone"]]) {
    const selected = scope === key;
    const tab = $(`settingsTab${suffix}`);
    tab.classList.toggle("selected", selected);
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
    $(`settingsPanel${suffix}`).hidden = !selected;
  }
}

function renderCarTab() {
  const car = state.car;
  const p = normaliseCarPrefs(car.carPrefs);
  const delta = getDelta();
  renderAppearance();

  // 1. Hero card
  const update = $("carSoftwareUpdate");
  const offer = car.version && state.latestRelease && compareVersions(state.latestRelease.version,car.version)>0
    ? updateOffer(state.latestRelease,car) : null;
  update.hidden = !offer || !mediaSupported() || !window.AudioContext;
  update.onclick = offer ? () => showUpdate(offer, transport, version => {
    state.car.sentUpdateVersion = version;
    saveCarState(localStorage, state.car);
    renderCarTab();
  }) : null;
  const badge = $("carVersionBadge");
  if (car.version) {
    const parts = [`v${car.version}`];
    if (car.regionIso) parts.push(car.regionIso);
    parts.push(isImperial() ? "mi" : "km");
    if (car.lastSyncAt) {
      parts.push(new Date(car.lastSyncAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
    }
    const status = carUpdateStatus(car, state.latestRelease, compareVersions);
    if (status?.state === "sent") parts.push("Restart car, then Sync from Car");
    $("carHeroSubtitle").textContent = parts.join(" · ");

    badge.hidden = false;
    if (status?.state === "sent") {
      badge.className = "value-pill";
      badge.textContent = `Sent v${status.version}`;
    } else if (status?.state === "available") {
      badge.className = "value-pill warn";
      badge.textContent = t("update_available", { ver: status.version });
    } else {
      badge.className = "value-pill ok";
      badge.textContent = t("up_to_date");
    }
  } else {
    $("carHeroSubtitle").textContent = t("car_not_synced");
    badge.hidden = true;
  }

  const strip = $("carSyncStatusStrip");
  strip.hidden = !car.snapshot || delta.totalChanges === 0;
  if (!strip.hidden) $("carSyncStatusText").textContent = t("car_pending_changes", { n: delta.totalChanges });

  // 2. Driving Insights (recent journeys live in Places > Recent).
  renderInsights($("insightsContainer"), car.insights, {
    imperial: isImperial(),
    intelligenceBytes: intelligenceSnapshot(car.intelligenceBytes, car.learnHistory, adaptiveWeather?.enabled === true),
    coldByClass: car.learnHistory ? car.coldByClass : null,
    learnHistory: car.learnHistory,
    dateOffsetDays: validDateOffset(car.dateOffsetDays) ? car.dateOffsetDays : 0,
    t,
    onPickPoint: pt => {
      if (pt.kind === "hotspots") {
        state.overlayPins = pt.points;
        switchTab("navigate");
        syncMiniMap(true);
        return;
      }
      state.overlayPins = [{ lat: pt.lat, lon: pt.lon, label: pt.name, kind: pt.kind }];
      loadDestination(pt.lat, pt.lon, pt.name, t("insights_heading"));
      switchTab("navigate");
    }
  });

  // 3. Categorised Car Settings Controls
  $("prefDayBright").value = String(p.dayBright);
  $("prefDayBrightVal").textContent = `${p.dayBright}%`;
  $("prefNightBright").value = String(p.nightBright);
  $("prefNightBrightVal").textContent = `${p.nightBright}%`;
  $("prefDayContrast").value = String(p.dayContrast);
  $("prefDayContrastVal").textContent = `${p.dayContrast}%`;
  $("prefNightContrast").value = String(p.nightContrast);
  $("prefNightContrastVal").textContent = `${p.nightContrast}%`;
  $("prefTheme").value = String(p.theme);
  $("prefDayStart").value = minsToTimeInput(p.dayStart);
  $("prefNightStart").value = minsToTimeInput(p.nightStart);
  $("prefUnits").value = String(p.units);
  $("prefCameras").value = String(p.cameras);
  $("prefNavChimes").value = String(p.navChimes);
  $("prefLanguage").value = String(p.language);
  $("prefClockAuto").setAttribute("aria-checked", String(p.clockAuto));
  ensureSelectOption($("prefTzOffset"), p.tzMin, formatTzOffset(p.tzMin));
  $("prefTzOffset").value = String(p.tzMin);
  $("prefFastWake").setAttribute("aria-checked", String(p.fastWake));
  ensureSelectOption($("prefSleepTimeout"), p.sleepTimeout, `${p.sleepTimeout}m`);
  $("prefSleepTimeout").value = String(p.sleepTimeout);
  $("prefMapRight").value = p.mapRight ? "1" : "0";
  $("prefWideMap").value = p.wideMap ? "1" : "0";
  $("prefDashArrival").value = p.dashArrival ? "1" : "0";
  $("prefGlass").value = String(p.glass);
  $("prefDashMotion").value = String(p.dashMotion);
  $("prefDashMediaStatus").value = p.dashMediaStatus ? "1" : "0";
  for (const [id, bit] of DASH_WIDGET_CONTROLS) {
    $(id).setAttribute("aria-checked", String((p.dashWidgetsOff & bit) === 0));
  }
  $("prefMotorwaySigns").setAttribute("aria-checked", String(p.motorwaySigns));
  $("prefFreeDrivingSigns").setAttribute("aria-checked", String(p.freeDrivingSigns));
  $("prefBriefSigns").value = p.briefSigns ? "1" : "0";
  $("prefAdvanceWarning").value = String(p.advanceWarning);
  $("prefPhoneCalls").setAttribute("aria-checked", String(p.phoneCalls));
  $("prefReverseKnob").setAttribute("aria-checked", String(p.reverseKnob));
  $("prefLearnHistory").setAttribute("aria-checked", String(p.learnHistory));
  $("prefNavAutonomy").value = String(p.navAutonomy);
  $("prefDestPred").setAttribute("aria-checked", String(p.destPred));
  $("prefDiversions").setAttribute("aria-checked", String(p.diversions));
  $("prefNavAutoDest").setAttribute("aria-checked", String(p.navAutoDest));
  $("prefNavAutoTraffic").setAttribute("aria-checked", String(p.navAutoTraffic));
  $("prefNavAutoUsual").setAttribute("aria-checked", String(p.navAutoUsual));
  $("prefAutoSolar").setAttribute("aria-checked", String(p.autoSolar));
  $("prefAutoLights").setAttribute("aria-checked", String(p.autoLights));
  $("prefAvoidMotorways").setAttribute("aria-checked", String(p.avoidMotorways));
  $("prefAvoidTolls").setAttribute("aria-checked", String(p.avoidTolls));
  $("prefAvoidFerries").setAttribute("aria-checked", String(p.avoidFerries));
  $("prefLaneGuidance").setAttribute("aria-checked", String(p.laneGuidance));
  $("prefTripSummary").setAttribute("aria-checked", String(p.tripSummary));
  $("prefDebug").setAttribute("aria-checked", String(p.debug));

  // Mark pending preferences and dim controls currently overridden by automatic modes.
  const changedSet = new Set(delta.changedPrefKeys);
  const manualScheduleInactive = p.theme !== 2 || p.autoSolar;
  for (const row of document.querySelectorAll("[data-pref-key]")) {
    const key = row.dataset.prefKey;
    row.classList.toggle("modified", changedSet.has(key));
    if (key === "dayStart" || key === "nightStart") {
      row.classList.toggle("is-dimmed", manualScheduleInactive);
    } else if (key === "tzMin") {
      row.classList.toggle("is-dimmed", p.clockAuto);
    } else if (key === "sleepTimeout") {
      row.classList.toggle("is-dimmed", !p.fastWake);
    }
  }

  // Show pending changes beside each head-unit settings category.
  for (const [cat, keys] of Object.entries(CAR_PREF_CATEGORIES)) {
    const cnt = keys.filter(k => changedSet.has(k)).length + (cat === "hud" && appearancePending() ? 1 : 0);
    const catBadge = document.querySelector(`[data-cat-badge="${cat}"]`);
    if (catBadge) {
      catBadge.textContent = String(cnt);
      catBadge.hidden = cnt === 0;
    }
  }

  // 4. App Preferences
  $("appThemeSelect").value = state.appTheme;
  $("appLanguageSelect").value = getCurrentLanguage();
  $("onlineFeaturesToggle").setAttribute("aria-checked", String(state.onlineEnabled));
  $("forceLegacyToggle").setAttribute("aria-checked", String(state.forceLegacy));
  for (const b of $("durationPills").querySelectorAll("[data-duration]")) {
    b.classList.toggle("selected", Number(b.dataset.duration) === state.legacySeconds);
  }

  switchSettingsScope(state.settingsScope);
  updatePendingBadges();
}

function updateCarPref(key, value) {
  const patch = key === "dayBright" ? { dayBright: value, bright: value } : { [key]: value };
  state.car.carPrefs = normaliseCarPrefs({ ...state.car.carPrefs, ...patch });
  // Ensure snapshot exists so user sees sticky Apply bar even before first car QR sync!
  if (!state.car.snapshot) {
    state.car.snapshot = { prefs: { ...DEFAULT_CAR_PREFS }, favourites: [] };
  }
  saveCarState(localStorage, state.car);
  renderCarTab();
}

async function pushPendingDelta({fullRestore = false, includeWeather = false} = {}) {
  if (!transport || !mediaSupported()) {
    showToast(t("status_unsupported"));
    return {ok:false,status:"unavailable"};
  }
  if (appearanceSending) return {ok:false,status:"unavailable"};
  const delta = getDelta();
  const syncedFavourites = state.savedPlaces.map(({name,lat,lon})=>({name,lat,lon}));
  const faveOps = [];
  if (fullRestore) {
    for (const p of state.savedPlaces) {
      faveOps.push({ op: p.role === "home" ? 1 : p.role === "work" ? 2 : 0, place: p });
    }
  } else {
    if (state.car.snapshot) {
      for (const item of delta.toAddOrRename) faveOps.push(item);
      for (const item of delta.toDelete) faveOps.push(item);
    } else {
      for (const p of state.savedPlaces) {
        faveOps.push({ op: p.role === "home" ? 1 : p.role === "work" ? 2 : 0, place: p });
      }
    }
  }
  const prefs = (fullRestore || delta.prefsDirty)
    ? normaliseCarPrefs(state.car.carPrefs) : null;
  let ap = appearancePending() && validAppearance(state.car.appearanceBase) &&
    !state.car.appearanceConflict
    ? { ...cloneAppearance(state.car.appearance), revision: state.car.appearanceBase.revision }
    : null;

  if (ap && packAppearance(ap)[0]===4 && (!state.car.version || compareVersions(state.car.version,"6.1.0")<0)) {
    // Leave this palette pending. Routes, weather and other edits can still sync.
    appearanceStatus = "Route colours need update";
    renderAppearance();
    showToast(t("ap_" + appearanceStatus));
    ap = null;
  }
  if (ap) {
    appearanceSending = true;
    appearanceStatus = "";
    renderAppearance();
  }
  setBtStatus("sending", t("status_sending"));
  try {
    const weather = includeWeather ? prepareWeatherForSend : null;
    if (!fullRestore && !faveOps.length && !prefs && !weather && !ap) {
      setBtStatus(transport.clp3Confirmed ? "linked" : "ready", t(transport.clp3Confirmed ? "status_linked" : "status_ready"));
      return {ok:true,status:"noop"};
    }
    const carMajor = state.car.version ? Number(String(state.car.version).split(".")[0]) : 5;
    const prefsV6 = Boolean(state.car.version && compareVersions(state.car.version, "6.0.2") >= 0);
    const prefsV5 = !state.car.version || carMajor >= 5;
    const result = await transport.syncChanges({
      faveOps,
      clearAllFaves: fullRestore,
      prefs,
      prefsV5,
      prefsV6,
      appearance: ap,
      weather,
      onProgress: (done, total) => setBtStatus("sending", `${done}/${total}`)
    });
    if (!result.ok) {
      setBtStatus("ready", t("status_ready"));
      if (ap && result.failedKind === "appearance" && result.status === "nack") {
        appearanceStatus = "Car rejected colours";
      } else {
        showToast(t("appearance_sync_failed"));
      }
      if (appearanceStatus) showToast(t("ap_" + appearanceStatus));
      return result;
    }

    state.car.lastLinkAt = Date.now();
    // A confirmed opt-out invalidates the current history snapshot; receipts
    // remain separate. Re-enabling requires a fresh full QR to establish state.
    if (prefs && !prefs.learnHistory) {
      state.car.learnHistory = false;
      state.car.paceDetails = null;
      state.car.intelligenceBytes = null;
      state.car.coldByClass = null;
      state.car.insights = null;
      state.overlayPins = [];
      for (const r of state.car.tripLog || []) delete r.dynamics;
      state.car.insightsSyncAt = 0;
      adaptiveWeather?.disableHabitual();
    }
    if (ap) {
      const confirmed = { ...ap, revision: ap.revision + 1 };
      state.car.appearanceBase = confirmed;
      if (equalAppearance(state.car.appearance, ap)) state.car.appearance = confirmed;
      state.car.appearanceConflict = false;
    }
    if (faveOps.length || prefs || fullRestore) {
      state.car.snapshot = {
        prefs: prefs || state.car.snapshot?.prefs || normaliseCarPrefs(state.car.carPrefs),
        favourites: syncedFavourites
      };
    }
    saveCarState(localStorage, state.car);
    setBtStatus("linked", t("status_linked"));
    renderWeather();
    renderPlaces();
    renderCarTab();
    vibrate([12, 30, 12]);
    return result;
  } catch {
    setBtStatus("ready", t("status_ready"));
    showToast(t("appearance_sync_failed"));
    return {ok:false,status:"error"};
  } finally {
    if (ap) {
      appearanceSending = false;
      renderAppearance();
    }
  }
}

function recentWeatherRegions() {
  return scannedWeatherRoute && Date.now()-scannedWeatherRoute.at<600000 ? scannedWeatherRoute.points : null;
}

async function syncToCar({fullRestore = false, forceRoute = false} = {}) {
  if (syncingToCar || adaptiveWeather?.busy || state.sending || transport?.busy || scanner?.active) {
    showToast(weatherText("aw_busy"));
    return;
  }
  if (!transport || !mediaSupported()) {
    showToast(t("status_unsupported"));
    return;
  }
  const route = fullRestore ? null : (forceRoute ? currentRoutePlan() : pendingRoute());
  syncingToCar = true;
  updateSendDock();
  let sent = null, deferredComplete = false;
  try {
    // Snapshot the same itinerary for both gestures. A previously sent
    // destination still defines forecast coverage without being sent again.
    const plan = route ?? currentRoutePlan();
    const stops = plan ? (plan.stops ?? [plan.coords]).map(({lat,lon})=>({lat,lon})) : [];
    const gps = weatherAllowed() && !state.forceLegacy && !fullRestore
      ? await ensureWeatherOriginGps() : null;
    if (document.hidden) return;
    const settings = state.forceLegacy && route
      ? {ok:true,status:"noop"}
      : await pushPendingDelta({fullRestore, includeWeather:!route && !fullRestore});
    if (!settings.ok || document.hidden) return;
    const willSyncWeather = Boolean(!state.forceLegacy && !fullRestore && adaptiveWeather?.enabled && weatherAllowed());
    if (route) {
      sent = await sendRoute(route, { deferComplete: willSyncWeather });
      if (!sent?.ok) return;
      deferredComplete = willSyncWeather && sent.status === "ack";
      rememberSyncedRoute(route);
      scannedWeatherRoute = null;
    }
    // A QR carries unordered regions. Include the local fix separately
    // without drawing a corridor between unrelated cells.
    const regions = !route ? recentWeatherRegions() : null;
    const forecasts = !state.forceLegacy && !fullRestore && (!sent || sent.status==="ack")
      ? await adaptiveWeather?.sync(stops, {
          regions, origin: freshWeatherGps() ?? gps,
          requestOrigin: () => ensureWeatherOriginGps({requestLocation:true}),
          skipReconcile: Boolean(sent && sent.status==="ack")
        }) : null;
    if (deferredComplete) {
      deferredComplete = false;
      const sub = route.stops
        ? `${route.stops.length} ${t("trip_heading")}`
        : t("send_confirmed_rtt", { ms: sent.rttMs });
      showSendComplete(t("send_confirmed"), sub);
    }
    if (forecasts?.ok === false) showToast(t("sync_forecast_unconfirmed"));
    else if (!sent) showToast(t(settings.status==="noop" && forecasts?.status==="noop" ? "car_in_sync" : "scanner_synced"));
  } finally {
    if (deferredComplete) {
      const btn = $("sendButton");
      btn.classList.remove("sending");
      $("sendIcon").innerHTML = ICONS.send;
      $("sendProgressFill").style.width = "0%";
      setBtStatus(transport?.clp3Confirmed ? "linked" : "ready", transport?.clp3Confirmed ? t("status_linked") : t("status_ready"));
    }
    syncingToCar = false;
    updateSendDock();
  }
}

/* ==================== Optical QR Connect & Sync Bundle Merge ==================== */
function applyConnectQr(conn) {
  // A Connect QR carries no learning evidence. Invalidate details on a version change.
  if (state.car.version !== conn.version) {state.car.paceDetails = null;state.car.intelligenceBytes = null;state.car.coldByClass = null;}
  state.car.stereoUpdates = false;
  state.car.deltaUpdates = false;
  state.car.updateVariant = null;
  state.car.version = conn.version;
  state.car.sentUpdateVersion = null;
  state.car.regionIso = conn.regionIso || state.car.regionIso;
  state.car.units = conn.units;
  state.car.imperial = conn.imperial;
  if (conn.mapBbox) state.car.mapBbox = conn.mapBbox;
  state.car.lastSyncAt = Date.now();
  saveCarState(localStorage, state.car);
  renderCarTab();
  updateDestinationCard();
  syncMiniMap(false);
  showToast(`ClioPlay v${conn.version}${conn.regionIso ? ` · ${conn.regionIso}` : ""}`);
  // Queue silent CLP3:H Ping on first tap (or immediately if user-gesture triggered via scanner)
  state.pendingConnectPing = true;
}

async function applySyncBundle(bundle) {
  const localPreferences = state.car.carPrefs;
  const pendingPreferenceKeys = getDelta().changedPrefKeys;
  adaptiveWeather?.acceptCarPreference(bundle.weatherEnabled);
  if (bundle.learnHistory===false) adaptiveWeather?.disableHabitual();
  scannedWeatherRoute=adaptiveWeather?.enabled&&bundle.weatherRouteRegions?.length?{points:bundle.weatherRouteRegions,at:Date.now()}:null;
  adaptiveWeather?.render();
  state.car.stereoUpdates = bundle.stereoUpdates;
  state.car.deltaUpdates = bundle.deltaUpdates;
  state.car.updateVariant = bundle.updateVariant;
  state.car.version = bundle.version;
  state.car.sentUpdateVersion = null;
  state.car.regionIso = bundle.regionIso || state.car.regionIso;
  state.car.imperial = bundle.imperial;
  state.car.learnHistory = bundle.learnHistory;
  state.car.clockValid = bundle.clockValid;
  state.car.mapBbox = bundle.mapBbox;
  state.car.lastSyncAt = Date.now();
  state.car.carPrefs = normaliseCarPrefs({...bundle.prefs,
    ...Object.fromEntries(pendingPreferenceKeys.map(key=>[key,localPreferences[key]]))});
  if(bundle.appearance){
    const merged=mergeAppearance(state.car.appearance, state.car.appearanceBase, bundle.appearance, state.car.appearanceUnpairedEdit);
    state.car.appearance = merged.draft;
    state.car.appearanceBase = merged.base;
    state.car.appearanceConflict = merged.conflict;
    state.car.appearanceUnpairedEdit = false;
    rememberCustomAppearance();
    applyTheme();
  } else {
    state.car.appearanceBase = null;
    state.car.appearanceConflict = false;
  }
  appearanceStatus = "";
  // The latest car snapshot is authoritative; never carry stale aggregates
  // across a history clear, an opt-out, or an incomplete optional section.
  state.car.insights = bundle.learnHistory ? bundle.insights : null;
  state.overlayPins = [];
  if (!bundle.learnHistory || !bundle.insights?.journeyCount)
    for (const r of state.car.tripLog || []) delete r.dynamics;
  if (!adaptiveWeather?.enabled) state.car.insights?.dynamics?.groups?.splice(9);
  state.car.paceDetails = bundle.learnHistory ? bundle.paceDetails : null;
  state.car.intelligenceBytes = intelligenceSnapshot(bundle.intelligenceBytes, bundle.learnHistory, adaptiveWeather?.enabled === true && bundle.weatherEnabled === true);
  state.car.coldByClass = bundle.learnHistory ? bundle.coldByClass : null;
  state.car.insightsSyncAt = Date.now();
  // An older firmware has no offset TLV: keep an already configured value.
  if (validDateOffset(bundle.dateOffsetDays)) state.car.dateOffsetDays = bundle.dateOffsetDays;
  if (bundle.lastTrip) state.car.tripLog = upsertTripReceipt(state.car.tripLog, bundle.lastTrip);
  state.car.snapshot = {
    prefs: normaliseCarPrefs(bundle.prefs),
    favourites: bundle.favourites.map(f => ({ name: f.name, lat: f.lat, lon: f.lon }))
  };
  saveCarState(localStorage, state.car);

  // Merge car favourites into phone Saved (preserving phone-only places + Home/Work roles)
  if (canStore && bundle.favourites.length) {
    let next = state.savedPlaces.slice();
    for (const cf of bundle.favourites) {
      const idx = findSavedIndex(next, cf.lat, cf.lon);
      if (idx >= 0) next[idx] = { ...next[idx], name: cf.name };
      else next.push({ name: cf.name, lat: cf.lat, lon: cf.lon, action: "N", at: Date.now() });
    }
    state.savedPlaces = replaceSavedPlaces(localStorage, next);
  }
  // Merge recents
  if (canStore && bundle.recents.length) {
    state.recentPlaces = mergeCarRecents(localStorage, bundle.recents);
  }
  // Load car's Active Trip onto the live itinerary rail!
  if (bundle.activeTrip?.stops?.length && !pendingRoute()) {
    state.tripStops = bundle.activeTrip.stops.map(s => ({ ...s }));
    state.passedStops.clear();
    persistTrip();
    rememberSyncedRoute(currentRoutePlan());
    startGpsWatch();
  }
  // Auto-match app language if user hasn't explicitly overridden it
  if (!state.appLang && Number.isInteger(bundle.prefs?.language)) {
    const carLang = languageForIndex(bundle.prefs.language);
    await loadLanguage(carLang);
    applyTranslations();
    adaptiveWeather?.render();
    guideController?.refresh();
  }

  renderTrip();
  renderPlaces();
  renderCarTab();
  syncMiniMap(true);
  setBtStatus("linked", t("status_linked"));
  showToast(t("scanner_synced"), 3200);
}

/* ==================== Event Wiring & Initialisation ==================== */
function setupOsShareCards() {
  const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent);
  const isAndroid = /Android/i.test(navigator.userAgent);
  $("iosShareCard").hidden = isAndroid && !isIos;
  $("androidShareCard").hidden = isIos;
  const base = location.protocol === "https:" && !/^(localhost|127\.0\.0\.1)$/i.test(location.hostname)
    ? `${location.origin}${location.pathname}?text=`
    : "https://pxwel-dev.github.io/ClioPlay-Link/?text=";
  $("shortcutUrlPreview").textContent = base;
}

function handleIncomingUrlParams() {
  // 1. Connect QR deep-link hash (`#q=C1...`) from native phone camera!
  if (location.hash && location.hash.includes("q=C1.")) {
    const conn = parseConnectQrUrl(location.hash);
    if (conn) {
      applyConnectQr(conn);
      history.replaceState(null, "", location.pathname + location.search);
    }
  }
  // 2. Web Share Target / iOS Shortcut query params (`?text=...` / `?lat=...&lon=...`)
  const shared = parseShareParams(location.search);
  if (!shared) return;
  history.replaceState(null, "", location.pathname);
  if (shared.action) setSendAction(shared.action);
  if (shared.kind === "coords") {
    if (shared.addToTrip) enqueueTripStop({ name: shared.name, lat: shared.lat, lon: shared.lon });
    else loadDestination(shared.lat, shared.lon, shared.name || "Shared location", "Shared");
  } else if (shared.kind === "text") {
    $("destinationInput").value = shared.text;
    handleOmniboxInput();
  }
}

async function init() {
  if (!validAppearance(state.car.appearance)) state.car.appearance = preset();
  if (!validAppearance(state.car.appearanceBase)) state.car.appearanceBase = null;
  if (!validAppearance(state.car.appearanceCustom)) {
    state.car.appearanceCustom = null;
    rememberCustomAppearance();
  }
  state.car.appearanceLibrary = normaliseThemeLibrary(state.car.appearanceLibrary, state.car.appearanceCustom);
  appearanceEditor = mountAppearanceEditor($("appearanceEditor"), {
    getState: () => ({ ...state.car, appearanceSending, appearanceStatus }),
    change: (draft, resolve = false) => {
      state.car.appearance = draft;
      state.car.appearanceUnpairedEdit = !validAppearance(state.car.appearanceBase);
      if (resolve) state.car.appearanceConflict = false;
      appearanceStatus = "";
      rememberCustomAppearance();
      saveCarState(localStorage, state.car);
      applyTheme();
      renderCarTab();
    },
    libraryChange: entries => {
      if (appearanceSending || !canStore) return false;
      const next = normaliseThemeLibrary(entries);
      // Write before publishing the new library to the UI; existing saveCarState
      // is best effort, so confirm the persisted value by reading it back.
      const candidate = {...state.car, appearanceLibrary:next};
      try {
        saveCarState(localStorage,candidate);
        const persisted = loadCarState(localStorage);
        if(JSON.stringify(persisted.appearanceLibrary)!==JSON.stringify(next)) return false;
      } catch { return false; }
      state.car.appearanceLibrary=next;
      renderAppearance();
      return true;
    },
    scan: () => openCarScanner(),
    t
  });
  applyTheme();
  populateLanguageSelects();
  populateTzOffsetSelect();
  setupOsShareCards();

  // Language init: explicit preference -> synced car language -> OS language
  const initialLang = state.appLang ||
    (state.car.lastSyncAt ? languageForIndex(state.car.carPrefs.language) : detectOsLanguage());
  await loadLanguage(initialLang);
  applyTranslations();

  // Core controllers
  transport = new ClioTransport({
    audioEl: $("txAudio"),
    diagnostics: localDiagnostics,
    nextSeq: nextSequence,
    getLegacySeconds: () => state.legacySeconds,
    getForceLegacy: () => state.forceLegacy,
    isWeatherAllowed: weatherAllowed,
    reconcileWeatherPreference: io=>syncingToCar&&adaptiveWeather?.reconcilePreference(io)
  });

  adaptiveWeather = mountWeatherControls({
    root: $("adaptiveWeatherPanel"), transport, storage: canStore ? localStorage : null,
    onRender: updatePendingBadges,
    getHabitualAreas: now=>habitualForecastAreas({saved:state.savedPlaces,recents:state.recentPlaces,
      drives:buildDriveHistory(state.car).drives,offsetDays:state.car.dateOffsetDays,now}),
    onHabitualOff:()=>{if(canStore)state.recentPlaces=forgetRecentRouteDays(localStorage);},
    onPreference: enabled=>{if(!enabled){state.car.insights?.dynamics?.groups?.splice(9);scannedWeatherRoute=null;stopLegacyWeather();state.car.intelligenceBytes=redactIntelligenceWeather(state.car.intelligenceBytes);saveCarState(localStorage,state.car);renderCarTab();}},
    isOnlineAllowed: () => state.onlineEnabled,
    isOtherBusy: () => state.sending || appearanceSending || scanner?.active || !mediaSupported()
  });

  miniMap = new ClioMiniMap($("miniMapCanvas"), {
    isOnlineAllowed: () => state.onlineEnabled,
    isDarkTheme: () => resolveDarkTheme(),
    routeColours: dark => routeInks(state.car.appearance, dark),
    onPinMoved: (lat, lon) => {
      $("latInput").value = lat.toFixed(6);
      $("lonInput").value = lon.toFixed(6);
      updateDestinationCard();
      vibrate(8);
    },
    onSelectOverlay: pt => {
      loadDestination(pt.lat, pt.lon, pt.label || "Place", t("insights_heading"));
    }
  });

  scanner = new QrScannerController({
    modalEl: $("scannerModal"),
    videoEl: $("scannerVideo"),
    canvasEl: $("scannerCanvas"),
    statusEl: $("scannerStatus"),
    dotsEl: $("scannerDots"),
    closeBtn: $("scannerCloseBtn"),
    transport,
    t,
    onConnect: conn => {
      applyConnectQr(conn);
      transport.ping().catch(() => {});
    },
    onSyncBundle: bundle => { applySyncBundle(bundle); }
  });

  // Smart Release Notice (only banners when newer than synced car version!)
  initReleaseNotice({
    getSyncedVersion: () => state.car.version || "",
    onReleaseLoaded: data => {
      state.latestRelease = data;
      renderCarTab();
    }
  });

  // Tab bar
  $("navNavigate").addEventListener("click", () => switchTab("navigate"));
  $("navPlaces").addEventListener("click", () => switchTab("places"));
  $("navCar").addEventListener("click", () => switchTab("car"));
  $("navSettings").addEventListener("click", () => switchTab("settings"));
  $("navGuide").addEventListener("click", () => switchTab("guide"));
  bindTabKeys("primaryTabs", ["navNavigate", "navPlaces", "navCar", "navSettings", "navGuide"]);
  guideController = mountGuide({ search: $("guideSearch"), clear: $("guideClear"), chapters: $("guideChapters"), t });
  bindTabKeys("settingsTabs", ["settingsTabCar", "settingsTabPhone"]);
  bindTabKeys("placesTabs", ["savedTabButton", "recentTabButton", "presetsTabButton"]);

  // Silent CLP3:H Ping on first tap after scanning Connect QR from native phone camera (auto-closes P_PAIR!)
  document.addEventListener("pointerdown", () => {
    if (state.pendingConnectPing && !syncingToCar && !transport.busy && !adaptiveWeather?.busy) {
      state.pendingConnectPing = false;
      transport.ping().then(r => {
        if (r.ok) setBtStatus("linked", t("status_linked"));
      }).catch(() => {});
    }
  }, { passive: true });

  // Omnibox & Coords
  $("destinationInput").addEventListener("input", () => {
    clearTimeout(parseTimer);
    parseTimer = setTimeout(handleOmniboxInput, 180);
  });
  $("pasteButton").addEventListener("click", async () => {
    try {
      const txt = await navigator.clipboard.readText();
      if (txt) {
        $("destinationInput").value = txt;
        handleOmniboxInput();
      }
    } catch {
      $("destinationInput").focus();
      showToast("Tap inside box and paste");
    }
  });
  $("locateButton").addEventListener("click", async () => {
    $("expandSpinner").hidden = false;
    try {
      const fix = await requestOneGpsFix();
      state.phoneGps = fix;
      startGpsWatch();
      loadDestination(fix.lat, fix.lon, t("btn_locate"), "GPS");
    } catch (err) {
      showToast(err?.message || "GPS unavailable");
    } finally {
      $("expandSpinner").hidden = true;
    }
  });
  $("manualCoordsToggle").addEventListener("click", () => {
    const p = $("manualCoordsPanel");
    p.hidden = !p.hidden;
    $("manualCoordsToggle").setAttribute("aria-expanded", String(!p.hidden));
  });
  const onManualCoord = () => {
    const c = currentCoords();
    if (c) {
      state.currentProvider = "Coordinates";
      state.currentConfidence = "exact";
      updateDestinationCard();
      syncMiniMap(true);
    }
  };
  $("latInput").addEventListener("input", onManualCoord);
  $("lonInput").addEventListener("input", onManualCoord);
  $("clearInputButton").addEventListener("click", () => {
    $("destinationInput").value = "";
    hideSearchResults();
    resetShortLink();
    clearDestination();
  });
  $("expandLink").addEventListener("click", resolveShortDestination);
  $("mapFitButton").addEventListener("click", () => syncMiniMap(true));

  // Destination card actions
  $("nameInput").addEventListener("input", updateDestinationCard);
  $("savePlaceButton").addEventListener("click", () => {
    const c = currentCoords();
    if (!c || !canStore) return;
    const idx = findSavedIndex(state.savedPlaces, c.lat, c.lon);
    if (idx >= 0) {
      state.savedPlaces = removeSavedPlace(localStorage, idx);
    } else {
      state.savedPlaces = savePlace(localStorage, { name: $("nameInput").value.trim() || "Saved place", lat: c.lat, lon: c.lon });
    }
    updateDestinationCard();
    renderPlaces();
    renderCarTab();
    vibrate(10);
  });
  $("addToTripButton").addEventListener("click", () => {
    const c = currentCoords();
    if (!c) return;
    enqueueTripStop({ name: $("nameInput").value.trim() || "Stop", lat: c.lat, lon: c.lon }, { clearComposer: true });
  });

  // Trip rail actions
  $("optimiseTripButton").addEventListener("click", () => {
    state.tripStops = optimizeStops2Opt(state.tripStops, { origin: state.phoneGps, keepFinalFixed: true });
    persistTrip();
    renderTrip();
    syncMiniMap(true);
    vibrate(12);
    showToast(t("trip_optimise"));
  });
  $("reverseTripButton").addEventListener("click", () => {
    if (state.tripStops.length < 2) return;
    state.tripStops = reverseScenicStops(state.tripStops);
    state.passedStops.clear();
    persistTrip();
    renderTrip();
    syncMiniMap(true);
    vibrate(10);
    showToast(t("scenic_reverse"));
  });
  $("exportGpxButton").addEventListener("click", () => {
    if (state.tripStops.length < 2) return;
    const gpx = exportStopsToGpx(state.tripStops, state.tripStops[state.tripStops.length - 1].name || "ClioPlay Drive");
    const blob = new Blob([gpx], { type: "application/gpx+xml" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "clioplay-scenic-drive.gpx";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(t("scenic_export_gpx"));
  });

  // GPX / KML Scenic Drive Importer & Saved Scenic Drives (relocated inside Places -> Presets)
  const renderScenicDrives = () => {
    const list = $("scenicDrivesList");
    if (!list) return;
    const drives = canStore ? loadScenicDrives(localStorage) : [];
    list.replaceChildren();
    list.hidden = !drives.length;
    for (const d of drives) {
      const li = document.createElement("li");
      li.className = "scenic-row";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "insight-row-btn";
      const copy = document.createElement("div");
      copy.className = "insight-drive-copy";
      const strong = document.createElement("strong");
      strong.textContent = d.name;
      const sub = document.createElement("small");
      sub.textContent = [
        d.distM ? formatDistance(d.distM, isImperial()) : "",
        `${d.stops.length} pts`
      ].filter(Boolean).join(" · ");
      copy.append(strong, sub);
      btn.appendChild(copy);
      btn.addEventListener("click", () => {
        state.tripStops = saveTrip(localStorage, d.stops);
        markTripForSync();
        state.passedStops.clear();
        startGpsWatch();
        renderTrip();
        syncMiniMap(true);
        refreshWeather().catch(() => {});
        switchTab("navigate");
        showToast(`${d.name} (${d.stops.length})`);
      });
      const del = document.createElement("button");
      del.type = "button";
      del.className = "chip-button chip-danger scenic-del-btn";
      del.textContent = "×";
      del.setAttribute("aria-label", t("remove"));
      del.addEventListener("click", () => {
        deleteScenicDrive(localStorage, d.id);
        renderScenicDrives();
        renderPlaces();
      });
      li.append(btn, del);
      list.appendChild(li);
    }
  };
  $("importGpxButton").addEventListener("click", () => $("gpxFileInput").click());
  $("gpxFileInput").addEventListener("change", async ev => {
    const file = ev.target.files?.[0];
    ev.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseScenicFile(text, file.name);
      if (!parsed || parsed.stops.length < 2) {
        showToast(t("scenic_invalid"));
        return;
      }
      state.tripStops = saveTrip(localStorage, parsed.stops);
      markTripForSync();
      state.passedStops.clear();
      if (canStore) saveScenicDrive(localStorage, parsed);
      startGpsWatch();
      renderTrip();
      renderScenicDrives();
      renderPlaces();
      syncMiniMap(true);
      refreshWeather().catch(() => {});
      switchTab("navigate");
      vibrate([10, 20, 10]);
      showToast(`${parsed.name} · ${formatDistance(parsed.distM, isImperial())} (${parsed.stops.length} pts)`, 3400);
    } catch {
      showToast(t("scenic_invalid"));
    }
  });
  renderScenicDrives();

  renderWeather();
  $("savePresetButton").addEventListener("click", () => {
    if (!state.tripStops.length || !canStore) return;
    const defName = `${state.tripStops[0].name} → ${state.tripStops[state.tripStops.length - 1].name}`;
    const name = prompt(t("trip_save_preset"), defName);
    if (!name || !name.trim()) return;
    state.presets = savePreset(localStorage, name.trim(), state.tripStops);
    renderPlaces();
    showToast(t("btn_saved"));
  });
  $("clearTripButton").addEventListener("click", () => {
    state.tripStops = clearTrip(localStorage);
    markTripForSync();
    state.passedStops.clear();
    renderTrip();
    syncMiniMap(false);
  });

  // Action switch & Send dock
  $("routeNewButton").addEventListener("click", () => setSendAction("N"));
  $("addStopButton").addEventListener("click", () => setSendAction("S"));
  $("sendButton").addEventListener("click", () => syncToCar({ forceRoute: true }));
  $("cancelTripButton").addEventListener("click", () => transport.cancel());
  $("remoteCancelRouteBtn").addEventListener("click", async () => {
    if (syncingToCar || adaptiveWeather?.busy) { showToast(weatherText("aw_busy")); return; }
    scannedWeatherRoute=null;adaptiveWeather?.render();
    const res = await transport.sendControl("cancel");
    showToast(res.ok ? t("remote_cancel_route") : "No reply from car");
  });
  $("remoteSkipStopBtn").addEventListener("click", async () => {
    if (syncingToCar || adaptiveWeather?.busy) { showToast(weatherText("aw_busy")); return; }
    scannedWeatherRoute=null;adaptiveWeather?.render();
    const res = await transport.sendControl("skip");
    showToast(res.ok ? t("remote_skip_stop") : "No next stop");
  });

  // Places tab controls
  $("syncPlacesToCarBtn").addEventListener("click", () => syncToCar());
  $("syncPlacesFromCarBtn").addEventListener("click", () => openCarScanner());
  $("parkHereButton").addEventListener("click", async () => {
    try {
      const fix = await requestOneGpsFix();
      state.phoneGps = fix;
      state.parkedSpot = saveParkedSpot(localStorage, { name: t("parked_title"), ...fix });
      renderPlaces();
      vibrate([10, 25, 10]);
      showToast(t("btn_saved"));
    } catch (err) {
      showToast(err?.message || "GPS unavailable");
    }
  });
  $("loadParkedButton").addEventListener("click", () => {
    if (!state.parkedSpot) return;
    loadDestination(state.parkedSpot.lat, state.parkedSpot.lon, state.parkedSpot.name, t("parked_title"));
    switchTab("navigate");
  });
  $("clearParkedButton").addEventListener("click", () => {
    state.parkedSpot = clearParkedSpot(localStorage);
    renderPlaces();
  });

  const handlePinnedCard = role => {
    const existing = state.savedPlaces.find(p => p.role === role);
    if (existing) {
      loadDestination(existing.lat, existing.lon, existing.name, role === "home" ? t("pin_home") : t("pin_work"));
      switchTab("navigate");
      return;
    }
    if (!state.savedPlaces.length) {
      showToast(t("empty_saved"));
      return;
    }
    const choices = state.savedPlaces.map((p, i) => `${i + 1}. ${p.name}`).join("\n");
    const pick = prompt(`${t(role === "home" ? "pin_home" : "pin_work")}:\n${choices}`, "1");
    const idx = Number(pick) - 1;
    if (Number.isInteger(idx) && idx >= 0 && idx < state.savedPlaces.length) {
      state.savedPlaces = setSavedPlaceRole(localStorage, idx, role);
      renderPlaces();
    }
  };
  $("pinnedHomeBtn").addEventListener("click", () => handlePinnedCard("home"));
  $("pinnedWorkBtn").addEventListener("click", () => handlePinnedCard("work"));

  $("savedTabButton").addEventListener("click", () => { state.placesSubtab = "saved"; renderPlaces(); });
  $("presetsTabButton").addEventListener("click", () => { state.placesSubtab = "presets"; renderPlaces(); });
  $("recentTabButton").addEventListener("click", () => { state.placesSubtab = "recent"; renderPlaces(); });
  $("clearRecentsButton").addEventListener("click", () => {
    state.recentPlaces = clearRecents(localStorage);
    renderPlaces();
  });

  $("settingsTabPhone").addEventListener("click", () => switchSettingsScope("phone"));
  $("settingsTabCar").addEventListener("click", () => switchSettingsScope("car"));

  // Head-unit settings bindings
  $("prefDayBright").addEventListener("input", e => updateCarPref("dayBright", Number(e.target.value)));
  $("prefNightBright").addEventListener("input", e => updateCarPref("nightBright", Number(e.target.value)));
  $("prefDayContrast").addEventListener("input", e => updateCarPref("dayContrast", Number(e.target.value)));
  $("prefNightContrast").addEventListener("input", e => updateCarPref("nightContrast", Number(e.target.value)));
  $("prefTheme").addEventListener("change", e => updateCarPref("theme", Number(e.target.value)));
  $("prefDayStart").addEventListener("change", e => updateCarPref("dayStart", timeInputToMins(e.target.value, 420)));
  $("prefNightStart").addEventListener("change", e => updateCarPref("nightStart", timeInputToMins(e.target.value, 1200)));
  $("prefUnits").addEventListener("change", e => { updateCarPref("units", Number(e.target.value)); renderTrip(); renderWeather(); });
  $("prefCameras").addEventListener("change", e => updateCarPref("cameras", Number(e.target.value)));
  $("prefNavChimes").addEventListener("change", e => updateCarPref("navChimes", Number(e.target.value)));
  $("prefNavAutonomy").addEventListener("change", e => updateCarPref("navAutonomy", Number(e.target.value)));
  $("prefLanguage").addEventListener("change", e => updateCarPref("language", Number(e.target.value)));
  $("prefTzOffset").addEventListener("change", e => updateCarPref("tzMin", Number(e.target.value)));
  $("prefSleepTimeout").addEventListener("change", e => updateCarPref("sleepTimeout", Number(e.target.value)));
  $("prefMapRight").addEventListener("change", e => updateCarPref("mapRight", e.target.value === "1"));
  $("prefWideMap").addEventListener("change", e => updateCarPref("wideMap", e.target.value === "1"));
  $("prefDashArrival").addEventListener("change", e => updateCarPref("dashArrival", e.target.value === "1"));
  $("prefGlass").addEventListener("change", e => updateCarPref("glass", Number(e.target.value)));
  $("prefDashMotion").addEventListener("change", e => updateCarPref("dashMotion", Number(e.target.value)));
  $("prefDashMediaStatus").addEventListener("change", e => updateCarPref("dashMediaStatus", e.target.value === "1"));
  $("prefBriefSigns").addEventListener("change", e => updateCarPref("briefSigns", e.target.value === "1"));
  $("prefAdvanceWarning").addEventListener("change", e => updateCarPref("advanceWarning", Number(e.target.value)));

  for (const [id, bit] of DASH_WIDGET_CONTROLS) {
    $(id).addEventListener("click", () => {
      const cur = normaliseCarPrefs(state.car.carPrefs).dashWidgetsOff;
      const isOff = (cur & bit) !== 0;
      const next = isOff ? (cur & ~bit) : (cur | bit);
      if ((next & DASH_NON_PHONE_MASK) === DASH_NON_PHONE_MASK) return;
      updateCarPref("dashWidgetsOff", next);
    });
  }

  const toggleBindings = [
    ["prefClockAuto", "clockAuto"],
    ["prefFastWake", "fastWake"],
    ["prefMotorwaySigns", "motorwaySigns"], ["prefFreeDrivingSigns", "freeDrivingSigns"],
    ["prefPhoneCalls", "phoneCalls"], ["prefReverseKnob", "reverseKnob"],
    ["prefLearnHistory", "learnHistory"],
    ["prefDestPred", "destPred"], ["prefDiversions", "diversions"],
    ["prefNavAutoDest", "navAutoDest"], ["prefNavAutoTraffic", "navAutoTraffic"], ["prefNavAutoUsual", "navAutoUsual"],
    ["prefAutoSolar", "autoSolar"], ["prefAutoLights", "autoLights"],
    ["prefAvoidMotorways", "avoidMotorways"], ["prefAvoidTolls", "avoidTolls"],
    ["prefAvoidFerries", "avoidFerries"], ["prefLaneGuidance", "laneGuidance"],
    ["prefTripSummary", "tripSummary"], ["prefDebug", "debug"]
  ];
  for (const [id, key] of toggleBindings) {
    $(id).addEventListener("click", () => updateCarPref(key, !state.car.carPrefs[key]));
  }
  $("applyCarPrefsBtn").addEventListener("click", () => syncToCar());
  $("resetCarPrefsBtn").addEventListener("click", () => {
    if (state.car.snapshot?.prefs) {
      state.car.carPrefs = normaliseCarPrefs(state.car.snapshot.prefs);
      saveCarState(localStorage, state.car);
      renderCarTab();
    }
  });
  $("restoreFullProfileBtn").addEventListener("click", () => syncToCar({fullRestore:true}));

  // App Preferences
  $("appThemeSelect").addEventListener("change", e => {
    state.appTheme = e.target.value;
    remember("clp-app-theme", state.appTheme);
    applyTheme();
  });
  window.matchMedia?.("(prefers-color-scheme: light)")?.addEventListener("change", applyTheme);

  $("appLanguageSelect").addEventListener("change", async e => {
    state.appLang = e.target.value;
    remember("clp-app-lang", state.appLang);
    await loadLanguage(state.appLang);
    applyTranslations();
    adaptiveWeather?.render();
    guideController?.refresh();
    renderTrip();
    renderPlaces();
    renderCarTab();
    renderWeather();
    updateDestinationCard();
    updateSendDock();
  });

  $("onlineFeaturesToggle").addEventListener("click", () => {
    state.onlineEnabled = !state.onlineEnabled;
    if(!state.onlineEnabled){stopLegacyWeather();adaptiveWeather?.stop();}
    remember("clp-online-enabled", state.onlineEnabled ? "1" : "0");
    renderCarTab();
    refreshWeather().catch(() => {});
    miniMap?.scheduleDraw();
  });

  // 1-File JSON Backup & Restore
  $("exportBackupBtn").addEventListener("click", () => {
    const payload = buildBackupPayload(localStorage);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `clioplay-link-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    showToast(t("btn_export_backup") + " ✓");
  });
  $("importBackupBtn").addEventListener("click", () => $("importBackupInput").click());
  $("importBackupInput").addEventListener("change", async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const txt = await file.text();
      const restored = restoreBackupPayload(localStorage, txt);
      state.savedPlaces = restored.savedPlaces;
      state.presets = restored.presets;
      state.car = restored.carState;
      renderPlaces();
      renderCarTab();
      showToast(t("btn_import_backup") + " ✓");
    } catch {
      showToast("Invalid backup JSON");
    }
    e.target.value = "";
  });

  // Share setup & v2.2 legacy controls
  $("copyShortcutUrlButton").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText($("shortcutUrlPreview").textContent);
      showToast(t("btn_copy") + " ✓");
    } catch { }
  });
  $("forceLegacyToggle").addEventListener("click", () => {
    state.forceLegacy = !state.forceLegacy;
    remember("clp-force-legacy", state.forceLegacy ? "1" : "0");
    renderCarTab();
    updateSendDock();
  });
  $("durationPills").addEventListener("click", e => {
    const b = e.target.closest("[data-duration]");
    if (!b) return;
    state.legacySeconds = Number(b.dataset.duration) || 4;
    remember("clp-send-seconds", state.legacySeconds);
    renderCarTab();
    updateSendDock();
  });

  // PWA Install prompt + Service Worker
  window.addEventListener("beforeinstallprompt", e => {
    e.preventDefault();
    deferredInstall = e;
    $("installButton").hidden = false;
  });
  $("installButton").addEventListener("click", async () => {
    if (!deferredInstall) return;
    deferredInstall.prompt();
    await deferredInstall.userChoice;
    deferredInstall = null;
    $("installButton").hidden = true;
  });
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  // Pause GPS watch immediately when backgrounded to preserve phone battery
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { stopGpsWatch(); adaptiveWeather?.stop(); stopLegacyWeather(); }
    else {startGpsWatch();adaptiveWeather?.render();refreshWeather().catch(()=>{});}
  });

  // Initial renders & URL ingest
  const plan=currentRoutePlan();
  syncedTripKey=stored("clp-route-sync-key", plan?.stops ? plan.key : "");
  if(stored("clp-route-sync-key", null)===null)remember("clp-route-sync-key",syncedTripKey);
  renderTrip();
  renderPlaces();
  renderCarTab();
  updateDestinationCard();
  syncMiniMap(true);
  handleIncomingUrlParams();
  startGpsWatch();
  refreshWeather().catch(() => {});
}

init();
