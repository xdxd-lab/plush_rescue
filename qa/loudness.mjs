// Loudness meter after ITU-R BS.1770-4 / EBU R128 (EBU Tech 3341), mono, any sample rate.
// QA only: measures offline renders of the background music (not part of the runtime).
//
// K-weighting: the two BS.1770 biquads (high shelf, then RLB high pass). Their published
// coefficients are for 48 kHz; here they are derived from the analog prototype for the
// actual rate (the libebur128 / pyloudnorm method), which gives the published values at 48 kHz.
// Integrated (LUFS-I): 400 ms blocks every 100 ms, absolute gate -70 LUFS, relative gate
// -10 LU. Short-term: 3 s window every 100 ms. Momentary: 400 ms window.
// True peak: 4x oversampling (BS.1770-4 Annex 2) with a 48-tap-per-phase windowed-sinc
// interpolator, reported in dBTP.

export function kWeightingCoefficients(rate){
 // Stage 1: high shelf (+4 dB above ~1.5 kHz, head acoustics).
 let f0=1681.974450955533,G=3.999843853973347,Q=.7071752369554196;
 let K=Math.tan(Math.PI*f0/rate);const Vh=10**(G/20),Vb=Vh**.4996667741545416,a0=1+K/Q+K*K;
 const shelf={b:[(Vh+Vb*K/Q+K*K)/a0,2*(K*K-Vh)/a0,(Vh-Vb*K/Q+K*K)/a0],a:[2*(K*K-1)/a0,(1-K/Q+K*K)/a0]};
 // Stage 2: RLB high pass (~38 Hz).
 f0=38.13547087602444;Q=.5003270373238773;K=Math.tan(Math.PI*f0/rate);const d=1+K/Q+K*K;
 const highpass={b:[1,-2,1],a:[2*(K*K-1)/d,(1-K/Q+K*K)/d]};
 return [shelf,highpass];
}
function biquad(x,{b,a}){
 const y=new Float64Array(x.length);let x1=0,x2=0,y1=0,y2=0;
 for(let i=0;i<x.length;i++){const v=b[0]*x[i]+b[1]*x1+b[2]*x2-a[0]*y1-a[1]*y2;x2=x1;x1=x[i];y2=y1;y1=v;y[i]=v;}
 return y;
}
export function kWeight(samples,rate){let y=samples;for(const s of kWeightingCoefficients(rate))y=biquad(y,s);return y;}
const toLufs=ms=>ms>0?-.691+10*Math.log10(ms):-Infinity;
// Mean square of K-weighted windows of `win` seconds every `hop` seconds.
function windows(k,rate,win,hop){
 const n=Math.round(win*rate),h=Math.round(hop*rate),prefix=new Float64Array(k.length+1);
 for(let i=0;i<k.length;i++)prefix[i+1]=prefix[i]+k[i]*k[i];
 const out=[];for(let s=0;s+n<=k.length;s+=h)out.push((prefix[s+n]-prefix[s])/n);return out;
}
export function integratedLoudness(blocks){
 const abs=blocks.filter(z=>toLufs(z)>-70);if(!abs.length)return -Infinity;
 const gate=toLufs(abs.reduce((s,z)=>s+z,0)/abs.length)-10,rel=abs.filter(z=>toLufs(z)>gate);
 return toLufs(rel.reduce((s,z)=>s+z,0)/rel.length);
}
const TAPS=48,PHASES=4;
const FIR=(()=>{
 // Low pass at the original Nyquist, Blackman-windowed sinc, split into 4 phases.
 const len=TAPS*PHASES,c=(len-1)/2,h=new Float64Array(len);
 for(let i=0;i<len;i++){const t=(i-c)/PHASES,sinc=t===0?1:Math.sin(Math.PI*t)/(Math.PI*t);
  h[i]=sinc*(.42-.5*Math.cos(2*Math.PI*i/(len-1))+.08*Math.cos(4*Math.PI*i/(len-1)));}
 return Array.from({length:PHASES},(_,p)=>{const taps=[];for(let i=p;i<len;i+=PHASES)taps.push(h[i]);const sum=taps.reduce((s,v)=>s+v,0);return taps.map(v=>v/sum);});
})();
export function truePeak(samples){
 let peak=0;for(const v of samples)peak=Math.max(peak,Math.abs(v));
 for(let i=0;i<samples.length;i++)for(const taps of FIR){
  let acc=0;for(let j=0;j<TAPS;j++){const k=i-j;if(k>=0)acc+=taps[j]*samples[k];}
  peak=Math.max(peak,Math.abs(acc));
 }
 return peak;
}
const db=v=>v>0?20*Math.log10(v):-Infinity,round=v=>Number.isFinite(v)?Math.round(v*100)/100:v;
// samples: Float32Array / number[] (mono, -1..1). Optional range [from, to] in seconds.
export function measureLoudness(samples,rate,{from=0,to=Infinity}={}){
 const x=samples.subarray?samples.subarray(Math.round(from*rate),Math.min(samples.length,Math.round(to*rate))):samples.slice(Math.round(from*rate),Math.round(to*rate));
 const k=kWeight(x,rate),blocks=windows(k,rate,.4,.1),short=windows(k,rate,3,.1);
 let samplePeak=0;for(const v of x)samplePeak=Math.max(samplePeak,Math.abs(v));
 return {integratedLufs:round(integratedLoudness(blocks)),shortTermMaxLufs:round(toLufs(Math.max(0,...short))),
  momentaryMaxLufs:round(toLufs(Math.max(0,...blocks))),truePeakDbtp:round(db(truePeak(x))),samplePeakDbfs:round(db(samplePeak)),seconds:round(x.length/rate)};
}
