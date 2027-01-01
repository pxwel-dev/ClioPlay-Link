/* Optional CS1 v1 section. Snapshot values belong to the car. A trip detail
 * can enrich exactly one corroborated receipt, never the aggregate totals. */
import { correctedDriveTime } from "./drive-insights.js";
import { formatDuration, formatDistance } from "./protocol.js";
const epoch = Date.UTC(2000, 0, 1);
const rawTime = s => s === 0xffffffff ? null : epoch + s * 1000;
export function decodeDynamics(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes[0] !== 1 || bytes[1] > 1 ||
      bytes.length !== 155 + bytes[1] * 59) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let i = 2;
  const byte = () => bytes[i++];
  const word = () => { i += 2; return view.getUint16(i - 2, true); };
  const number = () => { i += 4; return view.getUint32(i - 4, true); };
  const readStats = () => {
    const up = byte(), down = byte(), accel = byte(), brake = byte(), steady = byte(), queue = byte();
    const sharp = number(), unusual = number(), stops = number(), bursts = number(), recoveries = number();
    const corner = byte();
    const runs = Array.from({length: 8}, word);
    if (corner > 125 || up > 125 || down > 125 || accel > up || brake > down || steady > 100 || queue > 100 ||
        steady + queue > 101 || unusual > sharp || recoveries > bursts ||
        runs.some(n => n && (n < 9 || n > 450))) return null;
    return { up, down, accel, brake, steady, queue, sharp, unusual, stops, bursts, recoveries, corner, runs };
  };
  const drives = number(), metres = number(), stats = readStats();
  if (!drives || !metres || !stats) return null;
  const bins = Array.from({length: 9}, byte);
  if (bins.some(x => x > 100) || Math.abs(bins.reduce((a,b) => a+b,0) - 100) > 4) return null;
  const groups = Array.from({length: 11}, () => ({ n: byte(), up: byte(), down: byte() }));
  if (groups.some(g => g.up > 125 || g.down > 125 || (g.n < 5 && (g.up || g.down)))) return null;
  const anchor = rawTime(number());
  const periods = Array.from({length: 8}, () => ({ n: word(), steady: byte(), sharp: word(), metres: word()*100 }));
  if (periods.some(p => p.n > Math.min(512, drives) || p.steady > 100 || (!p.n && (p.steady || p.sharp || p.metres)))) return null;
  const trip = bytes[1] ? { serial:number(), depart:rawTime(number()), metres:number(), duration:number(), stats:readStats() } : null;
  if (trip && (!trip.serial || !trip.metres || !trip.duration || !trip.stats)) return null;
  return { drives, metres, stats, bins, groups, anchor, periods, trip };
}
export function attachDynamics(bundle, profile) {
  if (!bundle.learnHistory || !profile) return;
  const { trip, ...snapshot } = profile;
  if (!bundle.weatherEnabled) snapshot.groups.splice(9);
  if (bundle.insights) bundle.insights.dynamics = snapshot;
  const r = bundle.lastTrip;
  if (trip && r && trip.serial === r.journeySerial && trip.metres === r.distM && trip.duration === r.durS &&
      (trip.depart === null ? r.endMs === null : trip.depart + r.durS*1000 === r.endMs)) r.dynamics = trip.stats;
}
export function rate(sharp, metres, imperial) {
  return metres > 0 ? (sharp * (imperial ? 160934.4 : 100000) / metres).toFixed(1) : "—";
}
const force = (n, braking = false) => n ? (braking ? "−" : "+") + (n/100).toFixed(2) + " g" : "—";
const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};

export function comparableTrips(trip, log) {
  // Both endpoints must agree. Opposite directions and unrelated trips
  // ending at the same place cannot be used as personal benchmarks.
  const near = (prefix, a,b) => {
    const lat = a[prefix+"Lat"], lon = a[prefix+"Lon"];
    const dy = lat-b[prefix+"Lat"], dx = ((lon-b[prefix+"Lon"]+540)%360-180)*Math.cos(lat*Math.PI/180);
    return Math.hypot(dx,dy)*111320 <= 150;
  };
  return log.filter(r => r !== trip && r.dynamics && r.hasCoords && trip.hasCoords &&
    Number.isFinite(r.endMs) && Number.isFinite(trip.endMs) && r.endMs < trip.endMs &&
    near("start",trip,r) && near("end",trip,r));
}

// One entry in the parent view. The sheet is created only while reviewing
// a snapshot, so browsing recent places never builds a chart per receipt.
function icon(path) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const line = document.createElementNS(ns, "path");
  line.setAttribute("d", path);
  svg.append(line);
  return svg;
}
function button(cls, text) {
  const b = el("button", cls, text);
  b.type = "button";
  return b;
}
function trigger(cls) {
  const b = button(cls);
  b.setAttribute("aria-haspopup","dialog");
  b.append(icon("M2 12h4l3-8 5 16 3-8h5"));
  return b;
}
function card(cls = "") {
  return el("section", cls ? "dyn-card " + cls : "dyn-card");
}
function sectionTitle(text) {
  return el("h3", "dyn-sec-title", text);
}
function formatDeltaSec(sec) {
  const abs = Math.abs(Math.round(sec));
  const sign = sec > 0 ? "+" : "−";
  if (abs < 60) return `${sign}${abs} s`;
  const m = Math.floor(abs / 60), s = abs % 60;
  return s ? `${sign}${m}m ${s}s` : `${sign}${m} min`;
}
function sheet(title, subtitle, pages, t) {
  const dialog = el("dialog","dyn-sheet");
  const grab = el("div","dyn-grab");
  const head = el("header","dyn-head"), copy = el("div");
  const heading = el("h2","",title);
  heading.id = "dyn-heading";
  dialog.setAttribute("aria-labelledby",heading.id);
  copy.append(heading, el("p","",subtitle));
  const close = button("dyn-close");
  close.setAttribute("aria-label",t("btn_close"));
  close.append(icon("M6 6l12 12M6 18L18 6"));
  close.addEventListener("click",()=>dialog.close());
  head.append(copy,close);
  const tabs = el("div","dyn-tabs");
  const content = el("div","dyn-content");
  content.setAttribute("role","region");
  function select(key) {
    for(const b of tabs.children) b.setAttribute("aria-pressed",String(b.dataset.page===key));
    content.setAttribute("aria-label",t("dyn_tab_"+key));
    content.replaceChildren();
    pages[key](content);
    content.scrollTop=0;
  }
  for (const key of Object.keys(pages)) {
    const b = button("segmented-tab",t("dyn_tab_"+key));
    b.dataset.page = key;
    b.addEventListener("click",()=>select(key));
    tabs.append(b);
  }
  dialog.append(grab, head);
  if(tabs.childElementCount>1) dialog.append(tabs);
  dialog.append(content);
  select("overview");
  dialog.addEventListener("click",e=>{
    if(e.target!==dialog)return;
    const r=dialog.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();
  });
  dialog.addEventListener("close",()=>dialog.remove(),{once:true});
  document.body.append(dialog);
  dialog.showModal();
}

function overview(parent, s, t, imperial, trip, metres) {
  // 1. Peak Forces Hero Card (Peak Accel + Peak Braking + optional Sustained Cornering)
  const peakCard = card("dyn-peaks-card");
  const pair = el("div","dyn-peaks");
  for (const key of ["up","down"]) {
    const metric = el("div","dyn-peak dyn-"+key);
    const val = el("strong","",force(s[key],key==="down").split(" ")[0]);
    if (s[key]) val.append(el("small",""," g"));
    metric.append(el("span","",t("dyn_"+key)),val);
    pair.append(metric);
  }
  peakCard.append(pair);
  if (s.corner) {
    const foot = el("div","dyn-card-foot");
    foot.append(el("span","",t("dyn_corner")), el("strong","","≈ "+(s.corner/100).toFixed(2)+" g"));
    peakCard.append(foot);
  }
  parent.append(peakCard);

  // 2. Drive Flow Card (Unified 100% stacked bar: Steady | Normal | Stop-start)
  const flowCard = card("dyn-flow-card");
  flowCard.append(sectionTitle(t("dyn_flow")));
  const bar = el("div","dyn-flow-bar");
  const steadyPct = Math.max(0, Math.min(100, s.steady));
  const queuePct = Math.max(0, Math.min(100 - steadyPct, s.queue));
  const midPct = Math.max(0, 100 - steadyPct - queuePct);
  if (steadyPct) { const seg = el("span","seg-steady"); seg.style.width = steadyPct+"%"; bar.append(seg); }
  if (midPct) { const seg = el("span","seg-mid"); seg.style.width = midPct+"%"; bar.append(seg); }
  if (queuePct) { const seg = el("span","seg-queue"); seg.style.width = queuePct+"%"; bar.append(seg); }
  flowCard.append(bar);
  const legend = el("div","dyn-flow-legend");
  for (const [key, cls, pct] of [["steady","seg-steady",s.steady],["queue","seg-queue",s.queue]]) {
    const item = el("div","dyn-flow-item");
    const top = el("div","dyn-flow-lbl");
    top.append(el("i","dyn-dot "+cls), el("span","",t("dyn_"+key)));
    item.append(top, el("strong","",pct+"%"));
    legend.append(item);
  }
  flowCard.append(legend);
  parent.append(flowCard);

  // 3. Stops & Events Card Grid (2-column compact stat tiles)
  const grid = el("div","dyn-stat-grid");
  const tiles = [];
  const makeTile = (label, value, sub = "", tone = "") => {
    const tile = el("div", tone ? "dyn-stat-tile "+tone : "dyn-stat-tile");
    tile.append(el("span","dyn-stat-lbl",label), el("strong","dyn-stat-val",String(value)));
    if (sub) tile.append(el("small","dyn-stat-sub",sub));
    return tile;
  };
  const stopSub = trip && trip.movingS <= trip.durS
    ? `${t("dyn_stationary")}: ${(trip.durS - trip.movingS) < 60 ? (trip.durS - trip.movingS) + " s" : formatDuration(trip.durS - trip.movingS)}`
    : "";
  tiles.push(makeTile(t("dyn_stops"), s.stops, stopSub));

  const sharpSub = trip
    ? (s.unusual ? `${s.unusual} ${t("dyn_unusual")}` : "")
    : `${rate(s.sharp, metres, imperial)} / 100 ${imperial ? "mi" : "km"}`;
  tiles.push(makeTile(t("dyn_sharp"), s.sharp, sharpSub, s.sharp ? "tone-warn" : ""));

  if (!trip && s.unusual) {
    tiles.push(makeTile(t("dyn_unusual"), s.unusual, "", "tone-warn"));
  }
  if (s.bursts) {
    tiles.push(makeTile(t("dyn_bursts"), s.bursts, t("dyn_cleared", {n: s.recoveries})));
  }
  if (tiles.length % 2 === 1) tiles[tiles.length - 1].classList.add("wide");
  for (const tile of tiles) grid.append(tile);
  parent.append(sectionTitle(t("dyn_events")), grid);
}

function addTimes(pages, stats, imperial, t) {
  const runs = stats.runs?.slice(imperial ? 0 : 4, imperial ? 4 : 8);
  if (!runs?.some(Boolean)) return;
  pages.times = parent => {
    parent.append(sectionTitle(t("dyn_runs")));
    const grid = el("div","dyn-times-grid");
    const labels = imperial ? ["0–30","0–60","30–50","50–70"] : ["0–50","0–100","50–80","80–110"];
    const unit = imperial ? " mph" : " km/h";
    const items = [];
    runs.forEach((v, i) => {
      if (!v) return;
      const tile = el("div","dyn-time-tile");
      const val = el("strong","dyn-time-val");
      val.append(el("em","","≈ "), (v/10).toFixed(1), el("small",""," s"));
      tile.append(el("span","dyn-time-lbl",labels[i] + unit), val);
      items.push(tile);
    });
    if (items.length % 2 === 1) items[items.length - 1].classList.add("wide");
    for (const tile of items) grid.append(tile);
    parent.append(grid);
    const note = el("div","dyn-callout");
    note.append(icon("M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 9v5m0-8h.01"), el("p","",t("dyn_estimate")));
    parent.append(note);
  };
}

function comparison(parent, stats, trip, prior, t) {
  const median = fn => {
    const sorted = prior.map(fn).sort((a,b) => a - b);
    return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
  };
  const intro = el("p","dyn-compare-intro",
    prior.length === 1 ? t("dyn_compare_one") : t("dyn_compare",{n: prior.length}));
  parent.append(intro);

  const box = card("dyn-list-card");
  const addCmp = (label, currentText, rawDelta, lowerIsBetter, formatFn) => {
    const d = Math.round(rawDelta);
    const r = el("div","dyn-cmp-row");
    const left = el("div","dyn-cmp-left");
    left.append(el("span","dyn-cmp-lbl",label), el("small","dyn-cmp-cur",currentText));
    const pill = el("span","dyn-delta");
    if (d === 0) {
      pill.classList.add("flat");
      pill.textContent = t("dyn_same");
    } else {
      const good = lowerIsBetter ? d < 0 : d > 0;
      pill.classList.add(good ? "good" : "worse");
      pill.textContent = formatFn(d);
    }
    r.append(left, pill);
    box.append(r);
  };

  const durStr = trip.durS < 60 ? trip.durS + " s" : formatDuration(trip.durS);
  addCmp(t("insights_time_driven"), durStr, trip.durS - median(r => r.durS), true, formatDeltaSec);
  addCmp(t("dyn_stops"), String(stats.stops), stats.stops - median(r => r.dynamics.stops), true, d => (d > 0 ? "+" : "−") + Math.abs(d));
  addCmp(t("dyn_sharp"), String(stats.sharp), stats.sharp - median(r => r.dynamics.sharp), true, d => (d > 0 ? "+" : "−") + Math.abs(d));
  addCmp(t("dyn_steady"), stats.steady + "%", stats.steady - median(r => r.dynamics.steady), false, d => (d > 0 ? "+" : "−") + Math.abs(d) + "%");
  parent.append(box);
}

export function renderTripDynamics(trip, log, imperial, t, name, when) {
  const open = trigger("place-avatar dyn-trip");
  const subtitle = [when, formatDistance(trip.distM, imperial)].filter(Boolean).join(" · ");
  open.setAttribute("aria-label",[t("dyn_title"),name,when].filter(Boolean).join(" · "));
  open.title = t("dyn_title");
  open.addEventListener("click",()=>{
    const s = trip.dynamics;
    const pages = { overview: p => overview(p, s, t, imperial, trip) };
    const prior = comparableTrips(trip, log);
    if (prior.length) pages.compare = p => comparison(p, s, trip, prior, t);
    addTimes(pages, s, imperial, t);
    sheet(trip.name || name || t("dyn_title"), subtitle, pages, t);
  });
  return open;
}

// Fixed bin widths represent ordered categories. The selected range always
// has a text equivalent, including empty bins and the two open-ended tails.
function distribution(parent, profile, imperial, t) {
  const { stats, bins, groups } = profile;
  const ranges = ["≤ −0.41","−0.40 … −0.20","−0.19 … −0.10","−0.09 … −0.03","±0.02","+0.03 … +0.09","+0.10 … +0.19","+0.20 … +0.40","≥ +0.41"];
  const histCard = card("dyn-hist-card");
  histCard.append(sectionTitle(t("dyn_profile")));
  const readout = el("div","dyn-readout");
  const left = el("div","dyn-readout-left");
  const tag = el("span","dyn-dir-pill");
  const label = el("span","dyn-range-lbl");
  left.append(tag, label);
  const value = el("strong");
  readout.append(left, value);
  readout.setAttribute("aria-live","polite");

  const graph = el("div","dyn-graph");
  const peak = Math.max(1, ...bins);
  function focus(i) {
    tag.className = "dyn-dir-pill " + (i < 4 ? "is-down" : i > 4 ? "is-up" : "is-flat");
    tag.textContent = i < 4 ? t("dyn_braking") : i > 4 ? t("dyn_accel") : t("dyn_coasting");
    label.textContent = ranges[i] + " g";
    value.textContent = bins[i] + "%";
    for (const b of graph.children) b.setAttribute("aria-pressed", String(b === graph.children[i]));
  }
  bins.forEach((n, i) => {
    const b = button(i < 4 ? "dyn-down" : i > 4 ? "dyn-up" : "dyn-flat");
    const bar = el("span");
    bar.style.height = (100 * n / peak) + "%";
    b.append(bar);
    b.setAttribute("aria-label", ranges[i] + " g · " + n + "%");
    b.addEventListener("click", () => focus(i));
    graph.append(b);
  });
  focus(bins.indexOf(Math.max(...bins)));
  const axis = el("div","dyn-axis");
  axis.append(el("span","dyn-down",t("dyn_braking")), el("span","","0"), el("span","dyn-up",t("dyn_accel")));
  histCard.append(readout, graph, axis);
  parent.append(histCard);

  // Typical Braking / Accel Summary Card
  const typCard = card("dyn-typical-card");
  typCard.append(sectionTitle(t("dyn_typical")));
  const typGrid = el("div","dyn-typical-grid");
  const tDown = el("div","dyn-typical-cell dyn-down");
  tDown.append(el("span","",t("dyn_braking")), el("strong","",force(stats.brake, true)));
  const tUp = el("div","dyn-typical-cell dyn-up");
  tUp.append(el("span","",t("dyn_accel")), el("strong","",force(stats.accel)));
  typGrid.append(tDown, tUp);
  typCard.append(typGrid);
  parent.append(typCard);

  // Grouped Context Cards (Road type, Speed band, Weather) with clear column headers
  const speeds = imperial ? [0,20,40,60] : [0,32,64,97];
  const speedNames = speeds.map((n, i) => (i === 3 ? n + "+" : n + "–" + speeds[i + 1]) + (imperial ? " mph" : " km/h"));
  const sections = [
    [t("dyn_by_road"), [0,1,2,3,4], ["dyn_circle","pace_motorway","pace_aroad","pace_broad","pace_local"].map(k => t(k))],
    [t("dyn_by_speed"), [5,6,7,8], speedNames],
    [t("dyn_by_weather"), [9,10], [t("dyn_dry"), t("dyn_wet")]]
  ];
  for (const [heading, indices, labels] of sections) {
    const rows = indices.map((idx, k) => [labels[k], groups[idx]]).filter(([, g]) => g && (g.up || g.down));
    if (!rows.length) continue;
    const box = card("dyn-group-card");
    const hdr = el("div","dyn-group-head");
    hdr.append(el("span","",heading), el("em","dyn-down",t("dyn_braking")), el("em","dyn-up",t("dyn_accel")));
    box.append(hdr);
    for (const [caption, g] of rows) {
      const r = el("div","dyn-pair");
      r.append(el("span","",caption), el("b","dyn-down",force(g.down, true)), el("b","dyn-up",force(g.up)));
      box.append(r);
    }
    parent.append(box);
  }
}

function trends(parent, profile, anchor, imperial, t) {
  const stamp = ms => new Date(ms).toLocaleDateString(document.documentElement.lang || undefined,
    { month:"short", day:"numeric", timeZone:"UTC" });
  const unit = imperial ? "mi" : "km";
  for (const days of [7, 30]) {
    const periods = profile.periods.slice(days === 7 ? 0 : 4, days === 7 ? 4 : 8);
    if (!periods.some(p => p.n)) continue;
    parent.append(sectionTitle(t("dyn_days", {n: days})));
    const box = card("dyn-trend-card");
    periods.forEach((p, i) => {
      if (!p.n) return;
      const item = el("div","dyn-trend-item");
      const top = el("div","dyn-trend-top");
      const left = el("div","dyn-trend-date");
      left.append(el("strong","",stamp(anchor - i * days * 86400000)), el("span","dyn-count-pill",`${p.n} ${t("insights_drives")}`));
      const right = el("div","dyn-trend-sharp");
      right.append(el("strong","",rate(p.sharp, p.metres, imperial)), el("small","",`/ 100 ${unit}`));
      top.append(left, right);

      const bottom = el("div","dyn-trend-bar-row");
      const track = el("div","dyn-trend-track");
      const fill = el("span");
      fill.style.width = p.steady + "%";
      track.append(fill);
      bottom.append(el("span","dyn-trend-lbl",t("dyn_steady")), track, el("b","",p.steady + "%"));

      item.append(top, bottom);
      box.append(item);
    });
    parent.append(box);
  }
  const foot = el("p","dyn-trend-foot",`${t("dyn_sharp")} / 100 ${unit}`);
  parent.append(foot);
}

export function renderDynamics(parent, profile, { imperial, dateOffsetDays, t }) {
  if (!profile?.stats || !Array.isArray(profile.groups) || !Array.isArray(profile.periods) ||
     profile.bins?.length !== 9 || !Array.isArray(profile.stats.runs)) return;
  const b = button("dyn-profile");
  b.setAttribute("aria-haspopup","dialog");
  const badge = el("span","dyn-profile-badge");
  badge.append(icon("M2 12h4l3-8 5 16 3-8h5"));
  const text = el("div","dyn-profile-text");
  const s = profile.stats;
  const preview = [force(s.up), force(s.down, true)].filter(x => x !== "—").join(" / ");
  const subParts = [preview, `${s.steady}% ${t("dyn_coasting")}`].filter(Boolean).join(" · ");
  text.append(el("strong","dyn-copy",t("dyn_title")), el("small","dyn-profile-sub",subParts));
  const chev = icon("m9 5 7 7-7 7");
  chev.classList.add("dyn-chev");
  b.append(badge, text, chev);
  const subtitle = profile.drives + " " + t("insights_drives") + " · " + formatDistance(profile.metres, imperial);
  b.addEventListener("click",()=>{
    const pages = {
      overview: p => overview(p, profile.stats, t, imperial, null, profile.metres),
      forces: p => distribution(p, profile, imperial, t)
    };
    const anchor = correctedDriveTime(profile.anchor, dateOffsetDays);
    if (anchor !== null && profile.periods.some(p => p.n)) pages.trends = p => trends(p, profile, anchor, imperial, t);
    addTimes(pages, profile.stats, imperial, t);
    sheet(t("dyn_title"), subtitle, pages, t);
  });
  parent.append(b);
}
