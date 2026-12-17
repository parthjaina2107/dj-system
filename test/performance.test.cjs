"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {parse, select, timeline, dropTime} = require("../performance.js");
const tracks = ["Bollywood","EDM","House","EDM"].map((genre,i) =>
  ({genre,letter:"ABC"[i],title:"Song "+i,duration:90,offset:2,bpm:120}));
test("15-minute request uses matching genres and recycles free lanes only",()=>{
  const r = parse("Build a 15-minute Bollywood and EDM set");
  const plan = timeline(r,select(r,tracks));
  assert.equal(plan.events.at(-1).end,900);
  assert.ok(plan.events.length > 15);
  plan.events.forEach((e,i) => {
    assert.notEqual(e.track.genre,"House");
    assert.equal(e.start % 2,0);
    if(i>=3) assert.ok(plan.events[i-3].end < e.start);
  });
  assert.ok(timeline(parse("15 min high energy"),tracks).events.length > plan.events.length);
});
test("fail closed on missing genres, stems, invalid durations or commands",()=>{
  assert.throws(()=>select(parse("15 min rock"),tracks), /Missing genre/);
  assert.throws(()=>select(parse("15 min vocals A"),tracks),/Separate/);
  assert.throws(()=>parse("3 hours"));
  assert.throws(()=>parse("15 min delete files"));
  const r = parse("1 minute vocals from A and drums B");
  const t = tracks.map(t=>({...t,stems:{vocals:true,drums:true}}));
  assert.deepEqual(timeline(r,select(r,t)).events.map(e=>[e.start,e.part]),[[0,"vocals"],[0,"drums"]]);
});
test("drops quantize to the next beat without firing early",()=>{
  assert.equal(parse("Drop in 10 seconds").delay,10);
  assert.deepEqual(dropTime(1.12,1,120,10),{time:11.5,index:22,beat:0.5});
});
