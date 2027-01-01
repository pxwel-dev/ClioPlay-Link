import { renderDynamics } from "./driving-dynamics.js";
import { decodeIntelligence } from "./intelligence.js";
import { formatDistance, formatDuration } from "./protocol.js";
import { correctedDriveTime, correctedWeekCounts } from "./drive-insights.js";

/**
 * Render the mobility.h + mobility_ml.h Driving Insights visualiser inside the Car tab.
 * Analytics stay here; the chronological journey list is rendered in Places.
 */
function formatSpeedFromMph10(mph10, imperial) {
  if (!Number.isFinite(mph10) || mph10 <= 0) return "";
  if (imperial) return `${Math.round(mph10 / 10)} mph`;
  return `${Math.round((mph10 * 1.60934) / 10)} km/h`;
}

export function renderRecentDrives(container, history, { imperial = false, dateOffsetDays = 0, t, onPickPoint } = {}) {
  if (!container) return;
  container.replaceChildren();
  if (!history?.drives.length) return;
  const renderDriveList = (drives, heading, note = null) => {
    if (!drives.length) return;
    const sec = document.createElement("div");
    sec.className = "insight-block";
    const headRow = document.createElement("div");
    headRow.className = "insight-block-head";
    const h = document.createElement("h4");
    h.textContent = heading;
    headRow.appendChild(h);
    sec.appendChild(headRow);
    if (note) {
      const hint = document.createElement("small");
      hint.className = "insight-receipt-note";
      hint.textContent = note;
      sec.appendChild(hint);
    }

    const ul = document.createElement("ul");
    ul.className = "insight-list";
    const limit = 4;
    let expanded = false;

    const renderList = () => {
      ul.replaceChildren();
      const slice = expanded ? drives : drives.slice(0, limit);
      for (const drv of slice) {
        const li = document.createElement("li");
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "insight-row-btn";
        const left = document.createElement("div");
        left.className = "insight-drive-copy";
        const strong = document.createElement("strong");
        strong.textContent = drv.name || (drv.hasCoords ? `${drv.lat.toFixed(4)}, ${drv.lon.toFixed(4)}` : t("insights_recent_drives"));
        const sub = document.createElement("small");
        const corrected = correctedDriveTime(drv.whenMs, dateOffsetDays);
        const when = corrected !== null
          ? new Date(corrected).toLocaleString([], { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
          : "";
        const avg = formatSpeedFromMph10(drv.avgMph10, imperial);
        const top = formatSpeedFromMph10(drv.maxMph10, imperial);
        const spd = avg ? (top ? `${avg} · max ${top}` : avg) : "";
        sub.textContent = [when, formatDistance(drv.distM, imperial), formatDuration(drv.durS), spd].filter(Boolean).join(" · ");
        left.append(strong, sub);
        btn.appendChild(left);
        if (drv.hasCoords) {
          btn.addEventListener("click", () => onPickPoint?.({
            lat: drv.lat, lon: drv.lon,
            name: drv.name || `${drv.lat.toFixed(4)}, ${drv.lon.toFixed(4)}`,
            kind: "place"
          }));
        } else {
          btn.disabled = true;
        }
        li.appendChild(btn);
        ul.appendChild(li);
      }
    };
    renderList();
    sec.appendChild(ul);

    if (drives.length > limit) {
      const moreBtn = document.createElement("button");
      moreBtn.type = "button";
      moreBtn.className = "insight-more-btn";
      const syncLabel = () => {
        moreBtn.setAttribute("aria-expanded", String(expanded));
        moreBtn.textContent = expanded
          ? t("insights_show_less")
          : t("insights_show_more", { n: drives.length });
      };
      syncLabel();
      moreBtn.addEventListener("click", () => {
        expanded = !expanded;
        renderList();
        syncLabel();
      });
      sec.appendChild(moreBtn);
    }
    container.appendChild(sec);
  };
  renderDriveList(history.drives, t("insights_recent_drives"), history.receiptCount ? t("recent_drive_scope") : null);


}

const Q20 = 1048576;
const Q12 = 4096;
const PACE_GROUPS = [
  ["pace_motorway", "motorway", [1]],
  ["pace_aroad", "aRoad", [2, 3]],
  ["pace_broad", "bRoad", [4, 5]],
  ["pace_local", "local", [6, 7]]
];

function formatPaceDelta(pct) {
  const delta = pct - 100;
  return delta === 0 ? "0%" : `${delta > 0 ? "+" : ""}${delta}%`;
}

function groupPaceProfileFromIntelligence(rows, ids) {
  if (!Array.isArray(rows)) return null;
  let weightedRaw = 0, weightedApplied = 0, weightSum = 0;
  let totalUnits = 0, cappedUnits = 0;
  for (const id of ids) {
    const row = rows[id];
    if (!row || !row.journeys || !row.raw) continue;
    const w = Math.min(row.journeys, 64);
    const rawRatio = row.raw / Q20;
    let appliedRatio = 0, ctxSupport = 0;
    let rowCtxTotal = 0, rowCtxCapped = 0;
    if (Array.isArray(row.contexts)) {
      for (const ctx of row.contexts) {
        if (!ctx || !ctx.base || !ctx.ds || !ctx.support) continue;
        appliedRatio += (ctx.ds / ctx.base) * ctx.support;
        ctxSupport += ctx.support;
        rowCtxTotal++;
        if (ctx.ds >= ctx.base * 2) rowCtxCapped++;
      }
    }
    if (ctxSupport > 0) {
      appliedRatio /= ctxSupport;
      totalUnits += rowCtxTotal;
      cappedUnits += rowCtxCapped;
    } else {
      appliedRatio = Math.max(230 / 256, Math.min(2, rawRatio));
      totalUnits += 1;
      if (rawRatio >= 2) cappedUnits += 1;
    }
    weightedRaw += rawRatio * w;
    weightedApplied += appliedRatio * w;
    weightSum += w;
  }
  if (!weightSum) return null;
  const rawMean = weightedRaw / weightSum;
  const appliedMean = weightedApplied / weightSum;
  const recordedPct = Math.max(1, Math.min(200, Math.round(100 / rawMean)));
  const appliedPct = Math.max(50, Math.min(111, Math.round(100 / appliedMean)));
  const capState = cappedUnits === 0 ? "none" : (cappedUnits < totalUnits ? "partial" : "all");
  return { appliedPct, recordedPct, capped: capState !== "none", capState, cappedUnits, totalUnits };
}

function groupConfidenceFromIntelligence(rows, ids, unique) {
  if (!Array.isArray(rows)) return null;
  let maxJourneys = 0;
  for (const id of ids) {
    const row = rows[id];
    if (row && row.journeys > maxJourneys) maxJourneys = row.journeys;
  }
  if (Number.isInteger(unique)) maxJourneys = unique;
  if (!maxJourneys) return null;
  return {
    pct: Math.round((Math.min(maxJourneys, 32) / 32) * 100),
    drives: maxJourneys
  };
}

function groupMostImpactfulWeather(rows, ids, coldByClass = null, includeWeatherBins = true) {
  let best = null;
  if (includeWeatherBins && Array.isArray(rows)) {
    for (const [binIdx, key] of [[1, "di_reduced"], [2, "di_adverse"]]) {
      let weightedFactor = 0, weightSum = 0;
      for (const id of ids) {
        const bin = rows[id]?.bins?.[binIdx];
        if (!bin || !bin.factor || bin.support < 3) continue;
        const w = Math.min(bin.support, 32);
        weightedFactor += bin.factor * w;
        weightSum += w;
      }
      if (!weightSum) continue;
      const pct = Math.max(50, Math.min(200, Math.round((Q12 * 100) / (weightedFactor / weightSum))));
      const delta = pct - 100;
      const impact = Math.abs(delta);
      if (!best || impact > best.impact || (impact === best.impact && binIdx > best.binIdx)) {
        best = { binIdx, key, pct, delta, impact };
      }
    }
  }
  if (Array.isArray(coldByClass)) {
    let coldSum = 0, coldTot = 0;
    for (const id of ids) {
      const c = coldByClass[id];
      if (!c || c.count < 3 || !c.ratioQ8 || c.ratioQ8 < 128 || c.ratioQ8 > 640) continue;
      const w = Math.min(c.count, 32);
      coldSum += c.ratioQ8 * w;
      coldTot += w;
    }
    if (coldTot > 0) {
      const pct = Math.max(50, Math.min(200, Math.round((256 * 100) / (coldSum / coldTot))));
      const delta = pct - 100;
      const impact = Math.abs(delta);
      if (!best || impact > best.impact) {
        best = { binIdx: 3, key: "di_cold", pct, delta, impact };
      }
    }
  }
  return best;
}

export function renderInsights(container, insights, { imperial = false, dateOffsetDays = 0, intelligenceBytes = null, coldByClass = null, learnHistory = true, t, onPickPoint } = {}) {
  if (!container) return;
  container.replaceChildren();

  const intelligence = learnHistory ? decodeIntelligence(intelligenceBytes) : null;
  const coldRows = learnHistory && Array.isArray(coldByClass) ? coldByClass : null;
  const hasJourneys = Boolean(insights?.journeyCount);

  const coverage = learnHistory && insights?.coverage;
  const paceItems = learnHistory ? PACE_GROUPS.map(([labelKey, legacyKey, ids], i) => {
    const profile = groupPaceProfileFromIntelligence(intelligence?.rows, ids);
    const legacyPct = insights?.clsPace?.[legacyKey] || 0;
    const pct = profile ? profile.appliedPct : (legacyPct >= 50 && legacyPct <= 200 ? legacyPct : 0);
    const confidence = groupConfidenceFromIntelligence(intelligence?.rows, ids,
      coverage?.exact && coverage.used === intelligence?.count ? coverage.groups?.[i] : undefined);
    const weatherEnabled = Boolean(intelligence?.weather);
    const topWeather = groupMostImpactfulWeather(intelligence?.rows, ids, coldRows, weatherEnabled);
    return { label: t(labelKey), pct, profile, confidence, topWeather, weatherEnabled };
  }).filter(p => p.pct > 0) : [];

  if (coverage) {
    const note = document.createElement("small");
    note.className = "insight-receipt-note";
    const parts = [];
    if (coverage.exact) parts.push(t("pace_coverage", {n: coverage.used, total: coverage.complete}));
    if (coverage.fault) parts.push(t("pace_retry"));
    else if (coverage.pending) parts.push(t("pace_recovering"));
    if (coverage.exact && (coverage.unfinished || coverage.damaged))
      parts.push(t("pace_skipped", {n: coverage.unfinished, bad: coverage.damaged}));
    note.textContent = parts.join(" · ");
    container.appendChild(note);
  }
  if (!hasJourneys && !paceItems.length) {
    const empty = document.createElement("div");
    empty.className = "insights-empty";
    empty.textContent = t("insights_empty");
    container.appendChild(empty);
    return;
  }

  // 1. Odometer Glass Grid (4 headline KPI tiles at top)
  if (hasJourneys) {
    const kpiGrid = document.createElement("div");
    kpiGrid.className = "kpi-grid";
    const kpis = [
      [t("insights_total_dist"), formatDistance(insights.totalDistM, imperial)],
      [t("insights_drives"), String(insights.journeyCount)],
      [t("insights_time_driven"), formatDuration(insights.totalDurS)],
      [t("insights_longest"), formatDistance(insights.longestDistM, imperial)]
    ];
    for (const [label, value] of kpis) {
      const card = document.createElement("div");
      card.className = "kpi-tile";
      const number = document.createElement("strong");
      number.textContent = value;
      const caption = document.createElement("small");
      caption.textContent = label;
      card.append(number, caption);
      kpiGrid.appendChild(card);
    }
    container.appendChild(kpiGrid);
  }

  if (learnHistory) renderDynamics(container, insights?.dynamics, {imperial, dateOffsetDays, t});
  // 3. Weekly & 24h Driving Rhythm Bars
  if (hasJourneys) {
    const rhythmWrap = document.createElement("div");
    rhythmWrap.className = "rhythm-grid";

    const dayBox = document.createElement("div");
    dayBox.className = "rhythm-card";
    const dayTitle = document.createElement("span");
    dayTitle.className = "rhythm-title";
    dayTitle.textContent = t("insights_rhythm_week");
    const dayBars = document.createElement("div");
    dayBars.className = "bar-chart days";
    const dayLabels = [
      t("day_mon"), t("day_tue"), t("day_wed"), t("day_thu"),
      t("day_fri"), t("day_sat"), t("day_sun")
    ];
    const dayCounts = correctedWeekCounts(insights.dayCounts, dateOffsetDays);
    const maxDay = Math.max(1, ...dayCounts);
    for (let i = 0; i < 7; i++) {
      const val = dayCounts[i];
      const col = document.createElement("div");
      col.className = "bar-col";
      const fill = document.createElement("span");
      fill.className = "bar-fill";
      fill.style.height = `${Math.max(8, Math.round((val / maxDay) * 100))}%`;
      fill.title = `${dayLabels[i]}: ${val}`;
      const lbl = document.createElement("small");
      lbl.textContent = dayLabels[i];
      col.append(fill, lbl);
      dayBars.appendChild(col);
    }
    dayBox.append(dayTitle, dayBars);

    const hourBox = document.createElement("div");
    hourBox.className = "rhythm-card";
    const hourTitle = document.createElement("span");
    hourTitle.className = "rhythm-title";
    hourTitle.textContent = t("insights_rhythm_day");
    const hourBars = document.createElement("div");
    hourBars.className = "bar-chart hours";
    const maxHour = Math.max(1, ...(insights.hour2Counts || [0]));
    for (let i = 0; i < 12; i++) {
      const val = insights.hour2Counts?.[i] || 0;
      const col = document.createElement("div");
      col.className = "bar-col";
      const fill = document.createElement("span");
      fill.className = "bar-fill accent";
      fill.style.height = `${Math.max(8, Math.round((val / maxHour) * 100))}%`;
      const lbl = document.createElement("small");
      lbl.textContent = i % 3 === 0 ? String(i * 2).padStart(2, "0") : "";
      col.append(fill, lbl);
      hourBars.appendChild(col);
    }
    hourBox.append(hourTitle, hourBars);
    rhythmWrap.append(dayBox, hourBox);
    container.appendChild(rhythmWrap);
  }

  // 3. Learned Road-Class Pace Profile (expandable rows for confidence + weather impact)
  if (paceItems.length) {
    const paceCard = document.createElement("div");
    paceCard.className = "insight-block";
    const head = document.createElement("h4");
    head.textContent = t("insights_pace_title");
    paceCard.appendChild(head);
    if (paceItems.some(p => p.profile)) {
      const summaryNote = document.createElement("small");
      summaryNote.className = "insight-receipt-note pace-summary-note";
      summaryNote.textContent = t("pace_summary_note");
      paceCard.appendChild(summaryNote);
    }
    const list = document.createElement("div");
    list.className = "pace-list";
    for (const p of paceItems) {
      const delta = p.pct - 100;
      const name = document.createElement("span");
      name.textContent = p.label;
      const track = document.createElement("div");
      track.className = "pace-track";
      const bar = document.createElement("span");
      bar.className = `pace-bar${delta >= 0 ? " fast" : " calm"}`;
      bar.style.width = `${Math.max(8, Math.min(100, Math.round(((p.pct - 30) / 85) * 100)))}%`;
      track.appendChild(bar);
      const val = document.createElement("strong");
      val.textContent = delta === 0 ? "100%" : `${delta > 0 ? "+" : ""}${delta}%`;

      if (!p.profile && !p.confidence && !p.topWeather) {
        const item = document.createElement("div");
        item.className = "pace-item";
        const row = document.createElement("div");
        row.className = "pace-row";
        row.append(name, track, val);
        item.appendChild(row);
        list.appendChild(item);
        continue;
      }

      const item = document.createElement("div");
      item.className = "pace-item";
      const rowBtn = document.createElement("button");
      rowBtn.type = "button";
      rowBtn.className = "pace-row pace-row-toggle";
      rowBtn.setAttribute("aria-expanded", "false");
      const chev = document.createElement("span");
      chev.className = "pace-chevron";
      chev.setAttribute("aria-hidden", "true");
      chev.textContent = "›";
      rowBtn.append(name, track, val, chev);

      const panel = document.createElement("div");
      panel.className = "pace-expand";
      panel.hidden = true;

      if (p.confidence) {
        const confRow = document.createElement("div");
        confRow.className = "pace-conf-row";
        const confLbl = document.createElement("span");
        confLbl.className = "pace-conf-label";
        confLbl.textContent = t("pace_confidence");
        const confTrack = document.createElement("div");
        confTrack.className = "pace-conf-track";
        const confFill = document.createElement("span");
        confFill.className = "pace-conf-fill";
        confFill.style.width = `${Math.max(4, p.confidence.pct)}%`;
        confTrack.appendChild(confFill);
        const confVal = document.createElement("strong");
        confVal.className = "pace-conf-value";
        confVal.textContent = p.confidence.drives >= 32
          ? t("pace_confidence_full", { n: p.confidence.drives })
          : t("pace_confidence_val", { pct: p.confidence.pct, n: p.confidence.drives });
        confRow.append(confLbl, confTrack, confVal);
        panel.appendChild(confRow);
      }

      if (p.profile) {
        const detailNote = document.createElement("small");
        detailNote.className = `pace-detail-note${p.profile.capState !== "none" ? ` capped ${p.profile.capState}` : ""}`;
        const detailKey = p.profile.capState === "all"
          ? "pace_detail_capped"
          : (p.profile.capState === "partial" ? "pace_detail_partial" : "pace_detail");
        detailNote.textContent = t(detailKey, {
          recorded: formatPaceDelta(p.profile.recordedPct),
          applied: formatPaceDelta(p.profile.appliedPct)
        });
        panel.appendChild(detailNote);
      }

      if (p.topWeather || p.weatherEnabled) {
        const wxNote = document.createElement("small");
        wxNote.className = `pace-weather-note${p.topWeather ? "" : " learning"}`;
        if (p.topWeather) {
          const wd = p.topWeather.delta;
          wxNote.textContent = t("pace_weather_most", {
            condition: t(p.topWeather.key),
            delta: wd === 0 ? "0%" : `${wd > 0 ? "+" : ""}${wd}%`
          });
        } else {
          wxNote.textContent = t("pace_weather_learning");
        }
        panel.appendChild(wxNote);
      }

      rowBtn.addEventListener("click", () => {
        const open = rowBtn.getAttribute("aria-expanded") !== "true";
        rowBtn.setAttribute("aria-expanded", String(open));
        item.classList.toggle("open", open);
        panel.hidden = !open;
      });

      item.append(rowBtn, panel);
      list.appendChild(item);
    }
    paceCard.appendChild(list);
    container.appendChild(paceCard);
  }

  if (!hasJourneys) return;

  // 5. Learned Intelligence Badges
  const badges = [
    insights.learnedRoads > 0 ? t("badge_roads", { n: insights.learnedRoads }) : "",
    insights.learnedParking > 0 ? t("badge_parking", { n: insights.learnedParking }) : "",
    insights.learnedStops > 0 ? t("badge_stops", { n: insights.learnedStops }) : "",
    insights.learnedHazards > 0 ? t("badge_hazards", { n: insights.learnedHazards }) : ""
  ].filter(Boolean);
  if (badges.length) {
    const row = document.createElement("div");
    row.className = "intel-badges";
    for (const text of badges) {
      const span = document.createElement("span");
      span.className = "intel-badge";
      span.textContent = text;
      row.appendChild(span);
    }
    container.appendChild(row);
  }

  // 6. Top Visited Places (tappable -> plot on Mini-Map)
  if (insights.topPlaces?.length) {
    const sec = document.createElement("div");
    sec.className = "insight-block";
    const h = document.createElement("h4");
    h.textContent = t("insights_top_places");
    sec.appendChild(h);
    const ul = document.createElement("ul");
    ul.className = "insight-list";
    for (const pl of insights.topPlaces) {
      const li = document.createElement("li");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "insight-row-btn";
      const strong = document.createElement("strong");
      strong.textContent = pl.name || `${pl.lat.toFixed(4)}, ${pl.lon.toFixed(4)}`;
      const pill = document.createElement("span");
      pill.className = "value-pill";
      pill.textContent = t("insights_visits", { n: pl.visits });
      btn.append(strong, pill);
      btn.addEventListener("click", () => onPickPoint?.({
        lat: pl.lat, lon: pl.lon,
        name: pl.name || `${pl.lat.toFixed(4)}, ${pl.lon.toFixed(4)}`,
        kind: "place"
      }));
      li.appendChild(btn);
      ul.appendChild(li);
    }
    sec.appendChild(ul);
    container.appendChild(sec);
  }

  // 7. Repeat Slowdown Hotspots (tappable -> plot on Mini-Map)
  if (insights.hazards?.length) {
    const sec = document.createElement("div");
    sec.className = "insight-block";
    const h = document.createElement("h4");
    h.textContent = t("insights_hazards");
    sec.appendChild(h);
    const ul = document.createElement("ul");
    ul.className = "insight-list";
    const all = document.createElement("button");
    all.type = "button";
    all.className = "insight-row-btn hazard";
    all.textContent = t("dyn_map");
    all.addEventListener("click", () => onPickPoint?.({
      kind: "hotspots", points: insights.hazards.map(h => ({
        lat: h.lat, lon: h.lon, label: t("insights_slowdowns", {n:h.count}), kind:"hazard"
      }))
    }));
    if (insights.hazards.length > 1) sec.appendChild(all);
    for (const hz of insights.hazards) {
      const li = document.createElement("li");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "insight-row-btn hazard";
      const strong = document.createElement("strong");
      strong.textContent = `${hz.lat.toFixed(4)}, ${hz.lon.toFixed(4)}`;
      const pill = document.createElement("span");
      pill.className = "value-pill warn";
      pill.textContent = t("insights_slowdowns", { n: hz.count });
      btn.append(strong, pill);
      btn.addEventListener("click", () => onPickPoint?.({
        lat: hz.lat, lon: hz.lon, name: t("insights_hazard_pin"), kind: "hazard"
      }));
      li.appendChild(btn);
      ul.appendChild(li);
    }
    sec.appendChild(ul);
    container.appendChild(sec);
  }
}
