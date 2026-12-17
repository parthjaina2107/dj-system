"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {secondView,combineViews}=require("../studio-stems.cjs");
const parts = ["vocals","drums","bass","other"];
function output(channels) {
  return Object.fromEntries(parts.map(key=>[key,channels.map(c=>c.slice())]));
}
test("studio averaging restores channel order and exact timing, including end samples",()=>{
  for(const rate of [44100,48000]) for(const count of [1,2]) {
    const channels=Array.from({length:count},(_,c)=>Float32Array.from({length:rate},(_,i)=>Math.sin(i*0.07+c)));
    const {data,shift}=secondView(channels,rate);
    assert.ok(shift>0 && shift%1024!==0);
    assert.equal(data[0][shift],channels[count-1][0]);
    const combined=combineViews(output(channels),output(data),count,shift);
    for(const key of parts) assert.deepEqual(combined[key],channels);
  }
});
test("the second pass fades out before its truncated edge",()=>{
  const first=output([new Float32Array(1000)]);
  const second=output([new Float32Array(1000).fill(1)]);
  const mix=combineViews(first,second,1,100).vocals[0];
  assert.ok(first.drums[0].every(v=>v===0));
  assert.equal(mix[450],0.5);
  assert.ok(mix[850]>0.23 && mix[850]<0.26);
  assert.equal(mix[899],0);
  assert.equal(mix.at(-1),0);
});

test("studio cleanup suppresses backing leakage while preserving a dominant vocal band",async()=>{
  const {refine}=require("../stem-refine.cjs");
  const sine=(i,k)=>Math.sin(2*Math.PI*i*k/2048);
  const backing=Float32Array.from({length:32000},(_,i)=>sine(i,12));
  const voice=backing.map((a,i)=>0.6*sine(i,45)+0.05*a);
  const mixture=backing.map((a,i)=>0.6*sine(i,45)+a);
  const stereo=[mixture,mixture.map(x=>-x)];
  const result=await refine(stereo,{vocals:[voice,voice.map(x=>-x)]});
  function level(samples,bin){
    let sum=0;
    for(let i=2048;i<2048*14;i++) sum+=samples[i]*sine(i,bin);
    return sum*2/(2048*13);
  }
  assert.ok(level(result.vocals[0],12)<0.04);
  assert.ok(Math.abs(level(result.vocals[0],45)-0.6)<0.001);
  assert.equal(result.vocals[0].length,voice.length);
  assert.ok(result.vocals[0].every((x,i)=>Math.abs(x+result.vocals[1][i])<1e-6));
});

test("silence stays silent, with no model or network needed",async()=>{
  const {separateWindow}=require("../stem-process.cjs");
  const channels=[new Float32Array(8000)];
  const stems=await separateWindow({channels,full:true,quality:"studio"});
  for(const layer of Object.values(stems)) assert.deepEqual(layer,channels);
});
