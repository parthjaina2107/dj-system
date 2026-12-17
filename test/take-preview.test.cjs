"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const {createWriter} = require("../recording.cjs");
const {takeLibrary} = require("../takes.cjs");

test("preview bounds and right channel peaks at the end of a take", async t=>{
  const dir = await fs.mkdtemp(path.join(require("node:os").tmpdir(),"preview-"));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const writer = await createWriter(dir,8000);
  for(let i=0;i<4;i++) await writer.append(new Int16Array(40000));
  await writer.append(Int16Array.of(0,-32768));
  const name = path.basename(await writer.finish());
  const api = takeLibrary(dir,()=>null);
  const range = {name,start:0,end:80001};
  await assert.rejects(api("preview",range),/ten seconds/);
  const wav = await api("preview",{...range,start:1});
  assert.equal(wav.length,320044);
  assert.equal(wav.readInt16LE(wav.length-2),-32768);
  const peaks = await api("peaks",range);
  assert.equal(peaks.at(-1),1);
  assert.ok(peaks.slice(0,-1).every(v=>v===0));
  assert.deepEqual(await fs.readdir(dir),[name]);
});
