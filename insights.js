import { formatDistance, formatDuration } from "./protocol.js";

/**
 * Render the mobility.h + mobility_ml.h Driving Insights visualiser inside the Car tab.
 * Merges v4.0 Shutdown Trip Receipts (CS1 TLV 0x05) and mobility recentDrives into a
 * single clean timeline without duplicate headings.
 */
function formatSpeedFromMph10(mph10, imperial) {
  if (!Number.isFinite(mph10) || mph10 <= 0) return "";
  if (imperial) return `${Math.round(mph10 / 10)} mph`;
  return `${Math.round((mph10 * 1.60934) / 10)} km/h`;
}

function mergeRecentDrives(tripLog = [], recentDrives = []) {
  const out = [];
  for (const tr of Array.isArray(tripLog) ? tripLog : []) {
    out.push({
      name: tr.name || "",
      lat: tr.hasCoords ? tr.endLat : null,
      lon: tr.hasCoords ? tr.endLon : null,
      hasCoords: Boolean(tr.hasCoords),
      whenMs: tr.endMs || null,
      distM: tr.distM || 0,
      durS: tr.durS || 0,
      avgMph10: tr.avgMph10 || 0,
      maxMph10: tr.maxMph10 || 0
    });
  }
  for (const drv of Array.isArray(recentDrives) ? recentDrives : []) {
    const dup = out.some(r =>
      (r.whenMs && drv.departMs && Math.abs(r.whenMs - (drv.departMs + (drv.durS || 0) * 1000)) < 180000) ||
      (r.name && drv.name && r.name === drv.name && Math.abs((r.distM || 0) - (drv.distM || 0)) < 350)
    );
    if (dup) continue;
    out.push({
      name: drv.name || "",
      lat: drv.lat,
      lon: drv.lon,
      hasCoords: Number.isFinite(drv.lat) && Number.isFinite(drv.lon),
      whenMs: drv.departMs || null,
      distM: drv.distM || 0,
      durS: drv.durS || 0,
      avgMph10: 0,
      maxMph10: 0
    });
  }
  return out;
}

export function renderInsights(container, insights, { imperial = false, tripLog = [], t, onPickPoint } = {}) {
  if (!container) return;
  const unifiedDrives = mergeRecentDrives(tripLog, insights?.recentDrives);
  const hasInsights = Boolean(insights && insights.journeyCount);
  if (!hasInsights && !unifiedDrives.length) {
    container.replaceChildren();
    const empty = document.createElement("div");
    empty.className = "insights-empty";
    empty.textContent = t("insights_empty");
    container.appendChild(empty);
    return;
  }

  container.replaceChildren();

  // 1. Odometer Glass Grid (4 headline KPI tiles at top)
  if (hasInsights) {
    const kpiGrid = document.createElement("div");
    kpiGrid.className = "kpi-grid";
    const kpis = [
      { label: t("insights_total_dist"), value: formatDistance(insights.totalDistM, imperial) },
      { label: t("insights_drives"), value: String(insights.journeyCount) },
      { label: t("insights_time_driven"), value: formatDuration(insights.totalDurS) },
      { label: t("insights_longest"), value: formatDistance(insights.longestDistM, imperial) }
    ];
    for (const k of kpis) {
      const card = document.createElement("div");
      card.className = "kpi-tile";
      const v = document.createElement("strong");
      v.textContent = k.value;
      const l = document.createElement("small");
      l.textContent = k.label;
      card.append(v, l);
      kpiGrid.appendChild(card);
    }
    container.appendChild(kpiGrid);
  }

  // 2. Unified Recent Drives & Trip Receipts Timeline (collapsed cleanly past 4 rows)
  if (unifiedDrives.length) {
    const sec = document.createElement("div");
    sec.className = "insight-block";
    const headRow = document.createElement("div");
    headRow.className = "insight-block-head";
    const h = document.createElement("h4");
    h.textContent = t("insights_recent_drives");
    headRow.appendChild(h);
    sec.appendChild(headRow);

    const ul = document.createElement("ul");
    ul.className = "insight-list";
    const limit = 4;
    let expanded = false;

    const renderList = () => {
      ul.replaceChildren();
      const slice = expanded ? unifiedDrives.slice(0, 15) : unifiedDrives.slice(0, limit);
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
        const when = drv.whenMs
          ? new Date(drv.whenMs).toLocaleDateString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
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

    if (unifiedDrives.length > limit) {
      const moreBtn = document.createElement("button");
      moreBtn.type = "button";
      moreBtn.className = "insight-more-btn";
      const syncLabel = () => {
        moreBtn.textContent = expanded
          ? t("insights_show_less")
          : t("insights_show_more", { n: Math.min(15, unifiedDrives.length) });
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
  }

  if (!hasInsights) return;

  // 3. Weekly & 24h Driving Rhythm Bars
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
  const maxDay = Math.max(1, ...(insights.dayCounts || [0]));
  for (let i = 0; i < 7; i++) {
    const val = insights.dayCounts?.[i] || 0;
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

  // 4. Learned Road-Class & Cold-Weather Pace Profile
  const paceItems = [
    { label: t("pace_motorway"), pct: insights.clsPace?.motorway || 0 },
    { label: t("pace_aroad"), pct: insights.clsPace?.aRoad || 0 },
    { label: t("pace_broad"), pct: insights.clsPace?.bRoad || 0 },
    { label: t("pace_local"), pct: insights.clsPace?.local || 0 }
  ].filter(p => p.pct > 0);
  if (paceItems.length || insights.coldPace > 0) {
    const paceCard = document.createElement("div");
    paceCard.className = "insight-block";
    const head = document.createElement("h4");
    head.textContent = t("insights_pace_title");
    paceCard.appendChild(head);
    const list = document.createElement("div");
    list.className = "pace-list";
    for (const p of paceItems) {
      const delta = p.pct - 100;
      const row = document.createElement("div");
      row.className = "pace-row";
      const name = document.createElement("span");
      name.textContent = p.label;
      const track = document.createElement("div");
      track.className = "pace-track";
      const bar = document.createElement("span");
      bar.className = `pace-bar${delta >= 0 ? " fast" : " calm"}`;
      bar.style.width = `${Math.max(15, Math.min(100, Math.round((p.pct - 50) / 1.0)))}%`;
      track.appendChild(bar);
      const val = document.createElement("strong");
      val.textContent = delta === 0 ? "100%" : `${delta > 0 ? "+" : ""}${delta}%`;
      row.append(name, track, val);
      list.appendChild(row);
    }
    if (insights.coldPace > 0) {
      const coldNote = document.createElement("small");
      coldNote.className = "cold-pace-note";
      const cd = insights.coldPace - 100;
      coldNote.textContent = t("insights_cold_pace", { delta: `${cd > 0 ? "+" : ""}${cd}%` });
      paceCard.append(list, coldNote);
    } else {
      paceCard.appendChild(list);
    }
    container.appendChild(paceCard);
  }

  // 5. Learned Intelligence Badges
  const badges = [
    insights.learnedRoads > 0 ? t("badge_roads", { n: insights.learnedRoads }) : "",
    insights.learnedParking > 0 ? t("badge_parking", { n: insights.learnedParking }) : "",
    insights.learnedStops > 0 ? t("badge_stops", { n: insights.learnedStops }) : "",
    insights.learnedHazards > 0 ? t("badge_hazards", { n: insights.learnedHazards }) : "",
    (insights.brightDay > 0 || insights.brightNight > 0)
      ? t("badge_brightness", { day: insights.brightDay || "—", night: insights.brightNight || "—" })
      : ""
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

  // 6. Top Visited Places (tappable -> plot on Mini-Map!)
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

  // 7. Slowdown Hotspots (tappable -> plot on Mini-Map!)
  if (insights.hazards?.length) {
    const sec = document.createElement("div");
    sec.className = "insight-block";
    const h = document.createElement("h4");
    h.textContent = t("insights_hazards");
    sec.appendChild(h);
    const ul = document.createElement("ul");
    ul.className = "insight-list";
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
