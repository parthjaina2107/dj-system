"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
for (const bits of [16,24]) test(bits+"-bit pause removes dead time and ramps both sides of the join", () => {
  const blocks = [];
  let tap;
  vm.runInNewContext(fs.readFileSync("capture-worklet.js","utf8"), {
    sampleRate:48000,
    AudioWorkletProcessor:class {
      port = {postMessage(data) {
        if (typeof data !== "string") blocks.push(Buffer.from(data.buffer,0,data.byteLength));
      }};
    },
    registerProcessor(name, Processor) { tap = new Processor({processorOptions:{bits}}); }
  });
  const send = data=>tap.port.onmessage({data});
  const tone = value=>tap.process([[new Float32Array(480).fill(value)]]);
  tone(1);
  send("pause");
  tone(1);
  tone(1);
  send("resume");
  tone(-1);
  send("stop");
  const pcm = Buffer.concat(blocks);
  const size = bits/8;
  assert.equal(pcm.length,1200*2*size);
  let prev = 2**(bits-1)-1;
  for(let i=0;i<pcm.length;i+=2*size) {
    const v = pcm.readIntLE(i,size);
    assert.equal(v,pcm.readIntLE(i+size,size));
    assert.ok(Math.abs(prev-v)<=Math.ceil(2**(bits-1)/240));
    prev = v;
  }
  assert.equal(prev,1-2**(bits-1));
});
