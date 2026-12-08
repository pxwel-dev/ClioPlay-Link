// RGB565 is the colour space of both the phone preview and the Carminat.
export const ROLES = [
  "HUD glass", "Menu glass", "Primary text", "Secondary text", "Selection box",
  "Selected text", "Accent", "Selection line", "Border"
];
export const PRESETS = ["Factory default", "Glacier", "Amber", "Amethyst", "Graphite", "Apex", "Viridian", "Petrol", "Voltage", "Rally", "Custom"];
export const CUSTOM_PRESET = PRESETS.length - 1;
export const AP_BYTES = 42;

export const rgb565 = (r, g, b) => ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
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
const presetRoles = [0, 1, 4, 6, 7, 8];
const tints = [
  [
    ["#ecf8ff", "#f3f9ff", "#aac8e6", "#0e3058", "#800e44", "#607b96"],
    ["#081622", "#0a1824", "#183a54", "#8cdcff", "#ff9bd2", "#7d98b8"]
  ],
  [
    ["#fff6e0", "#fff9eb", "#f5d8a2", "#582608", "#6e3000", "#967649"],
    ["#1e140d", "#221811", "#582608", "#ffcc70", "#ffbe5a", "#b8986c"]
  ],
  [
    ["#f8efff", "#fcf5ff", "#dec6f8", "#381662", "#521e70", "#8e6ea6"],
    ["#180f25", "#1c122b", "#3c1c66", "#dec0ff", "#e4afff", "#a789c0"]
  ]
];

const additionalPresets = [
  [
    [
      "#f6f7f8",
      "#eceef1",
      "#161b22",
      "#3c434d",
      "#aeb7c1",
      "#14191f",
      "#343e4b",
      "#202832",
      "#68717d"
    ],
    [
      "#16191e",
      "#202328",
      "#f7f9fc",
      "#c7ced8",
      "#48515d",
      "#ffffff",
      "#d9e2ed",
      "#f4f7fa",
      "#818c99"
    ]
  ],
  [
    [
      "#fff3f1",
      "#fff8f6",
      "#2d1015",
      "#5b3438",
      "#f1bdba",
      "#2e0e14",
      "#881a2c",
      "#6a1021",
      "#b36a70"
    ],
    [
      "#250b12",
      "#2e1017",
      "#fff4f4",
      "#edcbd0",
      "#651427",
      "#ffffff",
      "#ff9da8",
      "#ffbfc6",
      "#b06876"
    ]
  ],
  [
    [
      "#edf8ed",
      "#f3faf0",
      "#112b1d",
      "#344d37",
      "#c1d8b7",
      "#14281c",
      "#164a28",
      "#26471d",
      "#7c986f"
    ],
    [
      "#0b2116",
      "#11291c",
      "#f2f9eb",
      "#cce1cb",
      "#224f31",
      "#ffffff",
      "#a9e8ac",
      "#d5ed92",
      "#729b79"
    ]
  ],
  [
    [
      "#eaf9f7",
      "#f0f9fa",
      "#082d33",
      "#304d53",
      "#a4d8d5",
      "#092d32",
      "#005260",
      "#00434e",
      "#5b9298"
    ],
    [
      "#071f26",
      "#0d2930",
      "#effdff",
      "#bde4e5",
      "#12505d",
      "#ffffff",
      "#65e5da",
      "#9bf8eb",
      "#5fadb0"
    ]
  ],
  [
    [
      "#f7fae7",
      "#fbfcef",
      "#20270c",
      "#414b20",
      "#cbe58c",
      "#202b09",
      "#435706",
      "#374701",
      "#879d46"
    ],
    [
      "#171c10",
      "#212619",
      "#f6fce6",
      "#d8e5ba",
      "#394c13",
      "#ffffff",
      "#d0ff54",
      "#eaff94",
      "#90a755"
    ]
  ],
  [
    [
      "#eff5ff",
      "#f6f8ff",
      "#101d38",
      "#35435d",
      "#a9c7fa",
      "#112340",
      "#154594",
      "#943d06",
      "#6887b4"
    ],
    [
      "#0c1730",
      "#142341",
      "#f2f6ff",
      "#d0def6",
      "#193e79",
      "#ffffff",
      "#9ac7ff",
      "#ffbb77",
      "#6e8bb8"
    ]
  ]
];
export function preset(index = 0, revision = 0) {
  if (Number.isInteger(index) && index >= 4 && index < CUSTOM_PRESET) {
    return { revision, enabled: true, colors: additionalPresets[index - 4].map(mode => mode.map(fromHex)) };
  }
  const colours = factory.map(mode => mode.map(fromHex));
  const overrides = tints[index - 1];
  if (overrides) {
    overrides.forEach((mode, modeIndex) => mode.forEach((value, index) => {
      colours[modeIndex][presetRoles[index]] = fromHex(value);
    }));
  }
  return { revision, enabled: Boolean(overrides), colors: colours };
}

export function focusNeedsMark(colours) {
  return [0, 1].some(surface => [0, 65535].some(backdrop =>
    !contrast(colours[4], mix(colours[surface], backdrop, 14), 15)
  ));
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
export const cloneAppearance = profile => ({ ...profile, colors: profile.colors.map(mode => mode.slice()) });
export const equalAppearance = (a, b) => Boolean(a && b && a.enabled === b.enabled &&
  Array.isArray(a.colors) && a.colors.length === 2 && Array.isArray(b.colors) && b.colors.length === 2 &&
  a.colors.every((mode, i) => Array.isArray(mode) && mode.length === ROLES.length &&
    Array.isArray(b.colors[i]) && b.colors[i].length === ROLES.length &&
    mode.every((colour, j) => colour === b.colors[i][j])));
const factoryPreview = [
  [rgb565(247, 251, 255), rgb565(247, 251, 255), 0x1146, 0x534e, 0x039b, 0xffff, 0x039b, 0xe150, rgb565(128, 151, 174)],
  [rgb565(13, 21, 33), rgb565(13, 21, 33), 0xf7bf, 0x9d76, 0x1a2b, 0xffff, 0x64ff, 0xfb36, rgb565(125, 152, 184)]
];
export const previewColours = (profile, mode) => profile.enabled ? profile.colors[mode] : factoryPreview[mode];
export function presetIndex(profile) {
  if (!profile.enabled) return 0;
  for (let i = 0; i < CUSTOM_PRESET; i++) if (equalAppearance(profile, preset(i))) return i;
  return CUSTOM_PRESET;
}
export function packAppearance(profile) {
  if (!validAppearance(profile)) throw Error("Invalid or low-contrast appearance");
  const bytes = new Uint8Array(AP_BYTES);
  const view = new DataView(bytes.buffer);
  bytes[0] = 1;
  bytes[1] = Number(profile.enabled);
  view.setUint32(2, profile.revision, true);
  profile.colors.flat().forEach((colour, i) => view.setUint16(6 + 2 * i, colour, true));
  return bytes;
}
export function unpackAppearance(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length !== AP_BYTES || bytes[0] !== 1 || bytes[1] > 1) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const profile = {
    revision: view.getUint32(2, true),
    enabled: Boolean(bytes[1]),
    colors: [0, 1].map(mode => Array.from({ length: ROLES.length }, (_, i) =>
      view.getUint16(6 + 2 * (mode * ROLES.length + i), true)
    ))
  };
  return validAppearance(profile) ? profile : null;
}
export function mergeAppearance(draft, base, incoming, localEdit = false) {
  if (!validAppearance(incoming)) return { draft, base, conflict: false };
  if (!validAppearance(draft) || (!base && !localEdit && !draft.enabled) || equalAppearance(draft, base) || equalAppearance(draft, incoming)) {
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
  for (const key of [...keys, "--panel-solid", "--panel2", "--bg-elev", "--bg", "--accent-ink"]) {
    root.style.removeProperty(key);
  }
  root.removeAttribute("data-custom-appearance");
  root.removeAttribute("data-appearance-focus-mark");
  if (!validAppearance(profile) || !profile.enabled) return;
  const palette = profile.colors[dark ? 1 : 0];
  const colours = palette.map(toHex);
  keys.forEach((key, i) => root.style.setProperty(key, colours[i]));
  root.setAttribute("data-custom-appearance", "1");
  if (focusNeedsMark(palette)) root.setAttribute("data-appearance-focus-mark", "1");
  root.style.setProperty("--panel", `color-mix(in srgb, ${colours[1]} 88%, transparent)`);
  const backdrop = dark ? 0 : 65535;
  root.style.setProperty("--panel-solid", colours[1]);
  root.style.setProperty("--panel2", toHex(mix(palette[1], dark ? 65535 : 0, 15)));
  root.style.setProperty("--bg-elev", toHex(mix(palette[1], backdrop, 15)));
  root.style.setProperty("--bg", toHex(mix(palette[1], backdrop, 14)));
  root.style.setProperty("--accent-ink", contrast(palette[6], 0, 45) ? "#000000" : "#ffffff");
}

// Saved theme snapshots are independent of the revision-checked active palette.
export const THEME_LIBRARY_MAX = 8;
export function cleanThemeName(value) {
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
        !validAppearance(entry.profile) || !entry.profile.enabled ||
        result.some(item => item.id === entry.id || item.name.toLowerCase() === name.toLowerCase())) continue;
    result.push({ id: entry.id, name, profile: { revision: 0, enabled: true, colors: entry.profile.colors.map(mode=>mode.slice()) } });
  }
  return result.sort((a,b) => a.id - b.id);
}
export function addTheme(raw, name, profile) {
  const entries = normaliseThemeLibrary(raw);
  name = cleanThemeName(name);
  if (!validAppearance(profile) || !profile.enabled) return { error: "Choose a custom palette first" };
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
