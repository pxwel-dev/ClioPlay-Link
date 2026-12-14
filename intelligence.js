// Read-only CS1 TLV 0x0b v1. Native prediction values; no independent phone estimator.
const INTELLIGENCE_BYTES = 252;
const CONTEXT_BASE_DS = Object.freeze([30, 100, 300]);
const Q20 = 1048576;
const rowOffset = c => 44 + c * 26;
export function decodeIntelligence(input) {
  if (!(input instanceof Uint8Array) && !(Array.isArray(input) && input.every(x => Number.isInteger(x) && x >= 0 && x <= 255))) return null;
  if (input.length !== INTELLIGENCE_BYTES) return null;
  const b = input instanceof Uint8Array ? input : Uint8Array.from(input);
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), u32 = p => v.getUint32(p, true), u16 = p => v.getUint16(p, true);
  const flags = b[1], count = u32(2), weather = !!(flags & 2);
  if (b[0] !== 1 || !(flags & 1) || flags & ~15 || b[43] || (!weather && (flags & 8))) return null;
  let route = null, outlook = null;
  if (flags & 4) {
    const nominal = u32(6), active = u32(10), historical = u32(14), context = u32(18), j2 = u32(22), a7 = u32(26);
    if (!count || !nominal || !active || !historical || [nominal,active,historical].includes(0xffffffff) || context > nominal || context * 5 < nominal * 4 || j2 + a7 > context || (!weather && a7) || (!j2 && !a7 && active !== historical)) return null;
    route = { nominal, active, historical, context, j2, a7 };
  } else if (b.subarray(6,30).some(Boolean)) return null;
  if (flags & 8) {
    const total = u32(30), rain = u32(34), offset = u32(38), kind = b[42];
    if (!total || rain > total || kind > 7 || offset > total || (!kind && offset)) return null;
    outlook = { total, rain, offset, kind };
  } else if (b.subarray(30,43).some(Boolean)) return null;
  const rows = [];
  for (let id=0; id<8; id++) {
    const p=rowOffset(id), raw=u32(p), journeys=u32(p+4), contexts=[], bins=[];
    if (journeys > count || raw > 1800*Q20 || (!journeys && raw) || (journeys && !raw)) return null;
    for (let k=0;k<3;k++) {
      const q=p+8+3*k, support=b[q], ds=u16(q+1), base=CONTEXT_BASE_DS[k];
      if (support > Math.min(journeys,32) || ds < Math.round(base*230/256) || ds > base*2 || (!count && ds!==base)) return null;
      contexts.push({support,ds,base});
      const w=p+17+3*k, n=b[w], factor=u16(w+1);
      if (n>32 || (!weather && (n || factor)) || (factor && (n<3 || factor<3072 || factor>5120))) return null;
      bins.push({support:n,factor});
    }
    if (bins.some((bin,k)=>bin.factor && !bins.some((other,j)=>j!==k&&other.support>=3))) return null;
    rows.push({id,raw,journeys,contexts,bins});
  }
  return {count,weather,route,outlook,rows};
}
// Revocation strips all A7 and outlook evidence plus the entire route snapshot
// (which may depend on weather). Re-enabling never restores deleted bytes.
export function redactIntelligenceWeather(input) {
  if (!decodeIntelligence(input)) return null;
  const b=Uint8Array.from(input);
  if (!(b[1]&2)) return Array.from(b);
  b[1]=1; b.fill(0,6,44);
  for(let c=0;c<8;c++)b.fill(0,rowOffset(c)+17,rowOffset(c)+26);
  return Array.from(b);
}
export function intelligenceSnapshot(input, history, weather) {
  if (!history || !decodeIntelligence(input)) return null;
  return weather ? Array.from(input) : redactIntelligenceWeather(input);
}
