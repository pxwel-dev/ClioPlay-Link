/** Opt-in Open-Meteo acquisition and shared route geometry. No automatic
 * requests, history access, persistent storage, or live navigation side effects. */
const HOURS = Object.freeze([0,1,2,3,4,5,6,9,12,15,18,21,24,30,36,42,48]);
const NAMES = ['temperature_2m','wind_speed_10m','wind_gusts_10m','visibility','precipitation','precipitation_probability','weather_code'];
const UNITS = ['°C','km/h','km/h','m','mm','%','wmo code'];
const LIMITS = [[-900,650],[0,4000],[0,4000],[0,10000],[0,50000],[0,100],[0,7]];
const SCALES = [10,10,10,.1,100,1,1];
const CODES = new Map([[0,0],[1,1],[2,1],[3,1],[45,2],[48,2],[51,3],[53,3],[55,3],[56,7],[57,7],[61,3],[63,3],[65,4],[66,7],[67,7],[71,5],[73,5],[75,5],[77,5],[80,3],[81,3],[82,4],[85,5],[86,5],[95,6],[96,6],[99,6]]);
export const forecastUtc = n => Number.isInteger(n)&&n>=1577836800&&n<=4102444799;
function requireThat(ok, message) { if (!ok) throw new RangeError(message); }
function roundEven(x) { const i=Math.floor(x), f=x-i; return f===.5 ? i+(i%2!==0) : Math.round(x); }
function point(p) {
  requireThat(Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&Math.abs(p[0])<=90&&Math.abs(p[1])<=180,'coordinates');
  return [p[0],p[1]===180?-180:p[1]];
}
export function distanceKm(a,b) {
  a=point(a); b=point(b); const r=Math.PI/180, x=a[0]*r,y=b[0]*r,d=(b[1]-a[1])*r;
  return 12742*Math.asin(Math.sqrt(Math.max(0,Math.min(1,Math.sin((y-x)/2)**2+Math.cos(x)*Math.cos(y)*Math.sin(d/2)**2))));
}
function grid(p) { return point(point(p).map(x=>roundEven(x*100)/100)); }
function interp(a,b,f) {
  const r=Math.PI/180, vec=p=>[Math.cos(p[0]*r)*Math.cos(p[1]*r),Math.cos(p[0]*r)*Math.sin(p[1]*r),Math.sin(p[0]*r)];
  const u=vec(a),v=vec(b),angle=Math.acos(Math.max(-1,Math.min(1,u.reduce((s,x,i)=>s+x*v[i],0))));
  if(angle<1e-8)return a; requireThat(Math.PI-angle>=1e-6,'antipodal route');
  const w=u.map((x,i)=>(Math.sin((1-f)*angle)*x+Math.sin(f*angle)*v[i])/Math.sin(angle));
  return point([Math.atan2(w[2],Math.hypot(w[0],w[1]))/r,Math.atan2(w[1],w[0])/r]);
}
export function sampleForecastRoute(route){
  requireThat(Array.isArray(route)&&route.length>=1&&route.length<=10000,'route limits');
  route=route.map(point); const samples=[route[0]];
  for(let i=1;i<route.length;i++) {const n=Math.max(1,Math.ceil(distanceKm(route[i-1],route[i])/10));requireThat(samples.length+n<=4096,'sampling budget');for(let k=1;k<=n;k++)samples.push(interp(route[i-1],route[i],k/n));}
  return samples;
}
export function crc32(...parts){let c=0xffffffff;for(const part of parts)for(const b of part){c^=b;for(let j=0;j<8;j++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (~c)>>>0;}
function view(b){return new DataView(b.buffer,b.byteOffset,b.byteLength);}
// Preserve existing 48-hour provider acceptance and conflict checks. These
// coarse validation knots never become a transmitted or persisted forecast.
function validateAnchor(a){
  requireThat(Number.isInteger(a.id)&&a.id>0&&a.id<=0xffffffff&&Number.isInteger(a.lat_e4)&&Math.abs(a.lat_e4)<=900000&&Number.isInteger(a.lon_e4)&&a.lon_e4>=-1800000&&a.lon_e4<1800000&&forecastUtc(a.fetched)&&forecastUtc(a.start)&&a.start%3600===0&&a.fetched>=a.start&&a.fetched-a.start<3600&&a.start+172800<=4102444799&&(a.issue===0||forecastUtc(a.issue)&&a.issue<=a.fetched)&&[1,2].includes(a.bank)&&Array.isArray(a.knots)&&a.knots.length===17,'anchor metadata');
  let any=false;
  Array.from(a.knots).forEach((k,i)=>{requireThat(Array.isArray(k)&&k.length===7&&(i!==0||k[4]===null),'knot shape');Array.from(k).forEach((x,j)=>{if(x===null)return;requireThat(Number.isInteger(x)&&x>=LIMITS[j][0]&&x<=LIMITS[j][1],'knot value');any=true;});});requireThat(any,'empty anchor');
}
function sameAnchor(a,b){return ['id','lat_e4','lon_e4','fetched','issue','start','bank'].every(k=>a[k]===b[k])&&a.knots.every((k,i)=>k.every((x,j)=>x===b.knots[i][j]));}
function validateAnchors(anchors){requireThat(Array.isArray(anchors)&&anchors.length<=16&&new Set(anchors.map(a=>a.id)).size===anchors.length&&new Set(anchors.map(a=>`${a.lat_e4},${a.lon_e4}`)).size===anchors.length,'duplicate or capacity');anchors.forEach(validateAnchor);}
export function normalizeForecast(response,requested,fetched,{bank=1,habitualAllowed=false,includeHourly=false}={}){
  requireThat(bank===1||bank===2&&habitualAllowed===true,'habitual consent');requireThat(forecastUtc(fetched)&&response?.utc_offset_seconds===0,'UTC');const p=point([response.latitude,response.longitude]);requireThat(distanceKm(p,requested)<=50,'provider grid');const lat_e4=roundEven(p[0]*10000);let lon_e4=roundEven(p[1]*10000);if(lon_e4===1800000)lon_e4=-1800000;const coords=new Uint8Array(8);view(coords).setInt32(0,lat_e4,true);view(coords).setInt32(4,lon_e4,true);
  const h=response.hourly,u=response.hourly_units,ts=h?.time;requireThat(u?.time==='unixtime'&&Array.isArray(ts)&&ts.length>=1&&ts.length<=240&&ts.every((t,i)=>forecastUtc(t)&&t%3600===0&&(!i||t>ts[i-1])),'hour axis');NAMES.forEach((n,j)=>{if(n in h)requireThat(u[n]===UNITS[j]&&Array.isArray(h[n])&&h[n].length===ts.length,'field shape/unit');});
  const index=new Map(ts.map((t,i)=>[t,i])),start=fetched-fetched%3600;const val=(j,t)=>{const x=h[NAMES[j]]?.[index.get(t)];return Number.isFinite(x)?x:null;};const quant=(j,x)=>{if(x===null)return null;if(j===6)return CODES.get(x)??null;const y=x*SCALES[j];return y>=LIMITS[j][0]&&y<=LIMITS[j][1]?roundEven(y):null;};let skippedSevere=0;
  const knots=HOURS.map((hour,i)=>{const k=NAMES.map((_,j)=>quant(j,val(j,start+hour*3600)));k[4]=null;if(i){const rain=[];for(let q=HOURS[i-1]+1;q<=hour;q++){rain.push(val(4,start+q*3600));if(q!==hour&&[4,5,6,7].includes(quant(6,val(6,start+q*3600))))skippedSevere++;}if(rain.every(x=>x!==null&&x>=0&&x<=500))k[4]=quant(4,rain.reduce((s,x)=>s+x,0)/rain.length);}return k;});
  const anchor={id:crc32(coords)||1,lat_e4,lon_e4,fetched,issue:0,start,bank,knots};validateAnchor(anchor);
  // H2 input: preserve original valid physical values,
  // including hourly precipitation before interval averaging. No storage/fetch.
  const hourly=includeHourly?Array.from({length:25},(_,hour)=>NAMES.map((_,j)=>{const x=val(j,start+hour*3600);return quant(j,x)===null?null:j===6?quant(j,x):x;})):null;
  return {anchor,skippedSevere,...(includeHourly?{hourly}: {})};
}
/** Explicit caller permission, rechecked after network; separate dynamic and habitual
 * calls prevent a habitual opt-out from being silently bundled. No cache or logging. */
export async function fetchForecastBank(points,{bank=1,isOnlineAllowed=()=>false,isHabitualAllowed=()=>false,fetcher=globalThis.fetch,now=()=>Math.floor(Date.now()/1000),signal,includeHourly=false}={}){
  const allowed=()=>isOnlineAllowed()===true&&(bank===1||bank===2&&isHabitualAllowed()===true)&&!signal?.aborted;
  if(!allowed())return {status:'denied',anchors:[],failed:0,skippedSevere:0};
  requireThat(Array.isArray(points)&&points.length>=1&&points.length<=(bank===2?8:16),'request capacity');const ps=points.map(grid);requireThat(new Set(ps.map(String)).size===ps.length,'duplicate request');const start=now();requireThat(forecastUtc(start),'phone time');
  const url=new URL('https://api.open-meteo.com/v1/forecast');for(const [k,v] of Object.entries({latitude:ps.map(p=>p[0].toFixed(2)).join(','),longitude:ps.map(p=>p[1].toFixed(2)).join(','),hourly:NAMES.join(','),timezone:'GMT',timeformat:'unixtime',forecast_days:'3',temperature_unit:'celsius',wind_speed_unit:'kmh',precipitation_unit:'mm'}))url.searchParams.set(k,v);
  const controller=new AbortController(),abort=()=>controller.abort();signal?.addEventListener('abort',abort,{once:true});const timer=setTimeout(abort,20000);
  // Diagnostic counters only: never retain URLs, coordinates, bodies or raw exceptions.
  const diag={requested:ps.length,received:0,accepted:0,duplicateConflicts:0,validation:{},httpStatus:0,reason:'network',elapsedMs:0};
  const started=performance.now(),done=()=>({...diag,elapsedMs:Math.round(performance.now()-started)});
  const validationReason=e=>['UTC','provider grid','hour axis','field shape/unit','anchor metadata','empty anchor','knot shape','knot value','coordinates'].includes(e?.message)?e.message:'invalid-record';
  try{if(!allowed())return {status:'denied',anchors:[],failed:0,skippedSevere:0};const r=await fetcher(url.toString(),{signal:controller.signal,cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'});diag.httpStatus=Number.isInteger(r.status)?r.status:r.ok?200:0;if(!r.ok){diag.reason='http';throw Error('HTTP');}diag.reason='json';const raw=await r.json(),fetched=now();if(!allowed())return {status:'denied',anchors:[],failed:0,skippedSevere:0};diag.reason='clock';if(controller.signal.aborted||!forecastUtc(fetched)||fetched<start||fetched-start>60)throw Error('clock or timeout');const records=Array.isArray(raw)?raw:[raw];diag.received=records.length;diag.reason='response-count';requireThat(records.length===ps.length,'response count');diag.reason='validation';const entries=new Map(),conflict=new Set(),hourly=new Map();let failed=0,skippedSevere=0;
    for(let i=0;i<ps.length;i++){try{const x=normalizeForecast(records[i],ps[i],fetched,{bank,habitualAllowed:bank===2,includeHourly});const a=x.anchor,old=entries.get(a.id);if(conflict.has(a.id)){failed++;continue;}if(old&&(!sameAnchor(old,a)||includeHourly&&JSON.stringify(hourly.get(a.id))!==JSON.stringify(x.hourly))){entries.delete(a.id);hourly.delete(a.id);conflict.add(a.id);diag.duplicateConflicts++;failed+=2;continue;}if(!old){entries.set(a.id,a);if(includeHourly)hourly.set(a.id,x.hourly);skippedSevere+=x.skippedSevere;}}catch(e){failed++;const k=validationReason(e);diag.validation[k]=(diag.validation[k]??0)+1;}}
    const anchors=[...entries.values()];validateAnchors(anchors);diag.accepted=anchors.length;diag.reason=failed?(anchors.length?'partial':'validation'):'ok';return {status:anchors.length?(failed?'partial':'ok'):'failed',anchors,failed,skippedSevere,diagnostics:done(),...(includeHourly?{hourly}: {})};
  }catch(e){if(!allowed())return {status:'denied',anchors:[],failed:0,skippedSevere:0};if(controller.signal.aborted)diag.reason='timeout';else if(e?.message==='Weather provider cooldown')diag.reason='cooldown';return {status:'failed',anchors:[],failed:ps.length,skippedSevere:0,diagnostics:done()};}finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
}
