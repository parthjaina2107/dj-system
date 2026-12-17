"use strict";
const assert = require("node:assert/strict");
const path = require("node:path");
const {separateWindow}=require("../stem-process.cjs");
const {execFileSync}=require("node:child_process");
const rate=44100;
const names=["vocals","drums","bass","other"];

function fixture() {
  // Known component signals for regression, not original multitrack masters.
  const frames=rate*6;
  const raw=execFileSync("ffmpeg.exe",["-v","error","-i",path.resolve("dist/DJ System - Four stems.mp3"),
    "-ar",String(rate),"-ac","2","-f","f32le","pipe:1"],{windowsHide:true,maxBuffer:16*1024**2});
  const pcm=new Float32Array(raw.buffer,raw.byteOffset,raw.byteLength/4);
  assert.ok(pcm.length>=frames*10);
  const components=names.map((_,i)=>[0,1].map(c=>Float32Array.from({length:frames},
    (v,j)=>0.35*pcm[((i+1)*frames+j)*2+c])));
  const channels=[0,1].map(c=>Float32Array.from({length:frames},(_,i)=>components.reduce((s,x)=>s+x[c][i],0)));
  return {channels,components};
}
function score(estimate,reference) {
  let signal=0,error=0;
  for (const [c,samples] of reference.entries()) {
    for (let i=0;i<samples.length;i++) {
      signal+=samples[i]**2;
      error+=(samples[i]-estimate[c][i])**2;
    }
  }
  return 10*Math.log10(signal/error);
}
async function measure(channels,quality,components) {
  const t=Date.now();
  const result=await separateWindow({channels,sampleRate:rate,weights:path.resolve("models"),quality,full:true});
  result.other=channels.map((x,c)=>x.map((s,i)=>s-result.vocals[c][i]-result.drums[c][i]-result.bass[c][i]));
  const scores=names.map((name,i)=>score(result[name],components[i]));
  console.log(quality,Date.now()-t,"ms",scores.map(v=>v.toFixed(2)));
  assert.ok(scores.every(Number.isFinite));
  return {result,scores};
}
async function main(){
  const {channels,components}=fixture();
  const baseline=await measure(channels,true,components);
  const studio=await measure(channels,"studio",components);
  assert.ok(studio.scores[0]>baseline.scores[0],"No vocal improvement on the reference mix");
  assert.ok(studio.scores.every((v,i)=>v>=baseline.scores[i]-0.1),"A component regressed by over 0.1 dB");
}
main().catch(e=>{console.error(e);process.exitCode=1;});
