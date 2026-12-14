/** Frozen H2 representation (WFC3). Separate wire version; no active transfer,
 * storage or network calls. Bands are lower bounds, not unbiased estimates. */
import {crc32,normalizeForecast,forecastUtc as utc} from './adaptive-weather.js';
export const H2_HOURS=Object.freeze([[0,3,6,12,18,24],[0,3,6,12,18,24],[0,1,2,3,6,12,18,24],[0,1,2,3,4,5,6,9,12,15,18,24],[0,1,2,3,4,5,6,9,12,15,18,24],[0,3,6,12,18,24],[0,3,6,12,24],Array.from({length:25},(_,i)=>i)].map(Object.freeze));
export const H2_WIDTH=Object.freeze([8,8,8,5,5,5,4,7]);
const H2_VIS=Object.freeze([0,50,100,150,200,300,400,500,600,750,900,1000,1250,1500,2000,2500,3000,4000,5000,6000,7500,9000,10000,12500,15000,20000,25000,30000,50000,75000,100000]);
const H2_RAIN=Object.freeze([0,1,5,10,20,30,50,75,100,125,150,200,250,300,400,500,600,750,900,1000,1250,1500,1750,2000,2500,3000,4000,5000,10000,20000,50000]);
const H2_MAX=1488;
const check=(x,m)=>{if(!x)throw new RangeError(m);};
const view=b=>new DataView(b.buffer,b.byteOffset,b.byteLength);
/* Shared accessors for validated H2 records. Keep record identity distinct
 * from equality and expiry distinct from the planner's stricter freshness. */
export const sameH2Bytes=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
export const h2Uint=(r,o)=>view(r).getUint32(o,true);
export const h2Coordinates=r=>[view(r).getInt32(4,true)/10000,view(r).getInt32(8,true)/10000];
export const h2Identity=(a,b)=>h2Uint(a,0)===h2Uint(b,0)||sameH2Bytes(a.subarray(4,12),b.subarray(4,12));
export const h2Expiry=r=>Math.min(h2Uint(r,20)+86400,(h2Uint(r,16)||h2Uint(r,12))+86400);
const roundEven=x=>{const i=Math.floor(x);return x-i===.5?i+(i%2!==0):Math.round(x);};
const band=(v,edges)=>{let i=0;while(i+1<edges.length&&edges[i+1]<=v)i++;return i;};
const validCode=(f,v)=>Number.isInteger(v)&&v>=0&&(f===7?v<128:v===(1<<H2_WIDTH[f])-1||v<=[230,200,200,30,30,20,7][f]||f===0&&v===253);
const limits=[[-90,65],[0,400],[0,400],[0,100000],[0,500],[0,100],[0,7]];
function quant(f,x){if(x===null)return (1<<H2_WIDTH[f])-1;switch(f){case 0:return x< -50?253:Math.round(roundEven(x*10)/5)+100;case 1:case 2:return Math.round(roundEven(x*10)/20);case 3:return band(roundEven(x/10)*10,H2_VIS);case 4:return band(roundEven(x*100),H2_RAIN);case 5:return Math.round(roundEven(x)/5);case 6:return x;}}
function hazards(row){const [, ,g,v,r,,c]=row;return (r!==null&&r>=5||c===4?1:0)|(c===5?2:0)|(c===7?4:0)|(c===6?8:0)|(c===2||v!==null&&v<1000?16:0)|(g!==null&&g>=60?32:0)|([g,v,r,c].includes(null)?64:0);}
/** Input uses validated physical units (C, km/h, m, mm/h, %, grouped WMO).
 * Missing explicitly null. Preceding interval rain: any missing hour -> missing. */
export function h2Streams(hourly){check(Array.isArray(hourly)&&hourly.length===25,'hourly shape');for(const row of hourly){check(Array.isArray(row)&&row.length===7,'hour row');for(let f=0;f<7;f++){const v=row[f];check(v===null||Number.isFinite(v)&&v>=limits[f][0]&&v<=limits[f][1]&&(f!==6||Number.isInteger(v)),'hour value');}}
 return H2_HOURS.map((hs,f)=>hs.map((h,i)=>{if(f===7)return hazards(hourly[h]);if(f!==4)return quant(f,hourly[h][f]);if(!i)return 31;const a=hourly.slice(hs[i-1]+1,h+1).map(r=>r[4]);return quant(f,a.includes(null)?null:a.reduce((s,v)=>s+v,0)/a.length);}));}
function metadataValid(r){const v=view(r),f=v.getUint32(12,true),issue=v.getUint32(16,true),start=v.getUint32(20,true);return v.getUint32(0,true)>0&&Math.abs(v.getInt32(4,true))<=900000&&v.getInt32(8,true)>=-1800000&&v.getInt32(8,true)<1800000&&utc(f)&&utc(start)&&start%3600===0&&start<=f&&f-start<3600&&start<=4102444799-86400&&(!issue||utc(issue)&&issue<=f)&&[1,2].includes(r[24])&&r[25]===1&&!r[26]&&!r[27];}
function streamValid(a){check(Array.isArray(a)&&a.length===8,'stream shape');let any=false;for(let f=0;f<8;f++){check(Array.isArray(a[f])&&a[f].length===H2_HOURS[f].length,'stream count');for(const x of a[f]){check(validCode(f,x),'stream code');any||=f===7?(x&63)!==0:x!==(1<<H2_WIDTH[f])-1;}}check(a[4][0]===31&&any,'rain origin or empty record');}
export function unpackH2(r){check(r instanceof Uint8Array&&r.length===92&&metadataValid(r)&&!(r[91]&254),'H2 metadata/padding');let pos=0;const streams=H2_HOURS.map((hs,f)=>hs.map(()=>{let v=0;for(let i=0;i<H2_WIDTH[f];i++,pos++)v|=((r[28+(pos>>3)]>>(pos&7))&1)<<i;return v;}));streamValid(streams);return streams;}
export function packH2(meta,streams){check(meta instanceof Uint8Array&&meta.length===28,'metadata length');streamValid(streams);const r=new Uint8Array(92);r.set(meta);check(metadataValid(r),'metadata');let pos=0;for(let f=0;f<8;f++)for(const v of streams[f])for(let i=0;i<H2_WIDTH[f];i++,pos++)r[28+(pos>>3)]|=((v>>i)&1)<<(pos&7);return r;}
export function encodeH2Record(anchor,hourly){const a=anchor;check(a&&Number.isInteger(a.id)&&a.id>0&&a.id<=0xffffffff&&Number.isInteger(a.lat_e4)&&Math.abs(a.lat_e4)<=900000&&Number.isInteger(a.lon_e4)&&a.lon_e4>=-1800000&&a.lon_e4<1800000&&utc(a.fetched)&&utc(a.start)&&(a.issue===0||utc(a.issue))&&[1,2].includes(a.bank),'metadata values');const m=new Uint8Array(28),v=view(m);v.setUint32(0,a.id,true);v.setInt32(4,a.lat_e4,true);v.setInt32(8,a.lon_e4,true);v.setUint32(12,a.fetched,true);v.setUint32(16,a.issue,true);v.setUint32(20,a.start,true);m[24]=a.bank;m[25]=1;return packH2(m,h2Streams(hourly));}
/** Same provider normalisation, including coordinate checks and consent gate.
 * Call only on the original hourly response: never upsample WFC1/WFC2 knots. */
export function normalizeH2(response,requested,fetched,options={}){const {anchor,hourly}=normalizeForecast(response,requested,fetched,{...options,includeHourly:true});return encodeH2Record(anchor,hourly);}
export function encodeH2(records){check(Array.isArray(records)&&records.length<=16,'capacity');const b=new Uint8Array(16+92*records.length),v=view(b),ids=new Set(),loc=new Set();b.set([87,70,67,51,3,records.length]);v.setUint32(8,b.length-16,true);for(let i=0;i<records.length;i++){const r=records[i];unpackH2(r);const rv=view(r),id=rv.getUint32(0,true),k=`${rv.getInt32(4,true)},${rv.getInt32(8,true)}`;check(!ids.has(id)&&!loc.has(k),'duplicate');ids.add(id);loc.add(k);b.set(r,16+92*i);}v.setUint32(12,crc32(b.subarray(0,12),b.subarray(16)),true);return b;}
export function decodeH2(b){check(b instanceof Uint8Array&&b.length>=16&&b.length<=H2_MAX,'size');const v=view(b),n=b[5];check(sameH2Bytes(b.subarray(0,5),[87,70,67,51,3])&&n<=16&&!b[6]&&!b[7]&&b.length===16+92*n&&v.getUint32(8,true)===b.length-16&&v.getUint32(12,true)===crc32(b.subarray(0,12),b.subarray(16)),'header');const records=Array.from({length:n},(_,i)=>b.slice(16+92*i,108+92*i));check(sameH2Bytes(encodeH2(records),b),'canonical');return records;}
