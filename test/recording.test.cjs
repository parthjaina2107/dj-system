"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { createWriter } = require("../recording.cjs");

test("24-bit writer validates stereo frames and stores exact packed samples", async t => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "take-"));
  t.after(() => fs.rm(folder, { recursive: true }));
  await assert.rejects(createWriter(folder, 48000, 20));
  const writer = await createWriter(folder, 48000, 24);
  await assert.rejects(writer.append(new Int16Array(6)));
  await assert.rejects(writer.append(new Uint8Array(5)));
  await writer.append(Uint8Array.of(1,0,0,255,255,255));
  const wav = await fs.readFile(await writer.finish());
  assert.equal(wav.readUInt32LE(28),288000);
  assert.equal(wav.readIntLE(44,3),1);
  assert.equal(wav.readIntLE(47,3),-1);
});

test("keep complete stereo blocks playable when a partial write fills disk", async t => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "take-"));
  t.after(() => fs.rm(folder, { recursive: true }));
  const writer = await createWriter(folder, 48000);
  await writer.append(Int16Array.of(32767,-32767,12,-12));
  const previous = await fs.readFile(writer.filename);
  const write = writer.file.write.bind(writer.file);
  writer.file.write = async (data, offset, length, at) => {
    if (offset) throw Object.assign(Error("full"), {code:"ENOSPC"});
    return write(data, offset, 2, at);
  };
  await assert.rejects(writer.append(Int16Array.of(1,2)), {code:"ENOSPC"});
  writer.file.write = write;
  const data = await fs.readFile(await writer.finish());
  assert.deepEqual(data, previous);
  assert.equal(data.readUInt32LE(40), 8);
  assert.equal(data.readInt16LE(46), -32767);
});

test("queue WAV export validates length, separates live capture and publishes markers",async t=>{
  const folder=await fs.mkdtemp(path.join(os.tmpdir(),"render-"));
  t.after(()=>fs.rm(folder,{recursive:true}));
  const render=require("../recording.cjs").queueWriter(folder);
  const plan={frames:44100,bits:16,marks:[22050]};
  await assert.rejects(render("start",{...plan,marks:[44100]}));
  await render("start",plan);
  await render("pcm",new Int16Array(200));
  await assert.rejects(render("finish"));
  await render("cancel");
  assert.deepEqual(await fs.readdir(folder),[]);
  await render("start",plan);
  await assert.rejects(render("pcm",new Int16Array(88202)));
  await render("pcm",new Int16Array(88200).fill(1234));
  const name=await render("finish");
  const wav=await fs.readFile(path.join(folder,name));
  assert.equal(wav.length,176444);
  assert.equal(wav.readInt16LE(44),1234);
  assert.equal(await fs.readFile(path.join(folder,name.slice(0,-4)+".txt"),"utf8"),"0.500000\t0.500000\tMark 1\n");
  assert.equal((await fs.readdir(folder)).length,2);
});

test("offline stereo conversion respects signed values, gain and block offsets",()=>{
  const {stereoBlock}=require("../queue-render.js");
  const l=[0,-1,0.5], r=[0,1,-0.5];
  assert.deepEqual([...stereoBlock(l,r,1,2,16,1)],[-32767,32767,16384,-16383]);
  const bytes=Buffer.from(stereoBlock(l,r,1,2,24,0.5));
  assert.deepEqual([0,3,6,9].map(i=>bytes.readIntLE(i,3)),[-4194303,4194304,2097152,-2097152]);
});

test("window automation resumes a transition mid-ramp without a gain step",()=>{
  const {windowParam}=require("../queue-render.js");
  const events=[];
  const p=windowParam({
    setValueAtTime:(v,t)=>events.push(["set",v,t]),
    linearRampToValueAtTime:(v,t)=>events.push(["ramp",v,t])
  },100);
  p.setValueAtTime(0,1);
  p.linearRampToValueAtTime(1,3);
  p.setValueAtTime(1,99);
  p.linearRampToValueAtTime(0,103);
  assert.deepEqual(events.slice(-2),[["set",0.75,0],["ramp",0,3]]);
  assert.ok(events.every(e=>e[2]>=0));
});

test("queue writer accepts an hour and rejects one extra frame",async t=>{
  const folder=await fs.mkdtemp(path.join(os.tmpdir(),"hour-"));
  t.after(()=>fs.rm(folder,{recursive:true}));
  const render=require("../recording.cjs").queueWriter(folder);
  const plan={frames:44100*3600,bits:24,marks:[44100*3599]};
  await assert.rejects(render("start",{...plan,frames:plan.frames+1}));
  await render("start",plan);
  await render("cancel");
  assert.deepEqual(await fs.readdir(folder),[]);
});
