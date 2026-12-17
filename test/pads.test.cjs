"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {beatWindow,wrapBeat} = require("../pads.js");
test("beat loops respect a corrected beat origin and fractional lengths",()=>{
  const region = beatWindow(1.42,0.25,120,4,10);
  assert.deepEqual(region,{start:1.25,end:3.25});
  assert.equal(wrapBeat(3.25,region),1.25);
  assert.equal(wrapBeat(11.75,region),1.75);
  assert.deepEqual(beatWindow(2.27,0,120,0.25,10),{start:2.25,end:2.375});
  assert.equal(beatWindow(9,0,120,4,10),null);
  assert.equal(beatWindow(1,0,null,4,10),null);
});
