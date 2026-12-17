"use strict";
const fs = require("node:fs/promises");
const vm = require("node:vm");
const path = require("node:path");
const assert = require("node:assert/strict");
const { createWriter } = require("../recording.cjs");
(async () => {
  const folder = await fs.mkdtemp(path.join(require("node:os").tmpdir(), "long-take-"));
  const writer = await createWriter(folder, 48000);
  let capture, pending;
  const port = { postMessage(data) {
    if (typeof data === "string") return;
    pending = writer.append(data);
    port.onmessage({data:"ack"});
  }};
  vm.runInNewContext(await fs.readFile(path.join(__dirname,"..","capture-worklet.js"), "utf8"), {
    sampleRate:48000, Int16Array, AudioWorkletProcessor: class { constructor() { this.port = port; } },
    registerProcessor: (_, Processor) => { capture = new Processor(); }
  });
  const input = [[new Float32Array(128).fill(0.5), new Float32Array(128).fill(-0.25)]];
  for (let i=0; i<48000*1800/128; i++) {
    capture.process(input);
    if (pending) { await pending; pending = null; }
  }
  port.onmessage({data:"stop"});
  await pending;
  const f = await fs.open(await writer.finish());
  const bytes = (await f.stat()).size - 44;
  assert.equal(bytes / 192000, 1800);
  const buf = Buffer.alloc(44);
  await f.read(buf,0,44,0);
  assert.equal(buf.readUInt32LE(40), bytes);
  for (const at of [44,44+bytes/2,44+bytes-4]) {
    await f.read(buf,0,4,at);
    assert.equal(buf.readInt16LE(0),16384);
    assert.equal(buf.readInt16LE(2),-8192);
  }
  await f.close();
  await fs.unlink(writer.filename);
  await fs.rmdir(folder);
  console.log("1800 s, stereo levels and WAV length verified");
})().catch(e => { console.error(e); process.exitCode = 1; });
