"use strict";

// Reduce faint vocal-channel bleed in accompaniment-dominated frequency bins.
// Both ears use the same smooth gain. Leave drums and bass transients intact.
async function refine(channels, estimates, strength=0.25) {
  const {stft,istft}=await import("@audio/neural-separate");
  const length=channels[0].length;
  const transform=x=>stft(x,{n:2048,hop:512});
  const voice=channels.map((_,c)=>transform(estimates.vocals[c]));
  const backing=channels.map((x,c)=>transform(x.map((s,i)=>s-estimates.vocals[c][i])));
  const {re,bins}=voice[0];
  for(let t=0;t<re.length;t++) {
    for(let b=0;b<bins;b++) {
      let v=0,a=0;
      for(let c=0;c<channels.length;c++) {
        const x=voice[c], y=backing[c];
        v+=x.re[t][b]**2+x.im[t][b]**2;
        a+=y.re[t][b]**2+y.im[t][b]**2;
      }
      const gain=1-strength*(0.04*a)/(v+0.04*a+1e-15);
      for(const x of voice) {
        x.re[t][b]*=gain;
        x.im[t][b]*=gain;
      }
    }
  }
  estimates.vocals=voice.map(s=>Float32Array.from(istft(s,{length})));
  return estimates;
}
module.exports={refine};
