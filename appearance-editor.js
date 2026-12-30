import {
  MAP_ROLES, mapColours, setMapMode, hasAppearance,
  ROLES, PRESETS, CUSTOM_PRESET, preset, presetIndex, toHex, fromHex, validAppearance,
  equalAppearance, cloneAppearance, appearanceIssues, previewColours,
  THEME_LIBRARY_MAX, normaliseThemeLibrary, addTheme, renameTheme, removeTheme, loadTheme
} from "./appearance.js";

// Schematic streets keep every editable layer visible across all v6.0 preview views.
function mapImage(colours) {
  const [land, minor, major, motorway, edge, water, park, route, car, future, alternate, traffic] = colours.map(toHex);
  const road = (path, width, colour, border = edge) =>
    '<path d="'+path+'" stroke="'+border+'" stroke-width="'+(width+3)+'"/>'+
    '<path d="'+path+'" stroke="'+colour+'" stroke-width="'+width+'"/>';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 210">
    <defs><pattern id="blocks" width="54" height="36" patternUnits="userSpaceOnUse" patternTransform="rotate(-16)">
      <rect width="54" height="36" fill="${land}"/>
      <rect x="2" y="2" width="50" height="32" rx="4" fill="none" stroke="${edge}"/>
      <path d="M0 0H54V36H0Z" fill="none" stroke="${minor}" stroke-width="3"/>
    </pattern></defs>
    <rect width="420" height="210" fill="url(#blocks)"/>
    <path fill="${park}" d="M244 78L256 119 329 98 317 57Z M35 92L60 173 131 152 108 71Z"/>
    <path fill="none" stroke="${water}" stroke-width="26" d="M66 -20C188 58 83 107 186 154S356 157 377 230"/>
    <g fill="none" stroke-linejoin="round" stroke-linecap="round">
      ${road("M-8 180L310 89Q331 83 350 91L430 116M146 -14L213 220",8,major)}
      ${road("M-6 38C122 92 215 1 321 45S366 157 426 173",12,motorway)}
      ${road("M231 216L202 120L270 100L248 22",9,major)}
      ${road("M211 150L202 120L270 100",5,route,"white")}
      ${road("M270 100L251 33",5,future,"white")}
      ${road("M214 116L251 106",5,traffic,"white")}
      <path d="M202 120L188 82L247 65L270 100" stroke="${alternate}" stroke-width="5" stroke-dasharray="9 7"/>
    </g>
    <path d="M204 125L225 151L211 148L200 158Z" fill="${car}" stroke="white" stroke-width="3" stroke-linejoin="round"/>
  </svg>`;
  return 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")';
}

const VISIBLE_MAP_MODES = [
  { key: "Match theme", mode: 0 },
  { key: "Custom", mode: 2 }
];

export function mountAppearanceEditor(root, { getState, change, scan, libraryChange, t }) {
  if (!root) return { render() {} };
  const tr = (key, args) => t("ap_" + key, args);
  const labels = [];
  function element(tag, parent, className) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    parent.append(node);
    return node;
  }
  function label(node, key) {
    labels.push([node, key]);
    return node;
  }
  function button(parent, key, className) {
    const node = element("button", parent, className);
    node.type = "button";
    return label(node, key);
  }

  const switches = element("div", root, "ap-switches");
  const modeGroup = element("div", switches, "ap-mode");
  modeGroup.setAttribute("role", "group");
  const modeButtons = ["Day", "Night"].map(key => button(modeGroup, key));
  const viewGroup = element("div", switches, "ap-mode");
  viewGroup.setAttribute("role", "group");
  const viewButtons = ["Dashboard", "Full map", "Trips"].map(key => button(viewGroup, key));

  const figure = element("figure", root, "ap-preview-figure");
  const preview = element("div", figure, "ap-preview");
  preview.setAttribute("role", "img");

  /* 1. ClioPlay v6.0 Split-Screen Dashboard View */
  const dashView = element("div", preview, "ap-v6-dash");
  const dashBay = element("div", dashView, "ap-v6-bay");

  const dashClockPill = element("div", dashBay, "ap-v6-pill ap-v6-clock-pill");
  const dashClockMain = element("div", dashClockPill, "ap-v6-clock-row");
  const dashClockTime = element("strong", dashClockMain, "ap-v6-clock-time");
  dashClockTime.textContent = "13:35";
  const dashClockSec = element("span", dashClockMain, "ap-v6-clock-sec");
  dashClockSec.textContent = ":42";
  const dashClockWx = element("span", dashClockMain, "ap-v6-clock-wx");
  dashClockWx.textContent = "18°";
  const dashClockEta = element("div", dashClockPill, "ap-v6-clock-eta");
  const dashEtaBadge = element("span", dashClockEta, "ap-v6-eta-tag");
  dashEtaBadge.textContent = "ETA+";
  const dashEtaVal = element("span", dashClockEta, "ap-v6-eta-val");
  dashEtaVal.textContent = "13:47";

  const dashIntelPill = element("div", dashBay, "ap-v6-pill ap-v6-intel-pill");
  const dashIntelHead = element("div", dashIntelPill, "ap-v6-widget-head");
  label(element("span", dashIntelHead, "ap-v6-widget-title"), "Route Intel");
  const dashIntelPct = element("span", dashIntelHead, "ap-v6-badge");
  dashIntelPct.textContent = "86%";
  const dashIntelBody = element("div", dashIntelPill, "ap-v6-intel-body");
  const dashIntelRoad = element("span", dashIntelBody, "ap-v6-intel-road");
  dashIntelRoad.textContent = "A167 · ";
  label(element("span", dashIntelRoad), "Clear");
  const dashDots = element("div", dashIntelPill, "ap-v6-dots");
  dashDots.setAttribute("aria-hidden", "true");
  for (let i = 0; i < 4; i++) element("span", dashDots, i === 1 ? "active" : "");

  const dashMediaPill = element("div", dashBay, "ap-v6-pill ap-v6-media-pill");
  const dashMediaBt = element("span", dashMediaPill, "ap-preview-bt");
  dashMediaBt.textContent = "BT";
  const dashMediaTrack = element("span", dashMediaPill, "ap-v6-media-track");
  dashMediaTrack.textContent = "ClioPlay Audio";
  const dashMediaControls = element("span", dashMediaPill, "ap-v6-media-ctrl");
  dashMediaControls.setAttribute("aria-hidden", "true");
  dashMediaControls.textContent = "▸";

  const dashMapPane = element("div", dashView, "ap-v6-map-pane");
  const dashNavGroup = element("div", dashMapPane, "ap-v6-nav-group");
  const dashTurnPill = element("span", dashNavGroup, "ap-v6-pill ap-v6-turn-pill");
  element("span", dashTurnPill, "ap-v6-turn-arrow").textContent = "↱";
  element("span", dashTurnPill, "ap-v6-turn-dist").textContent = "200 m";
  const dashSpeedPill = element("span", dashNavGroup, "ap-v6-pill ap-v6-speed-pill");
  element("span", dashSpeedPill, "ap-v6-speed-num").textContent = "24";
  element("span", dashSpeedPill, "ap-preview-speed-limit").textContent = "30";

  /* 2. ClioPlay v6.0 Full Map & Trips Preview Overlays */
  const instruments = element("div", preview, "ap-preview-instruments");
  const statusPill = element("span", instruments, "ap-preview-status");
  const btIcon = element("span", statusPill, "ap-preview-bt");
  btIcon.textContent = "BT";
  const statusCaption = label(element("span", statusPill), "Navigation");
  const fullClock = element("span", instruments, "ap-preview-clock");
  element("strong", fullClock).textContent = "13:35";
  const fullTemp = element("span", fullClock, "ap-preview-clock-sub");
  fullTemp.textContent = "18°C";
  const fullEta = element("span", fullClock, "ap-preview-clock-eta");
  fullEta.textContent = "ETA+ 13:47";

  const dock = element("div", preview, "ap-preview-dock");
  for (const [index, className] of ["confirmed", "focused", "muted"].entries()) {
    element("span", dock, "ap-preview-" + className).textContent = `${index + 10} min`;
  }
  label(element("span", dock, "ap-preview-trip"), "Trip");

  const driving = element("div", preview, "ap-preview-driving");
  const speed = element("span", driving, "ap-preview-speed");
  speed.textContent = "24";
  element("span", speed, "ap-preview-speed-limit").textContent = "30";
  const turn = element("span", driving, "ap-preview-turn");
  element("span", turn).textContent = "↱";
  element("span", turn).textContent = "200 m";

  const credit = element("a", element("figcaption", figure, "ap-map-credit"));
  credit.href = "https://www.openstreetmap.org/copyright";
  credit.target = "_blank";
  credit.rel = "noopener noreferrer";
  credit.textContent = "© OpenStreetMap";

  const presetGroup = element("div", root, "ap-presets");
  presetGroup.setAttribute("role", "group");
  const presetButtons = PRESETS.map((key, index) => {
    const node = element("button", presetGroup, "ap-preset");
    node.type = "button";
    const swatches = element("span", node, "ap-swatches");
    swatches.setAttribute("aria-hidden", "true");
    const dots = [0, 4, 6].map(() => element("span", swatches));
    label(element("span", node), key);
    node.addEventListener("click", () => {
      const custom = getState().appearanceCustom;
      const { mapMode, mapColors } = working;
      working = index === CUSTOM_PRESET ? cloneAppearance(custom) : preset(index, working.revision);
      delete working.mapMode;
      delete working.mapColors;
      if (mapMode !== undefined) working.mapMode = mapMode;
      if (mapColors) working.mapColors = mapColors;
      working.revision = source.revision;
      render();
    });
    return { node, dots };
  });

  const advanced = element("details", root, "ap-advanced");
  label(element("summary", advanced), "HUD Colours");
  const fields = element("div", advanced, "ap-fields");
  const inputs = ROLES.map((key, index) => {
    const row = element("label", fields, "ap-field");
    label(element("span", row), key);
    const input = element("input", row);
    input.type = "color";
    input.addEventListener("input", () => {
      working.enabled = true;
      working.colors[mode][index] = fromHex(input.value);
      paint(false);
    });
    input.addEventListener("change", () => paint());
    return input;
  });
  const reset = button(advanced, "Reset this palette", "ap-reset");
  reset.addEventListener("click", () => {
    working.colors[mode] = preset().colors[mode];
    working.enabled = true;
    paint();
  });

  const maps = element("details", root, "ap-advanced");
  label(element("summary", maps), "Map colours");
  const mapGroup = element("div", maps, "ap-mode");
  mapGroup.setAttribute("role", "group");
  const mapButtons = VISIBLE_MAP_MODES.map(({ key, mode: modeVal }) => {
    const node = button(mapGroup, key);
    node.addEventListener("click", () => { setMapMode(working, modeVal); paint(); });
    return { node, modeVal };
  });
  const mapFields = element("div", maps, "ap-fields");
  const mapInputs = MAP_ROLES.map((key, index) => {
    const row = element("label", mapFields, "ap-field");
    label(element("span", row), key);
    const input = element("input", row);
    input.type = "color";
    input.addEventListener("input", () => {
      setMapMode(working, 2);
      working.mapColors[mode][index] = fromHex(input.value);
      paint(false);
    });
    input.addEventListener("change", () => paint());
    return input;
  });
  button(maps, "Reset this palette", "ap-reset").addEventListener("click", () => {
    setMapMode(working, 2);
    working.mapColors[mode] = mapColours({ ...working, mapMode: 0 }, mode);
    paint();
  });

  const library = element("details", root, "ap-library ap-advanced");
  label(element("summary", library), "Saved themes");
  const libraryList = element("div", library, "ap-library-list");
  const nameRow = element("label", library, "ap-library-name");
  label(element("span", nameRow), "Theme name");
  const themeName = element("input", nameRow);
  themeName.type = "text";
  themeName.maxLength = 64;
  themeName.autocomplete = "off";
  const createTheme = button(library, "Save as new theme", "pill-action pill-action-primary");
  const libraryMessage = element("p", library, "ap-status");
  libraryMessage.setAttribute("role", "status");
  function commitLibrary(result, notice) {
    if (result.error) { libraryMessage.textContent = tr(result.error); return false; }
    if (!libraryChange(result.entries)) { libraryMessage.textContent=tr("Could not save theme"); return false; }
    libraryMessage.textContent = notice ? tr(notice) : "";
    return true;
  }
  createTheme.addEventListener("click", () => {
    if (getState().appearanceSending) return;
    if (commitLibrary(addTheme(getState().appearanceLibrary, themeName.value, working), "Theme saved")) themeName.value = "";
  });
  function paintLibrary(car) {
    const entries = normaliseThemeLibrary(car.appearanceLibrary, car.appearanceCustom);
    const busy = Boolean(car.appearanceSending);
    createTheme.disabled = busy || !hasAppearance(working) || !validAppearance(working) || entries.length >= THEME_LIBRARY_MAX;
    libraryList.replaceChildren();
    for (const entry of entries) {
      const row=element("div",libraryList,"ap-library-row");
      const choose=element("button",row,"ap-library-load ap-preset");
      choose.type="button";
      choose.disabled=busy;
      choose.setAttribute("aria-pressed",String(equalAppearance(entry.profile,working)));
      const swatches=element("span",choose,"ap-swatches");
      swatches.setAttribute("aria-hidden","true");
      for(const role of [0,4,6]) element("span",swatches).style.backgroundColor=toHex(entry.profile.colors[mode][role]);
      element("span",choose).textContent=entry.name;
      choose.addEventListener("click",()=>{
        const next=loadTheme(getState().appearanceLibrary,entry.id,source.revision);
        if(next){working=next;paint();}
      });
      const rename=element("button",row,"pill-action");rename.type="button";rename.textContent=tr("Rename");rename.disabled=busy;
      rename.setAttribute("aria-label",`${tr("Rename")}: ${entry.name}`);
      rename.addEventListener("click",()=>{
        const value=prompt(tr("Theme name"),entry.name);
        if(value!==null)commitLibrary(renameTheme(getState().appearanceLibrary,entry.id,value));
      });
      const remove=element("button",row,"pill-action pill-action-danger");remove.type="button";remove.textContent=tr("Delete");remove.disabled=busy;
      remove.setAttribute("aria-label",`${tr("Delete")}: ${entry.name}`);
      remove.addEventListener("click",()=>{
        if(confirm(`${tr("Delete saved theme?")} ${entry.name}`))commitLibrary({entries:removeTheme(getState().appearanceLibrary,entry.id)},"Theme deleted");
      });
    }
  }

  const message = element("p", root, "ap-status");
  message.setAttribute("role", "status");
  const actions = element("div", root, "ap-actions");
  const discard = button(actions, "Discard edits", "pill-action");
  const save = button(actions, "Save on phone", "pill-action pill-action-primary");
  const scanCar = button(actions, "Sync from Car", "pill-action");
  scanCar.addEventListener("click", () => scan());
  const conflict = element("div", root, "ap-actions");
  const useCar = button(conflict, "Use car appearance", "pill-action");
  const usePhone = button(conflict, "Keep phone appearance", "pill-action");

  let mode = 1; // Default preview to Night (showcases v6.0 frosted glass depth best)
  let view = 0; // 0=Dashboard, 1=Full map, 2=Trips
  let source, working;
  function paint(updateInputs = true) {
    const car = getState();
    const prefs = car.carPrefs || {};
    const issues = appearanceIssues(working);
    const issue = issues.find(item => item.mode === mode) || issues[0];
    const dirty = !equalAppearance(working, source);
    const hasBase = validAppearance(car.appearanceBase);
    const pending = hasBase ? !equalAppearance(source, car.appearanceBase) : hasAppearance(source) || car.appearanceUnpairedEdit;
    const palette = previewColours(working, mode);

    preview.dataset.palette = mode ? "night" : "day";
    preview.dataset.view = view === 0 ? "dash" : view === 1 ? "full" : "trips";
    preview.dataset.glass = String(prefs.glass ?? 0);
    preview.toggleAttribute("data-map-right", Boolean(prefs.mapRight));
    preview.toggleAttribute("data-wide-map", Boolean(prefs.wideMap));
    preview.toggleAttribute("data-media-status", Boolean(prefs.dashMediaStatus));

    dashView.hidden = view !== 0;
    instruments.hidden = view === 0;
    driving.hidden = view !== 1;
    dock.hidden = view !== 2;
    statusCaption.hidden = view !== 1;

    const showArrival = prefs.dashArrival !== false;
    dashEtaVal.textContent = showArrival ? "13:47" : "12 min";
    fullEta.textContent = showArrival ? "ETA+ 13:47" : "ETA+ 12m";

    preview.setAttribute("aria-label", tr("Dashboard preview"));
    ["hud", "menu", "text", "muted", "focus", "focus-text", "accent", "line", "border"].forEach((name, i) =>
      preview.style.setProperty("--ap-" + name, toHex(palette[i]))
    );
    const selected = presetIndex(working);
    const mapMode = working.mapMode ?? 0;
    const activeMapMode = mapMode === 2 ? 2 : 0;
    const colours = mapColours(working, mode);
    const stock = activeMapMode === 0 && selected === 0;
    preview.style.backgroundImage = stock ? "" : mapImage(colours);
    credit.parentElement.hidden = !stock;
    mapGroup.setAttribute("aria-label", tr("Map colours"));
    mapButtons.forEach(({ node, modeVal }) => node.setAttribute("aria-pressed", String(activeMapMode === modeVal)));
    mapInputs.forEach((input, index) => {
      if (updateInputs) input.value = toHex(colours[index]);
      input.disabled = mapMode !== 2;
      input.setAttribute("aria-invalid", String(issues.some(item => item.type === "map" && item.mode === mode && item.role === index)));
    });
    modeButtons.forEach((node, index) => node.setAttribute("aria-pressed", String(mode === index)));
    viewButtons.forEach((node, index) => node.setAttribute("aria-pressed", String(view === index)));
    presetButtons.forEach(({ node, dots }, index) => {
      const profile = index === CUSTOM_PRESET
        ? (selected === index ? working : car.appearanceCustom)
        : preset(index);
      node.hidden = !validAppearance(profile) && selected !== index;
      node.disabled = index === CUSTOM_PRESET && !validAppearance(car.appearanceCustom);
      node.setAttribute("aria-pressed", String(selected === index));
      if (index === selected || validAppearance(profile)) {
        const swatch = previewColours(profile, mode);
        dots.forEach((dot, i) => { dot.style.backgroundColor = toHex(swatch[[0, 4, 6][i]]); });
      }
    });
    inputs.forEach((input, index) => {
      if (updateInputs) input.value = toHex(working.colors[mode][index]);
      input.setAttribute("aria-invalid", String(issues.some(item => item.type !== "map" && item.mode === mode && item.role === index)));
    });

    const busy = Boolean(car.appearanceSending);
    if(updateInputs)paintLibrary(car);
    else createTheme.disabled = busy || !hasAppearance(working) || !validAppearance(working) || normaliseThemeLibrary(car.appearanceLibrary).length >= THEME_LIBRARY_MAX;
    save.hidden = discard.hidden = !dirty;
    save.disabled = issues.length > 0 || busy;
    scanCar.hidden = busy || dirty || (hasBase && !["Car rejected colours", "Route colours need update"].includes(car.appearanceStatus));
    conflict.hidden = !car.appearanceConflict;
    useCar.disabled = usePhone.disabled = busy;
    message.classList.toggle("invalid", Boolean(issue || car.appearanceConflict || car.appearanceStatus));
    if (issue?.type === "map") {
      message.textContent = [tr("Low map contrast"), tr(issue.mode ? "Night" : "Day"), tr(MAP_ROLES[issue.role])].join(" · ");
    } else if (issue?.type === "contrast") {
      message.textContent = tr("Contrast detail", {
        mode: tr(issue.mode ? "Night" : "Day"),
        colour: tr(ROLES[issue.role]),
        surface: tr(ROLES[issue.surface])
      });
    } else if (issue?.type === "glass") {
      message.textContent = tr(issue.mode ? "Dark glass required" : "Light glass required");
    } else {
      message.textContent = tr(issue ? "Low contrast" : busy ? "Applying to car" :
        car.appearanceConflict ? "Car appearance changed" : dirty ? "Unsaved edits" :
          car.appearanceStatus || (!hasBase ? "Scan Sync from Car first" : pending ? "Pending sync" : "In sync"));
    }
  }

  function render() {
    const car = getState();
    const profile = car.appearance || preset();
    if (source !== profile) {
      working = !working || equalAppearance(working, source) || equalAppearance(working, profile)
        ? cloneAppearance(profile)
        : { ...working, revision: profile.revision };
      source = profile;
    }
    for (const [node, key] of labels) node.textContent = tr(key);
    modeGroup.setAttribute("aria-label", tr("Preview theme"));
    presetGroup.setAttribute("aria-label", tr("Appearance profile"));
    viewGroup.setAttribute("aria-label", tr("Preview view"));
    paint();
  }

  modeButtons.forEach((node, index) => node.addEventListener("click", () => { mode = index; paint(); }));
  viewButtons.forEach((node, index) => node.addEventListener("click", () => { view = index; paint(); }));
  save.addEventListener("click", () => { if (validAppearance(working)) change(cloneAppearance(working)); });
  discard.addEventListener("click", () => { working = cloneAppearance(source); paint(); });
  useCar.addEventListener("click", () => {
    const profile = getState().appearanceBase;
    if (validAppearance(profile)) {
      working = cloneAppearance(profile);
      change(cloneAppearance(profile), true);
    }
  });
  usePhone.addEventListener("click", () => change(cloneAppearance(source), true));
  render();
  return { render };
}
