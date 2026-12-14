/** Spatial compression of a single, same-time H2 bank.
 * No network, storage or history access.
 * A geometric radius is a planning budget, never an accuracy guarantee. */
import { distanceKm } from './adaptive-weather.js';
import {decodeH2,encodeH2,unpackH2,H2_WIDTH,h2Coordinates as coord,h2Uint} from './forecast-h2.js';
export const LOCAL_SUPPORT_KM=Object.freeze([100,75,60,25,35,50,50]);
const HAZARD_SUPPORT_KM=Object.freeze([35,50,50,35,25,60]);
const limit=(x,msg)=>{if(!x)throw new RangeError(msg);};
const nearest=(ds,chosen)=>chosen.reduce((best,i)=>best===-1||ds[i]<ds[best]||ds[i]===ds[best]&&i<best?i:best,-1);
/** Select from already fetched candidate records. Geometry can use one anchor
 * if it covers all supplied route samples. No minimum of two, no mandatory
 * endpoint forecasts when an interior anchor covers both endpoints.
 * Greedy cover then weather refinement; not a guaranteed global minimum.
 * Caller must supply adequately sampled route, and report gaps between samples.
 * A bank may be habitual only with explicit permission. No mixing banks.
 * Explicit maxFetchSkewSec <=60 permits aligned issue/start batches; original
 * retrieval timestamps retained, never rewritten. Default exact batch. */
function selectForecast(snapshot,points,{radiusKm=50,adaptive=false,maxAnchors=16,habitualAllowed=false,maxFetchSkewSec=0}={}){
 const rows=decodeH2(snapshot);limit(rows.length>=1&&Array.isArray(points)&&points.length>=1&&points.length<=4096&&Number.isFinite(radiusKm)&&radiusKm>0&&radiusKm<=150&&Number.isInteger(maxAnchors)&&maxAnchors>=1&&maxAnchors<=16,'spatial limits');
 const meta=r=>[h2Uint(r,16),h2Uint(r,20),r[24]].join(','),times=rows.map(r=>h2Uint(r,12));
 limit(Number.isInteger(maxFetchSkewSec)&&maxFetchSkewSec>=0&&maxFetchSkewSec<=60&&Math.max(...times)-Math.min(...times)<=maxFetchSkewSec&&rows.every(r=>meta(r)===meta(rows[0]))&&(rows[0][24]===1||habitualAllowed===true),'aligned batch/bank or consent');
 const cs=rows.map(coord),dist=points.map(p=>cs.map(q=>distanceKm(p,q))),cd=cs.map(p=>cs.map(q=>distanceKm(p,q)));
 const chosen=[];let mins=dist.map(()=>Infinity);
 const add=i=>{chosen.push(i);mins=mins.map((d,k)=>Math.min(d,dist[k][i]));};
 const cap=Math.min(maxAnchors,rows.length);
 while(chosen.length<cap){
  let best=-1,score=-1,cost=Infinity;
  for(let i=0;i<rows.length;i++)if(!chosen.includes(i)){
   let gain=0,sum=0;for(let k=0;k<dist.length;k++){if(mins[k]>radiusKm&&dist[k][i]<=radiusKm)gain++;sum+=Math.min(mins[k],dist[k][i]);}
   if(gain>score||gain===score&&sum<cost){best=i;score=gain;cost=sum;}
  }
  if(chosen.length&&score===0)break;add(best);
 }
 const failed=(indices)=>rows.map((r,i)=>{const j=nearest(cd[i],indices);return !indices.includes(i)&&(cd[i][j]>radiusKm||!comparableH2Forecast(r,rows[j],cd[i][j]))?i:-1;}).filter(i=>i>=0);
 if(adaptive)while(chosen.length<cap){const bad=failed(chosen);if(!bad.length)break;bad.sort((a,b)=>cd[b][nearest(cd[b],chosen)]-cd[a][nearest(cd[a],chosen)]||a-b);add(bad[0]);}
 // Remove redundant anchors without reducing sampled coverage or losing the
 // achieved candidate-compatibility set. Never assume coverage in between.
 const covered=indices=>dist.map(ds=>ds[nearest(ds,indices)]<=radiusKm);
 for(let k=chosen.length-1;k>=0&&chosen.length>1;k--){const trial=chosen.filter((_,i)=>i!==k),before=covered(chosen),after=covered(trial);if(before.some((x,i)=>x&&!after[i]))continue;if(adaptive){const bad=new Set(failed(chosen));if(failed(trial).some(i=>!bad.has(i)))continue;}chosen.splice(k,1);}
 mins=dist.map(ds=>ds[nearest(ds,chosen)]);const bad=adaptive?failed(chosen):null;
 const out=encodeH2(chosen.map(i=>rows[i]));
 return {snapshot:out,indices:chosen,maxDistanceKm:Math.max(...mins),fractionCovered:mins.filter(d=>d<=radiusKm).length/mins.length,uncoveredQueries:mins.filter(d=>d>radiusKm).length,unrepresentedCandidates:bad?.length??null,bytes:out.length,packets:Math.ceil(out.length/60)+3};
}

/** Same frozen greedy geometry and continuous tolerances. Refined bands and
 * hourly flags must match exactly; no coarse projections or invented hours.
 * More conservative than WFC2; packet/coverage cost requires new measurement. */
export function comparableH2Forecast(a,b,d){
 if(!Number.isFinite(d)||d<0)return false;
 const x=unpackH2(a),y=unpackH2(b),tol=[3,3,5,0,0,4,0];
 for(let i=0;i<25;i++){const ha=x[7][i],hb=y[7][i];if(ha!==hb||ha&64)return false;for(let k=0;k<6;k++)if((ha&(1<<k))&&d>HAZARD_SUPPORT_KM[k])return false;}
 for(let f=0;f<7;f++)for(let i=0;i<x[f].length;i++){const a=x[f][i],b=y[f][i],missing=(1<<H2_WIDTH[f])-1;if(a===missing||b===missing||f===0&&(a===253||b===253)){if(a!==b)return false;}else if(Math.abs(a-b)>tol[f])return false;}
 return true;
}
export function selectSpatialH2Forecast(snapshot,points,options){return selectForecast(snapshot,points,options);}
