"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {sampleBank} = require("../sampler.js");

function rig(){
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
      const node = {context,connect:target=>target,disconnect(){},start(){},stop(t){this.end=t;}};
      sources.push(node);
      return node;
    }
  };
  const mixBus = {};
  const bank = sampleBank(()=>({context,mixBus}),()=>{});
  return {sources,gains,context,bank,mixBus};
}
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
