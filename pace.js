// CS1 TLV 08 v1. Values are native Q8 time ratios, never recomputed from pace.
export function decodePaceDetails(bytes) {
  if (bytes.length !== 107 || bytes[0] !== 1 || bytes[1] !== 8 || bytes[2] > 2) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const rows = [];
  for (let id = 0; id < 8; id++) {
    const p = 3 + id * 13;
    const flags = bytes[p + 1];
    const rawQ8 = v.getUint16(p + 2, true), count = v.getUint16(p + 4, true);
    const warmQ8 = v.getUint16(p + 6, true), coldQ8 = v.getUint16(p + 8, true);
    const coldCount = v.getUint16(p + 10, true);
    if (bytes[p] !== id || flags & ~3 || bytes[p + 12] || rawQ8 < 180 || rawQ8 > 512 ||
        warmQ8 < 230 || warmQ8 > 384 || coldQ8 < warmQ8 || coldQ8 > 384 ||
        (count < 4 && warmQ8 !== 256) || (!count && rawQ8 !== 256) ||
        (coldCount < 3 && coldQ8 !== warmQ8)) return null;
    rows.push({ id, rawQ8, count, warmQ8, coldQ8, coldCount, warmCap: !!(flags & 1), coldCap: !!(flags & 2) });
  }
  return { temperature: bytes[2], rows };
}
export const PACE_GROUPS = [["pace_motorway", [1]], ["pace_aroad", [2, 3]], ["pace_broad", [4, 5]], ["pace_local", [6, 7]], ["pace_roundabouts", [0]]];
export function supportKey(count) {
  return count === 0 ? "pace_not_learned" : count < 4 ? "pace_collecting" : count < 32 ? "pace_active" : "pace_established";
}
export function signedPercent(value) {
  const n = Math.round(value * 10) / 10;
  return `${n > 0 ? "+" : ""}${n}%`;
}
export function paceDisplay(row) {
  return { observed: row.count ? signedPercent(100 * 256 / row.rawQ8 - 100) : null,
    warm: signedPercent(100 * row.warmQ8 / 256 - 100), cold: signedPercent(100 * row.coldQ8 / 256 - 100),
    support: supportKey(row.count) };
}
