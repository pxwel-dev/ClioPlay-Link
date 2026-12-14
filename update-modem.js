// 44.1 kHz mono. Differential QPSK, 24 carriers with 4 prefix samples, or 20 with 16 in robust mode.
// Each independently synchronised packet carries 512 bytes and an absolute index.
export const rate = 44100, packetSamples = robust => 224 + (robust ? 210 * 80 : 132 * 68);
const wave = Float64Array.from({length:64}, (_,i)=>Math.cos(i*Math.PI/32));
export function packet(data, index, count, robust=false) {
  const bytes=framed(data,index,count);
  const out = new Float32Array(packetSamples(robust));
  let seed=17;
  for(let i=0;i<128;i++) {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    out[i]=(seed>>>31) ^ Number(robust) ? .43 : -.43;
  }
  // Punctured rate 2/3 convolutional code (23,35 octal), terminated in state zero.
  const coded = new Uint8Array(robust?4180:3140);
  const parity = x => (0x6996 >> ((x ^ (x>>4)) & 15)) & 1;
  let state=0;
  let bit=0;
  for(let i=0;i<4180;i++){
    state=((state<<1)|((bytes[i>>3]>>(i&7))&1))&31;
    coded[bit>>1]|=parity(state&19)<<(bit&1);
    bit++;
    if(robust||!(i&1)){
      coded[bit>>1]|=parity(state&29)<<(bit&1);
      bit++;
    }
  }
  const carriers=robust?20:24, prefix=robust?16:4;
  const phases = new Uint8Array(carriers);
  for(let s=0;s<=Math.ceil(coded.length/carriers);s++){
    for(let j=0;j<carriers;j++){
      const bits=coded[(s-1)*carriers+j]||0;
      phases[j]=s ? phases[j]+[0,16,48,32][bits] : j*j*3;
    }
    for(let i=-prefix;i<64;i++){
      let x=0;
      for(let j=0;j<carriers;j++) x+=wave[(i*(3+(j*7)%carriers)+phases[j])&63];
      out[160+prefix+s*(64+prefix)+i]=Math.max(-.94,Math.min(.94,x*.061));
    }
  }
  return out;
}

function framed(data,index,count) {
  const bytes = new Uint8Array(520);
  const view = new DataView(bytes.buffer);
  view.setUint16(0,index,true);
  view.setUint16(2,count,true);
  bytes.set(data,4);
  let crc = -1;
  for(let i=0;i<516;i++) {
    crc ^= bytes[i];
    for(let b=0;b<8;b++) crc = (crc>>>1) ^ ((crc&1) ? 0xedb88320 : 0);
  }
  view.setUint32(516,~crc,true);
  return bytes;
}

// Four interleaved shortened RS(144,130) codewords over GF(256).
// Roots alpha^0..alpha^13. Each row can repair seven corrupted bytes.
const exp=new Uint8Array(510), log=new Uint8Array(256);
for(let i=0,v=1;i<255;i++){
  exp[i]=exp[255+i]=v;
  log[v]=i;
  v=(v<<1)^((v&128)?0x11d:0);
}
const mul=(a,b)=>a&&b?exp[log[a]+log[b]]:0;
const generator=new Uint8Array(15);
generator[0]=1;
for(let i=0;i<14;i++)
  for(let j=i+1;j>0;j--)generator[j]^=mul(generator[j-1],exp[i]);

function protect(bytes){
  const code=new Uint8Array(576);
  code.set(bytes);
  for(let i=0;i<520;i++){
    const v=code[i];
    for(let j=1;j<=14;j++)code[i+4*j]^=mul(v,generator[j]);
  }
  code.set(bytes);
  return code;
}

// Root-raised-cosine shaping at two samples per symbol. The receiver
// projects this pulse directly onto the five occupied SBC subbands.
const pulse=Float64Array.from({length:25},(_,i)=>{
  const t=(i-12)/2, a=.22;
  return t===0?1+a*(4/Math.PI-1):
    (Math.sin(Math.PI*t*(1-a))+4*a*t*Math.cos(Math.PI*t*(1+a)))/
    (Math.PI*t*(1-16*a*a*t*t));
});
export const stereoSamples=bits=>192+4608/bits;

// One symbol per channel every two samples. The polarity of the right
// training sequence distinguishes PAM4 from PAM8 on a packet boundary.
export function stereoPacket(data,index,count,bits=3){
  const code=protect(framed(data,index,count));
  const samples=stereoSamples(bits);
  const output=[new Float32Array(samples),new Float32Array(samples)];
  const scale=.27/Math.sqrt(bits===3?21:5);
  let seed=17;
  for(let i=0;i<64+2304/bits;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    for(let ch=0;ch<2;ch++){
      let level;
      if(i<64)level=((seed>>>31)?1:-1)*(ch&&bits===2?-.27:.27);
      else {
        const pos=((i-64)*2+ch)*bits;
        const byte=pos>>3;
        const gray=((code[byte]|(code[byte+1]<<8))>>(pos&7))&((1<<bits)-1);
        level=(2*(gray^(gray>>1)^(gray>>2))+1-(1<<bits))*scale;
      }
      for(let k=0;k<25;k++)output[ch][20+2*i+k]+=pulse[k]*level;
    }
  }
  for(const channel of output)
    for(let i=0;i<samples;i++)channel[i]=Math.min(.98,Math.max(-.98,channel[i]));
  return output;
}
