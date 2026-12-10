import { PACE_GROUPS, paceDisplay } from "./pace.js";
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

export function renderInsights(container, insights, { imperial = false, dateOffsetDays = 0, paceDetails = null, insightsSyncAt = 0, learnHistory = true, t, onPickPoint } = {}) {
  if (!container) return;
  if (!Array.isArray(paceDetails?.rows) || paceDetails.rows.length !== 8 ||
      !paceDetails.rows.every((row, id) => row?.id === id)) paceDetails = null;
  const hasInsights = Boolean(insights && insights.journeyCount);
  if (!hasInsights) {
    container.replaceChildren();
    const empty = document.createElement("div");
    empty.className = "insights-empty";
    empty.textContent = t("insights_empty");
    container.appendChild(empty);
    if (learnHistory && paceDetails) container.appendChild(renderPaceDetails(paceDetails, insightsSyncAt, t));
    else if (learnHistory && insights) container.appendChild(renderLegacyPace(insights, t));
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

  // 4. Learned Road-Class & Cold-Weather Pace Profile
  if (learnHistory && paceDetails) {
    container.appendChild(renderPaceDetails(paceDetails, insightsSyncAt, t));
  } else if (learnHistory) {
    container.appendChild(renderLegacyPace(insights, t));
  }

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

// Legacy snapshots carry observed bucket percentages only. Never derive a
// routing multiplier or support from these rounded, aggregated percentages.
function renderLegacyPace(insights, t) {
  const card = document.createElement("section");
  card.className = "insight-block pace-legacy";
  const add = (parent, tag, text, className) => {
    const el = document.createElement(tag);
    if (className) el.className = className;
    el.textContent = text;
    parent.appendChild(el);
    return el;
  };
  add(card, "h4", t("insights_pace_title"));
  const list = document.createElement("div");
  list.className = "pace-list";
  for (const [label, key] of [["pace_motorway", "motorway"], ["pace_aroad", "aRoad"],
    ["pace_broad", "bRoad"], ["pace_local", "local"]]) {
    const pct = insights.clsPace?.[key];
    const known = Number.isFinite(pct) && pct >= 50 && pct <= 200;
    const group = document.createElement("div");
    group.className = "pace-legacy-group";
    add(group, "strong", t(label), "pace-legacy-name");
    const observed = document.createElement("div");
    observed.className = "pace-legacy-observed";
    add(observed, "span", t("pace_label_observed"));
    const track = document.createElement("div");
    track.className = "pace-track";
    track.setAttribute("aria-hidden", "true");
    if (known) {
      const bar = document.createElement("span");
      bar.className = `pace-bar${pct >= 100 ? " fast" : " calm"}`;
      bar.style.width = `${Math.max(15, Math.min(100, Math.round(pct - 50)))}%`;
      track.appendChild(bar);
    }
    observed.appendChild(track);
    const value = add(observed, "strong", known ? `${pct > 100 ? "+" : ""}${pct - 100}%` : "—");
    if (!known) value.setAttribute("aria-label", t("pace_label_unavailable"));
    group.appendChild(observed);
    const metrics = document.createElement("dl");
    metrics.className = "pace-legacy-metrics";
    for (const key of ["pace_label_eta", "pace_label_journeys", "pace_label_support"]) {
      add(metrics, "dt", t(key));
      add(metrics, "dd", "—").setAttribute("aria-label", t("pace_label_unavailable"));
    }
    group.appendChild(metrics);
    list.appendChild(group);
  }
  card.appendChild(list);
  if (insights.coldPace > 0) {
    const cd = insights.coldPace - 100;
    add(card, "small", t("insights_cold_pace", { delta: `${cd > 0 ? "+" : ""}${cd}%` }), "cold-pace-note");
  }
  add(card, "p", t("pace_legacy"), "cold-pace-note");
  return card;
}

function renderPaceDetails(details, syncedAt, t) {
  const { rows, temperature } = details;
  const card = document.createElement("section");
  card.className = "insight-block pace-details";
  const add = (parent, tag, text) => {
    const el = document.createElement(tag); el.textContent = text; parent.appendChild(el); return el;
  };
  add(card, "h4", t("insights_pace_title"));
  add(card, "p", t("pace_explain"));
  add(card, "small", t(["pace_temp_unknown", "pace_temp_mild", "pace_temp_cold"][temperature]));
  if (document.documentElement.lang !== "en") add(card, "small", t("pace_language_note"));
  if (syncedAt) add(card, "small", t("pace_snapshot", { date: new Date(syncedAt).toLocaleString() }));
  for (const [label, ids] of PACE_GROUPS) {
    const group = document.createElement("details");
    group.open = ids.length === 1;
    const classes = ids.map(id => rows[id]);
    const corrections = classes.map(r => r.warmQ8);
    const low = classes[corrections.indexOf(Math.min(...corrections))];
    const high = classes[corrections.indexOf(Math.max(...corrections))];
    const warm = low.warmQ8 === high.warmQ8 ? paceDisplay(low).warm : `${paceDisplay(low).warm} – ${paceDisplay(high).warm}`;
    const counts = classes.map(r => r.count);
    const support = counts.length === 1 || Math.min(...counts) === Math.max(...counts) ? String(counts[0]) : `${Math.min(...counts)}–${Math.max(...counts)}`;
    const observedRows = classes.filter(r => r.count);
    const observed = observedRows.length ? observedRows.map(r => paceDisplay(r).observed).join(" / ") : "—";
    const summary = add(group, "summary", `${t(label)} · ${t("pace_warm_eta", { delta: warm })}`);
    add(summary, "small", `${t("pace_observed", { delta: observed })} · ${t("pace_support_range", { n: support })}`);
    for (const r of classes) {
      const d = paceDisplay(r);
      const row = document.createElement("div"); row.className = "pace-class-detail";
      add(row, "strong", t(`pace_class_${r.id}`));
      add(row, "span", `${t(d.support)} · ${t("pace_journeys", { n: r.count })}`);
      add(row, "span", t("pace_observed", { delta: d.observed ?? "—" }));
      add(row, "span", t("pace_warm_eta", { delta: d.warm }));
      add(row, "span", r.coldCount >= 3 ? t("pace_cold_eta", { delta: d.cold, n: r.coldCount }) : t("pace_cold_pending", { n: r.coldCount }));
      if (r.warmCap || r.coldCap) add(row, "small", t("pace_at_limit"));
      group.appendChild(row);
    }
    card.appendChild(group);
  }
  return card;
}
