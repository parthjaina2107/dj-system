"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {sampleBank,samplePlan} = require("../sampler.js");

function rig(decks=[]){
  const sources = [], gains = [];
  const context = {
    currentTime:1,
    createGain() {
      const node = {context,connect(target){this.target=target;},disconnect(){},
        gain:{setValueAtTime(){},linearRampToValueAtTime(){},cancelAndHoldAtTime(){},
          setTargetAtTime(v){this.value=v;}}};
      gains.push(node);
      return node;
    },
    createBufferSource(){
      const node = {context,connect:target=>target,disconnect(){},start(t,offset,length){this.startTime=t;this.length=length;},stop(t){this.end=t;}};
      sources.push(node);
      return node;
    }
  };
  const mixBus = {};
  const bank = sampleBank(()=>({context,mixBus}),()=>{},decks);
  return {sources,gains,context,bank,mixBus};
}
function anchor(letter) {
  return {letter,bpm:100,rate:1.2,beatOrigin:1,startedAt:0,audible:true,voice:{},positionAt:()=>1.9};
}
test("beat and bar clocks respect cue, playback rate, negative phase and manual choice",()=>{
  const decks = ["A","B","C"].map(anchor);
  for(const reference of ["A","B","C"]) {
    const plan = samplePlan(1,decks,{grid:"beat",reference,hits:8});
    assert.equal(plan.deck.letter,reference);
    assert.equal(plan.start,1.25);
    assert.equal(plan.interval,0.25);
  }
  assert.equal(samplePlan(1,decks,{grid:"bar"}).start,2.25);
  decks[0].positionAt=()=>0.7;
  assert.equal(samplePlan(1,decks,{grid:"beat"}).start,1.25);
  decks[0].audible=false;
  decks[1].bpm=null;
  assert.equal(samplePlan(1,decks,{grid:"beat"}).deck.letter,"C");
  assert.equal(samplePlan(1,decks,{grid:"beat",reference:"B"}),null);
  assert.equal(samplePlan(1,[],{grid:"now",hits:4}),null);
});
test("a tempo change cancels every remaining repeat without cutting unrelated pads",async()=>{
  const deck = anchor("A");
  const {bank,sources,context} = rig([deck]);
  bank.assign(0,{duration:2});
  bank.assign(1,{duration:1});
  await bank.trigger(0,{grid:"beat",hits:8});
  await bank.trigger(1);
  assert.deepEqual(sources.slice(0,8).map(s=>s.startTime),Array.from({length:8},(_,i)=>1.25+i*0.25));
  assert.ok(sources.slice(0,8).every(s=>s.length===0.25));
  context.currentTime = 1.3;
  deck.rate=1;
  bank.refresh();
  assert.ok(sources.slice(1,8).every(s=>s.end===1.3));
  assert.equal(sources[8].end,undefined);
});
const beat = (...steps)=>Array.from({length:16},(_,i)=>steps.includes(i));
test("patterns use one grid across pads, repeat exactly and stop independently",async()=>{
  const {bank,sources} = rig([anchor("B")]);
  for(let i=0;i<4;i++) bank.assign(i,{duration:4});
  await bank.trigger(3);
  const plan = await bank.sequence([beat(0,4),beat(4),beat(15),beat()],{bars:2});
  assert.equal(plan.start,2.25);
  assert.equal(plan.interval,0.125);
  assert.deepEqual(sources.slice(1).map(s=>s.startTime),[2.25,2.75,4.25,4.75,2.75,4.75,4.125,6.125]);
  assert.equal(sources[1].length,0.5);
  assert.equal(sources.at(-1).length,0.125);
  assert.ok(bank.playing(plan.pattern));
  bank.stopPattern();
  assert.ok(!bank.playing(plan.pattern));
  assert.ok(sources.slice(1).every(s=>s.end===1));
  assert.equal(sources[0].end,undefined);
});
test("invalid, empty or missing rows never launch a partial pattern",async()=>{
  const {bank,sources,context} = rig([anchor("C")]);
  bank.assign(0,{duration:1});
  const rows = [beat(0),beat(),beat(),beat()];
  for(const invalid of [[],[beat(0),beat(1),beat(),beat()],rows.map(()=>beat()),[...rows.slice(0,3),[true]]])
    assert.equal(await bank.sequence(invalid),null);
  assert.equal(await bank.sequence(rows,{bars:100}),null);
  assert.equal(await bank.sequence(rows,{reference:"A"}),null);
  context.state="suspended";
  context.resume=async()=>{};
  const pending=bank.sequence(rows);
  bank.stopPattern();
  assert.equal(await pending,null);
  assert.equal(sources.length,0);
});
test("swing keeps bar boundaries, adjusts gate lengths and matches the playhead",async()=>{
  const {sampleStepAt,sampleStepTime} = require("../sampler.js");
  const {bank,sources} = rig([anchor("A")]);
  bank.assign(0,{duration:4});
  const rows = [beat(0,1,2,15),beat(),beat(),beat()];
  for (const swing of [49,76,NaN,55.5]) assert.equal(await bank.sequence(rows,{swing}),null);
  assert.equal(await bank.sequence(rows,{accents:[[true]]}),null);
  const plan = await bank.sequence(rows,{bars:4,swing:75});
  assert.equal(sources.length,16);
  assert.equal(sources[0].length,0.1875);
  assert.equal(sources[1].length,0.0625);
  assert.equal(sources.at(-1).startTime+sources.at(-1).length,plan.start+8);
  for(let i=0;i<64;i++) {
    const t = sampleStepTime(plan,i);
    assert.equal(t,plan.start+i*0.125+(i%2)*0.0625);
    assert.equal(sampleStepAt(plan,t-0.0001),i-1);
    assert.equal(sampleStepAt(plan,t),i);
  }
});
test("chain repeats on a single clock, applies slot swing and cuts tails at bar boundaries",async()=>{
  const {bank,sources} = rig([anchor("A")]);
  bank.assign(0,{duration:5});
  bank.assign(1,{duration:5});
  const a = {rows:[beat(0,15),beat(),beat(),beat()],swing:75};
  const b = {rows:[beat(),beat(1),beat(),beat()]};
  const plan = await bank.chain([a,b,a]);
  assert.equal(plan.hits,48);
  assert.deepEqual(sources.map(s=>s.startTime),[2.25,4.1875,6.25,8.1875,4.375]);
  assert.equal(sources[1].length,0.0625);
  assert.equal(sources[4].length,1.875);
  bank.stopPattern();
  assert.ok(sources.every(s=>s.end===1));
});
test("invalid chains fail before replacing a playing pattern",async()=>{
  const {bank,sources} = rig([anchor("A")]);
  bank.assign(0,{duration:1});
  const a = {rows:[beat(0),beat(),beat(),beat()]};
  const plan = await bank.chain([a]);
  for (const invalid of [[],Array(9).fill(a),[a,null],[a,{rows:a.rows,swing:99}],
      [a,{rows:[beat(),beat(1),beat(),beat()]}],[a,{rows:a.rows.map(()=>beat())}]])
    assert.equal(await bank.chain(invalid),null);
  assert.equal(sources.length,1);
  assert.equal(bank.playing(plan.pattern),true);
});
test("pads share a level on the master bus and retriggers retire only the old voice",async ()=>{
  const {bank,sources,gains,mixBus} = rig();
  assert.equal(await bank.trigger(0),false);
  assert.throws(()=>bank.assign(0,{duration:11}));
  for(let i=0;i<4;i++){
    bank.assign(i,{duration:2});
    await bank.trigger(i);
  }
  assert.equal(gains[0].target,mixBus);
  bank.level(0.2);
  assert.equal(gains[0].gain.value,0.2);
  await bank.trigger(0);
  assert.equal(sources[0].end,1.009);
  sources[0].onended();
  assert.equal(sources[1].end,undefined);
  bank.stopAll();
  assert.ok(sources.every(s=>s.end));
  assert.equal(bank.active(),false);
});
test("stop or clear during audio resume cancels a pending pad",async ()=>{
  const {bank,context,sources} = rig();
  context.state="suspended";
  context.resume=async()=>{};
  bank.assign(1,{duration:1});
  const pending=bank.trigger(1);
  bank.assign(1,null);
  assert.equal(await pending,false);
  assert.equal(sources.length,0);
});
