// The QA loudness meter (qa/loudness.mjs) against known BS.1770 / EBU Tech 3341 signals.
import test from 'node:test';import assert from 'node:assert/strict';
import {kWeightingCoefficients,measureLoudness,truePeak} from './loudness.mjs';
const sine=(rate,seconds,freq,amp,phase=0)=>Float32Array.from({length:Math.round(rate*seconds)},(_,i)=>amp*Math.sin(2*Math.PI*freq*i/rate+phase));
test('K-weighting at 48 kHz matches the published BS.1770 coefficients',()=>{
 const [shelf,hp]=kWeightingCoefficients(48000),near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' vs '+b);
 [1.53512485958697,-2.69169618940638,1.19839281085285].forEach((v,i)=>near(shelf.b[i],v));
 [-1.69065929318241,.73248077421585].forEach((v,i)=>near(shelf.a[i],v));
 [-1.99004745483398,.99007225036621].forEach((v,i)=>near(hp.a[i],v));
});
for(const rate of [44100,48000])test(`a full-scale 1 kHz sine reads -3.01 LUFS at ${rate} Hz, -20 dB lower reads -23.01`,()=>{
 assert.ok(Math.abs(measureLoudness(sine(rate,10,1000,1),rate).integratedLufs+3.01)<.05);
 const m=measureLoudness(sine(rate,10,1000,.1),rate);assert.ok(Math.abs(m.integratedLufs+23.01)<.05,String(m.integratedLufs));
 assert.ok(Math.abs(m.shortTermMaxLufs+23.01)<.05);
});
test('gating: silence and a -36 dB tail do not pull the integrated value down',()=>{
 const rate=48000,loud=sine(rate,10,1000,.1),x=new Float32Array(rate*30);x.set(loud,0);x.set(sine(rate,10,1000,.1*10**(-36/20)),rate*20);
 const m=measureLoudness(x,rate);assert.ok(Math.abs(m.integratedLufs+23.01)<.1,String(m.integratedLufs));
});
test('true peak finds the inter-sample peak a sample peak misses',()=>{
 const rate=48000,x=sine(rate,1,rate/4,1,Math.PI/4);
 assert.ok(Math.max(...x.map(Math.abs))<.71);
 assert.ok(Math.abs(20*Math.log10(truePeak(x)))<.2,String(truePeak(x)));
});
