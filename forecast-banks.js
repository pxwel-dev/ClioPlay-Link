/** H2 bank arbitration. No requests, storage,
 * transport, automatic history use or implicit dynamic eviction. */
import {decodeH2,encodeH2,h2Uint as u,sameH2Bytes as same,h2Identity as match,h2Expiry} from './forecast-h2.js';
const usable=(r,t)=>u(r,12)<=t&&t<=h2Expiry(r);
const newer=(a,b)=>u(b,12)>=u(a,12)&&(!u(a,16)||u(b,16)>=u(a,16))&&(u(b,12)!==u(a,12)||same(a.subarray(0,24),b.subarray(0,24))&&same(a.subarray(25),b.subarray(25)));
export function planH2Banks(live,incoming,{now,habitualAllowed=false,replaceDynamic=false}={}){
 const invalid=()=>({status:'invalid',snapshot:null});
 try{
  if(!Number.isInteger(now)||now<1577836800||now>4102444799)return invalid();
  const rows=decodeH2(live).map(r=>({r,requested:false}));
  if(rows.some(({r})=>r[24]===2&&habitualAllowed!==true||u(r,12)>now))return invalid();
  for(const r of decodeH2(incoming)){
   if(r[24]===2&&habitualAllowed!==true||!usable(r,now))return invalid();
   const j=rows.findIndex(({r:a})=>match(a,r));
   if(j>=0){const a=rows[j].r;if(!same(a.subarray(0,12),r.subarray(0,12)))return invalid();if(a[24]===1&&r[24]===2)continue;if(!newer(a,r))return invalid();rows[j]={r,requested:true};}
   else rows.push({r,requested:true});
  }
  const dynamic=rows.filter(({r})=>r[24]===1&&usable(r,now)).length;
  if(dynamic>16&&replaceDynamic!==true)return {status:'dynamic-capacity',snapshot:null};
  rows.sort(({r:a},{r:b})=>a[24]-b[24]||(a[24]===1?u(a,0)-u(b,0):u(b,12)-u(a,12)||u(a,0)-u(b,0)));
  const out=[];let h=0;for(const {r,requested} of rows){if(out.length===16)break;if(!usable(r,now))continue;if(r[24]===1){if(dynamic>16&&!requested)continue;}else{if(h>=8)continue;h++;}out.push(r);}
  return {status:'ok',snapshot:encodeH2(out)};
 }catch{return invalid();}
}

export function revokeH2Bank(live){return encodeH2(decodeH2(live).filter(r=>r[24]===1));}
