// RGB565 is the colour space of both the phone preview and the Carminat.
export const ROLES = [
  "HUD glass", "Menu glass", "Primary text", "Secondary text", "Selection box",
  "Selected text", "Accent", "Selection line", "Border"
];
export const PRESETS = ["Factory default", "Clio Orange", "Megane Ivory", "Scenic Aqua", "Laguna Silver", "Custom"];
export const CUSTOM_PRESET = PRESETS.length - 1;
const AP_BYTES = 42;

const rgb565 = (r, g, b) => ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
function channel(colour, index) {
  const value = index === 0 ? (colour >> 11) & 31 : index === 1 ? (colour >> 5) & 63 : colour & 31;
  return index === 1 ? (value << 2) | (value >> 4) : (value << 3) | (value >> 2);
}
export const toHex = colour => "#" + [0, 1, 2].map(index =>
  channel(colour, index).toString(16).padStart(2, "0")
).join("");
export function fromHex(value) {
  if (!/^#[0-9a-f]{6}$/i.test(value)) throw Error("Invalid colour");
  return rgb565(...value.slice(1).match(/../g).map(part => parseInt(part, 16)));
}
const mix = (a, b, weight) => rgb565(...[0, 1, 2].map(index =>
  (channel(a, index) * weight + channel(b, index) * (16 - weight) + 8) >> 4
));
const linear = Array.from({ length: 256 }, (_, value) => {
  const srgb = value / 255;
  return Math.round(10000 * (srgb <= .04045 ? srgb / 12.92 : ((srgb + .055) / 1.055) ** 2.4));
});
const lum = colour => Math.floor(
  (2126 * linear[channel(colour, 0)] + 7152 * linear[channel(colour, 1)] +
    722 * linear[channel(colour, 2)] + 5000) / 10000
);
function contrast(a, b, ratio) {
  const x = lum(a) + 500;
  const y = lum(b) + 500;
  return Math.max(x, y) * 10 >= Math.min(x, y) * ratio;
}

const factory = [
  ["#f8fcff", "#f8fcff", "#08141e", "#1c2c3a", "#aac8e6", "#08141e", "#0e3058", "#800e44", "#607080"],
  ["#081018", "#081018", "#ffffff", "#e0e8f0", "#183a54", "#ffffff", "#8cdcff", "#ff9bd2", "#7d98b8"]
];
// Exact ClioPlay v6.0 cabin presets matching clio843/src/appearance.h ap_cabin[4][2][9].
const cabinPresets = [
  // 1: Clio Orange
  [
    [[252,246,238],[255,250,244],[28,18,12],[86,62,46],[248,192,142],[26,12,4],[168,50,0],[144,38,0],[174,126,90]],
    [[14,8,5],[22,13,8],[254,244,234],[198,172,150],[84,36,10],[255,248,240],[255,126,34],[255,108,20],[152,88,46]]
  ],
  // 2: Megane Ivory
  [
    [[250,249,240],[255,254,247],[20,20,18],[74,72,58],[244,218,112],[16,16,12],[102,76,0],[82,60,0],[148,138,98]],
    [[10,10,10],[18,18,17],[252,248,232],[194,190,170],[64,56,16],[255,255,244],[255,222,52],[255,212,32],[138,124,62]]
  ],
  // 3: Scenic Aqua
  [
    [[236,248,250],[246,252,253],[8,28,36],[48,76,86],[164,224,232],[4,26,34],[0,82,98],[0,64,78],[86,144,154]],
    [[4,12,17],[8,19,26],[238,250,252],[156,204,214],[8,60,74],[244,254,255],[44,220,242],[64,228,248],[32,128,148]]
  ],
  // 4: Laguna Silver
  [
    [[238,241,244],[246,248,250],[20,24,32],[68,74,84],[202,208,216],[16,20,26],[54,62,74],[172,22,28],[130,138,148]],
    [[10,12,16],[17,20,25],[242,245,249],[172,180,192],[56,60,66],[255,255,255],[212,220,232],[244,76,72],[116,124,136]]
  ]
];
export function preset(index = 0, revision = 0) {
  if (Number.isInteger(index) && index >= 1 && index < CUSTOM_PRESET) {
    return {
      revision,
      enabled: true,
      colors: cabinPresets[index - 1].map(mode => mode.map(([r, g, b]) => rgb565(r, g, b)))
    };
  }
  return { revision, enabled: false, colors: factory.map(mode => mode.map(fromHex)) };
}

// The first ten map roles match the car. Both ends derive the remaining two inks with overlayDefault.
const mapPresets = [
  [[0xffff, 0xefbf, 0x6556, 0x4c78, 0xbe5a, 0xa6bc, 0x9e55, 0xe150, 0xeb83, 0x7afa], [0x08a3, 0x2a2b, 0x43f2, 0x4c57, 0x0042, 0x1a4c, 0x2b4a, 0xfb36, 0xf4e8, 0xa3bf]],
  [[0xffff, 0xffde, 0xd5d3, 0xa347, 0xbd32, 0x9e3b, 0xbeb3, 0xca00, 0x4922, 0x4b12], [0x1040, 0x3944, 0x6a66, 0xab89, 0x0820, 0x1146, 0x1923, 0xfb22, 0xff9b, 0x7d5d]],
  [[0xffff, 0xffde, 0xb593, 0x7b66, 0xbdb4, 0x9e3c, 0xb6b4, 0x9b40, 0x2124, 0x4b6c], [0x0841, 0x31a6, 0x630a, 0x9cb0, 0x0000, 0x1146, 0x1923, 0xff06, 0xffdc, 0x9e3d]],
  [[0xffff, 0xf7df, 0x7db8, 0x2bd1, 0x9db7, 0x8e1c, 0xaed6, 0x0350, 0x09a8, 0x2ab2], [0x0062, 0x19c8, 0x2b2e, 0x4c94, 0x0020, 0x0968, 0x0964, 0x2f1f, 0xefff, 0x75bf]],
  [[0xffff, 0xef9e, 0x9d15, 0x5b2e, 0xb5f8, 0xae3b, 0xbeb8, 0xb8c4, 0x2167, 0x5b50], [0x0862, 0x29a7, 0x52ed, 0x8494, 0x0021, 0x10e5, 0x10e3, 0xf207, 0xef9f, 0xa598]]
];
export const MAP_ROLES = ["Map background", "Minor roads", "Major roads", "Motorways",
  "Road outlines", "Water", "Green spaces", "Navigation route", "Vehicle marker", "Future route", "Alternate route", "Heavy traffic"];
const futureDefault = mode => mode ? 0xa3bf : 0x7afa;
const distinct = (a,b) => [0,1,2].some(k => Math.abs(channel(a,k)-channel(b,k)) >= 72);
function overlayOK(row, role, ink) {
  return contrast(row[0],ink,30) && distinct(row[7],ink) && distinct(row[9],ink) &&
    (role === 10 || distinct(row[10],ink));
}
function overlayDefault(row,mode,role) {
  const choices = mode ? [0x4ff0,0x365f,0xfd82,0xfbf8,0xfcac,0xff44,0xf3ff,0xffff]
    : [0x046b,0x11dc,0x7215,0x0181,0xa300,0xb02a,0x581e,0x0000];
  const start = role===10 ? 0 : mode ? 2 : 4;
  for(let i=0;i<8;i++){
    const ink=choices[(start+i)%8];
    if(overlayOK(row,role,ink))return ink;
  }
  return mode ? 65535 : 0;
}
function fullMapRow(row,mode) {
  const result=[...row.slice(0,9),row[9] ?? futureDefault(mode)];
  for(const role of [10,11])result.push(row[role] ?? overlayDefault(result,mode,role));
  return result;
}
export const MAP_MODES = ["Match theme", "Original", "Custom"];
export const hasAppearance = p => Boolean(p?.enabled || p?.mapMode || p?.mapColors);
const sameMap = (a,b) => (a.mapMode ?? 0) === (b.mapMode ?? 0) &&
  ((!a.mapColors && !b.mapColors) || Boolean(a.mapColors && b.mapColors &&
    a.mapColors.every((row, i) => fullMapRow(row,i).every((c,j) => c === fullMapRow(b.mapColors[i],i)[j]))));
function mapIssue(row, mode) {
  if(row[9]!==undefined&&row[9]!==futureDefault(mode)&&!contrast(row[9],row[0],30))
    return {type:"map",mode,role:9,surface:0};
  row=fullMapRow(row,mode);
  for (const role of [10,11]) if (!overlayOK(row,role,row[role]))return {type:"map",mode,role,surface:0};
  const light = lum(row[0]);
  if (mode ? light > 1200 : light < 5800) return {type:"map", mode, role:0};
  for (const [role,surface,ratio] of [[7,0,30],[8,0,15],[1,4,12],[3,0,14]]) {
    if (!contrast(row[role],row[surface],ratio)) return {type:"map", mode, role, surface};
  }
  return null;
}
export function mapColours(profile, mode) {
  if (profile.mapMode === 2) return fullMapRow(profile.mapColors[mode],mode);
  let index = 0;
  if (profile.mapMode !== 1 && profile.enabled) {
    for (; index<CUSTOM_PRESET; index++) {
      const candidate=preset(index).colors[mode];
      if (candidate.every((ink,k)=>ink===profile.colors[mode][k])) break;
    }
  }
  if (index !== CUSTOM_PRESET) return fullMapRow(mapPresets[index][mode],mode);
  const base = mapPresets[0][mode];
  const row = base.map((c,i) => i>6 ? c : mix(c,profile.colors[mode][i===0?0:6],
    i===0 ? 7 : i===2 || i===3 ? 11 : 14));
  return fullMapRow(mapIssue(row,mode) ? base : row,mode);
}
export function routeInks(profile, dark) {
  if (!validAppearance(profile) || profile.mapMode === 1 || (!profile.enabled && profile.mapMode !== 2)) return {};
  const row = mapColours(profile, Number(dark));
  const casing = c => lum(c) > 3000 ? "#101823" : "#fffaf1";
  return { route: toHex(row[7]), routeCasing: casing(row[7]),
    future: toHex(row[9]), futureCasing: casing(row[9]),
    alternate: toHex(row[10]), alternateCasing: casing(row[10]),
    traffic: toHex(row[11]), trafficCasing: casing(row[11]) };
}
export function setMapMode(profile, index) {
  if (index===2 && !profile.mapColors) profile.mapColors=[0,1].map(m=>mapColours(profile,m));
  else if (index===2) profile.mapColors=profile.mapColors.map(fullMapRow);
  if (index || profile.mapColors) profile.mapMode=index;
  else delete profile.mapMode;
}

export function appearanceIssues(profile) {
  if (!profile || typeof profile.enabled !== "boolean" ||
      !Number.isInteger(profile.revision) || profile.revision < 0 || profile.revision > 0xffffffff ||
      !Array.isArray(profile.colors) || profile.colors.length !== 2 ||
      profile.colors.some(mode => !Array.isArray(mode) || mode.length !== ROLES.length ||
        mode.some(colour => !Number.isInteger(colour) || colour < 0 || colour > 65535))) {
    return [{ type: "profile" }];
  }
  const issues = [];
  if (![0,1,2].includes(profile.mapMode ?? 0) || (profile.mapMode===2 && !profile.mapColors))
    return [{type:"profile"}];
  if (profile.mapColors !== undefined) {
    if (!Array.isArray(profile.mapColors) || profile.mapColors.length!==2 ||
        profile.mapColors.some(row=>!Array.isArray(row)||![9,10,MAP_ROLES.length].includes(row.length)||
          row.some(c=>!Number.isInteger(c)||c<0||c>65535))) return [{type:"profile"}];
    profile.mapColors.forEach((row,mode)=>{
      const issue=mapIssue(row,mode);
      if(issue) issues.push(issue);
    });
  }
  const record = (mode, type, role, surface) => issues.push({ mode, type, role, surface });
  for (const [mode, colours] of profile.colors.entries()) {
    for (const surface of [0, 1]) {
      if (mode ? lum(colours[surface]) > 1600 : lum(colours[surface]) < 7000) {
        record(mode, "glass", surface);
      }
      for (const role of [2, 3, 6, 7]) {
        if ([0, 65535].some(backdrop =>
          !contrast(mix(colours[surface], backdrop, 14), colours[role], role === 7 ? 30 : 45)
        )) record(mode, "contrast", role, surface);
      }
    }
    if (!contrast(colours[4], colours[5], 45)) record(mode, "contrast", 5, 4);
    if (!contrast(colours[4], colours[7], 30)) record(mode, "contrast", 7, 4);
  }
  return issues;
}
export const validAppearance = profile => appearanceIssues(profile).length === 0;
export const cloneAppearance = profile => ({ ...profile, colors: profile.colors.map(mode => mode.slice()),
  ...(profile.mapColors ? {mapColors: profile.mapColors.map(fullMapRow)} : {}) });
const sameUI = (a, b) => Boolean(a && b && a.enabled === b.enabled &&
  Array.isArray(a.colors) && a.colors.length === 2 && Array.isArray(b.colors) && b.colors.length === 2 &&
  a.colors.every((mode, i) => Array.isArray(mode) && mode.length === ROLES.length &&
    Array.isArray(b.colors[i]) && b.colors[i].length === ROLES.length &&
    mode.every((colour, j) => colour === b.colors[i][j])));
export const equalAppearance = (a,b) => sameUI(a,b) && sameMap(a,b);
const factoryPreview = [
  [rgb565(247, 251, 255), rgb565(247, 251, 255), 0x1146, 0x534e, 0x039b, 0xffff, 0x039b, 0xe150, rgb565(128, 151, 174)],
  [rgb565(13, 21, 33), rgb565(13, 21, 33), 0xf7bf, 0x9d76, 0x1a2b, 0xffff, 0x64ff, 0xfb36, rgb565(125, 152, 184)]
];
export const previewColours = (profile, mode) => profile.enabled ? profile.colors[mode] : factoryPreview[mode];
export function presetIndex(profile) {
  if (!profile.enabled) return 0;
  for (let i = 0; i < CUSTOM_PRESET; i++) if (sameUI(profile, preset(i))) return i;
  return CUSTOM_PRESET;
}
export function packAppearance(profile) {
  if (!validAppearance(profile)) throw Error("Invalid or low-contrast appearance");
  const extended = Boolean(profile.mapMode || profile.mapColors);
  const future = profile.mapColors?.some((row,m)=>fullMapRow(row,m)[9]!==futureDefault(m));
  const overlays=profile.mapColors?.some((row,m)=>[10,11].some(k=>row[k]!=null&&row[k]!==overlayDefault(row,m,k)));
  const bytes = new Uint8Array(overlays ? 91 : future ? 83 : extended ? 79 : AP_BYTES);
  const view = new DataView(bytes.buffer);
  bytes[0] = overlays ? 4 : future ? 3 : extended ? 2 : 1;
  bytes[1] = Number(profile.enabled);
  view.setUint32(2, profile.revision, true);
  profile.colors.flat().forEach((colour, i) => view.setUint16(6 + 2 * i, colour, true));
  if (extended) {
    bytes[42] = (profile.mapMode ?? 0) | (profile.mapColors ? 128 : 0);
    profile.mapColors?.flatMap(row=>row.slice(0,9)).forEach((c,i)=>view.setUint16(43+2*i,c,true));
    if (overlays) profile.mapColors.forEach((row,m)=>[10,11].forEach((k,i)=>view.setUint16(83+4*m+2*i,fullMapRow(row,m)[k],true)));
    if (overlays || future) profile.mapColors.forEach((row,m)=>view.setUint16(79+2*m,fullMapRow(row,m)[9],true));
  }
  return bytes;
}
export function unpackAppearance(bytes) {
  if (!(bytes instanceof Uint8Array) || !((bytes.length===AP_BYTES && bytes[0]===1) || (bytes.length===79 && bytes[0]===2) || (bytes.length===83 && bytes[0]===3) || (bytes.length===91 && bytes[0]===4)) || bytes[1] > 1) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const profile = {
    revision: view.getUint32(2, true),
    enabled: Boolean(bytes[1]),
    colors: [0, 1].map(mode => Array.from({ length: ROLES.length }, (_, i) =>
      view.getUint16(6 + 2 * (mode * ROLES.length + i), true)
    ))
  };
  if (bytes[0]>=2) {
    profile.mapMode=bytes[42]&127;
    if (bytes[42]&128) profile.mapColors=[0,1].map(m=>fullMapRow([...Array.from({length:9},(_,i)=>view.getUint16(43+2*(m*9+i),true)), bytes[0]>=3 ? view.getUint16(79+2*m,true) : futureDefault(m),
      ...(bytes[0]===4 ? [view.getUint16(83+4*m,true),view.getUint16(85+4*m,true)] : [])],m));
    else if (bytes[0]>=3 || bytes.subarray(43).some(Boolean)) return null;
  }
  return validAppearance(profile) ? profile : null;
}
export function mergeAppearance(draft, base, incoming, localEdit = false) {
  if (!validAppearance(incoming)) return { draft, base, conflict: false };
  if (!validAppearance(draft) || (!base && !localEdit && !hasAppearance(draft)) || equalAppearance(draft, base) || equalAppearance(draft, incoming)) {
    return { draft: incoming, base: incoming, conflict: false };
  }
  return {
    draft: { ...draft, revision: incoming.revision },
    base: incoming,
    conflict: !base || base.revision !== incoming.revision || !equalAppearance(base, incoming)
  };
}

export function applyAppearance(root, profile, dark) {
  const keys = ["--hud-glass", "--panel", "--ink", "--muted", "--active-bg", "--active-ink",
    "--cyan", "--selection-line", "--border"];
  for (const key of [...keys, "--panel-solid", "--panel2", "--bg-elev", "--bg", "--accent-ink", "--glass-well", "--glass-pill"]) {
    root.style.removeProperty(key);
  }
  root.removeAttribute("data-custom-appearance");
  root.removeAttribute("data-appearance-focus-mark");
  if (!validAppearance(profile) || !profile.enabled) return;
  const palette = profile.colors[dark ? 1 : 0];
  const colours = palette.map(toHex);
  keys.forEach((key, i) => root.style.setProperty(key, colours[i]));
  root.setAttribute("data-custom-appearance", "1");
  root.style.setProperty("--panel", `color-mix(in srgb, ${colours[1]} 84%, transparent)`);
  root.style.setProperty("--glass-well", `color-mix(in srgb, ${colours[0]} ${dark ? 78 : 82}%, transparent)`);
  root.style.setProperty("--glass-pill", `color-mix(in srgb, ${colours[1]} ${dark ? 90 : 94}%, transparent)`);
  const backdrop = dark ? 0 : 65535;
  root.style.setProperty("--panel-solid", colours[1]);
  root.style.setProperty("--panel2", toHex(mix(palette[1], dark ? 65535 : 0, 15)));
  root.style.setProperty("--bg-elev", toHex(mix(palette[1], backdrop, 15)));
  root.style.setProperty("--bg", toHex(mix(palette[1], backdrop, 14)));
  root.style.setProperty("--accent-ink", contrast(palette[6], 0, 45) ? "#000000" : "#ffffff");
}

// Saved theme snapshots are independent of the revision-checked active palette.
export const THEME_LIBRARY_MAX = 8;
function cleanThemeName(value) {
  return typeof value === "string"
    ? Array.from(value.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, "").trim()).slice(0, 32).join("") : "";
}
export function normaliseThemeLibrary(raw, legacy = null) {
  const source = Array.isArray(raw) ? raw : (validAppearance(legacy) && legacy.enabled
    ? [{ id: 1, name: "Custom", profile: legacy }] : []);
  const result = [];
  for (const entry of source) {
    const name = cleanThemeName(entry?.name);
    if (!name || !Number.isInteger(entry?.id) || entry.id < 1 || entry.id > THEME_LIBRARY_MAX ||
        !validAppearance(entry.profile) || !hasAppearance(entry.profile) ||
        result.some(item => item.id === entry.id || item.name.toLowerCase() === name.toLowerCase())) continue;
    result.push({ id: entry.id, name, profile: { ...cloneAppearance(entry.profile), revision: 0 } });
  }
  return result.sort((a,b) => a.id - b.id);
}
export function addTheme(raw, name, profile) {
  const entries = normaliseThemeLibrary(raw);
  name = cleanThemeName(name);
  if (!validAppearance(profile) || !hasAppearance(profile)) return { error: "Choose a custom palette first" };
  if (!name) return { error: "Theme name" };
  if (entries.some(item => item.name.toLowerCase() === name.toLowerCase())) return { error: "Theme name already used" };
  if (entries.length >= THEME_LIBRARY_MAX) return { error: "Theme library full" };
  const id = Array.from({length: THEME_LIBRARY_MAX},(_,i)=>i+1).find(i=>!entries.some(e=>e.id===i));
  return { entries: normaliseThemeLibrary([...entries,{id,name,profile}]) };
}
export function renameTheme(raw, id, name) {
  const entries = normaliseThemeLibrary(raw);
  name = cleanThemeName(name);
  if (!name) return { error: "Theme name" };
  if (!entries.some(e=>e.id===id)) return {error:"Could not save theme"};
  if (entries.some(e=>e.id!==id && e.name.toLowerCase()===name.toLowerCase())) return {error:"Theme name already used"};
  return { entries: entries.map(e=>e.id===id?{...e,name}:e) };
}
export function removeTheme(raw,id) { return normaliseThemeLibrary(raw).filter(e=>e.id!==id); }
export function loadTheme(raw,id,revision) {
  const entry=normaliseThemeLibrary(raw).find(e=>e.id===id);
  return entry ? {...cloneAppearance(entry.profile),revision} : null;
}
