// Shared ClioPlay 4.3 appearance schema. RGB565 is the canonical colour space.
export const ROLES = ['HUD glass','Menu glass','Primary text','Secondary text','Selection box','Selected text','Accent','Selection line','Border'];
export const AP_BYTES=42;
export const rgb565=(r,g,b)=>((r>>3)<<11)|((g>>2)<<5)|(b>>3);
const chan=(c,k)=>{const v=k===0?(c>>11)&31:k===1?(c>>5)&63:c&31;return k===1?(v<<2)|(v>>4):(v<<3)|(v>>2);};
export const toHex=c=>'#'+[0,1,2].map(k=>chan(c,k).toString(16).padStart(2,'0')).join('');
export function fromHex(s){if(!/^#[0-9a-f]{6}$/i.test(s))throw Error('Invalid colour');return rgb565(...s.slice(1).match(/../g).map(x=>parseInt(x,16)));}
const mix=(a,b,q)=>rgb565(...[0,1,2].map(k=>(chan(a,k)*q+chan(b,k)*(16-q)+8)>>4));
const linear=Array.from({length:256},(_,x)=>Math.round(10000*(x/255<=.04045?x/255/12.92:((x/255+.055)/1.055)**2.4)));
const lum=c=>Math.floor((2126*linear[chan(c,0)]+7152*linear[chan(c,1)]+722*linear[chan(c,2)]+5000)/10000);
const contrast=(a,b,ratio)=>{const x=lum(a)+500,y=lum(b)+500;return Math.max(x,y)*10>=Math.min(x,y)*ratio;};
export function preset(index=0,revision=0){
 const colors=[['#f8fcff','#f8fcff','#08141e','#1c2c3a','#aac8e6','#08141e','#0e3058','#800e44','#607080'],['#081018','#081018','#ffffff','#e0e8f0','#183a54','#ffffff','#8cdcff','#ff9bd2','#7d98b8']].map(a=>a.map(fromHex));
 if(index===2){for(const [m,f,a,l] of [[0,'#f5d8a2','#582608','#6e3000'],[1,'#582608','#ffcc70','#ffbe5a']]){colors[m][4]=fromHex(f);colors[m][6]=fromHex(a);colors[m][7]=fromHex(l);}}
 if(index===3){for(const [m,f,a,l] of [[0,'#dec6f8','#381662','#521e70'],[1,'#3c1c66','#dec0ff','#e4afff']]){colors[m][4]=fromHex(f);colors[m][6]=fromHex(a);colors[m][7]=fromHex(l);}}
 return {revision,enabled:index!==0,colors};
}
export function validAppearance(p){
 if(!p||typeof p.enabled!=='boolean'||!Number.isInteger(p.revision)||p.revision<0||p.revision>0xffffffff||!Array.isArray(p.colors)||p.colors.length!==2)return false;
 for(const [mode,c] of p.colors.entries()){if(!Array.isArray(c)||c.length!==9||c.some(x=>!Number.isInteger(x)||x<0||x>65535)||(!contrast(c[4],c[5],45)||!contrast(c[4],c[7],30)))return false;for(let s=0;s<2;s++)if(mode?lum(c[s])>1600:lum(c[s])<7000)return false;for(let s=0;s<2;s++)for(const b of [0,65535]){const bg=mix(c[s],b,14);if(!contrast(bg,c[2],45)||!contrast(bg,c[3],45)||!contrast(bg,c[6],45)||!contrast(bg,c[7],30))return false;}}
 return true;
}
export const equalAppearance=(a,b)=>!!a&&!!b&&a.enabled===b.enabled&&JSON.stringify(a.colors)===JSON.stringify(b.colors);
export function packAppearance(p){if(!validAppearance(p))throw Error('Invalid or low-contrast appearance');const out=new Uint8Array(AP_BYTES),v=new DataView(out.buffer);out[0]=1;out[1]=Number(p.enabled);v.setUint32(2,p.revision,true);p.colors.flat().forEach((c,i)=>v.setUint16(6+2*i,c,true));return out;}
export function unpackAppearance(bytes){if(!(bytes instanceof Uint8Array)||bytes.length!==AP_BYTES||bytes[0]!==1||bytes[1]>1)return null;const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);const p={revision:v.getUint32(2,true),enabled:!!bytes[1],colors:[0,1].map(m=>Array.from({length:9},(_,i)=>v.getUint16(6+2*(m*9+i),true)))};return validAppearance(p)?p:null;}
export function mergeAppearance(draft,base,incoming){if(!validAppearance(incoming))return {draft,base,conflict:false};if(!validAppearance(draft)||(!base&&!draft.enabled)||equalAppearance(draft,base)||equalAppearance(draft,incoming))return {draft:incoming,base:incoming,conflict:false};return {draft:{...draft,revision:incoming.revision},base:incoming,conflict:!base||base.revision!==incoming.revision||!equalAppearance(base,incoming)};}
export function applyAppearance(root,p,dark){
 const keys=['--hud-glass','--panel','--ink','--muted','--active-bg','--active-ink','--cyan','--selection-line','--border'];
 for(const k of [...keys,'--panel-solid','--panel2','--bg-elev','--bg','--accent-ink'])root.style.removeProperty(k);
 root.removeAttribute('data-custom-appearance');if(!validAppearance(p)||!p.enabled)return;
 const palette=p.colors[dark?1:0],c=palette.map(toHex);keys.forEach((k,i)=>root.style.setProperty(k,c[i]));
 root.setAttribute('data-custom-appearance','1');root.style.setProperty('--panel',`color-mix(in srgb, ${c[1]} 88%, transparent)`);
 root.style.setProperty('--panel-solid',c[1]);root.style.setProperty('--panel2',c[1]);root.style.setProperty('--bg-elev',c[1]);root.style.setProperty('--bg',c[1]);
 root.style.setProperty('--accent-ink',contrast(palette[6],0,45)?'#000000':'#ffffff');
}
