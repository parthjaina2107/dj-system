"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const {setStore} = require("../sets.cjs");

test("interrupted save, backup recovery, moved audio and relink", async t => {
  const dir = await fs.mkdtemp(path.join(require("node:os").tmpdir(),"sets-"));
  t.after(() => fs.rm(dir,{recursive:true}));
  const file = path.join(dir,"track.wav");
  await fs.writeFile(file,"audio");
  const store = setStore(dir);
  const item = {ref:store.register({kind:"file",filename:file}),cue:4,credits:"DJ"};
  const state = {decks:[item,null,null],favorites:[item],playlist:[item]};
  await store.save(1,state);
  await fs.writeFile(path.join(dir,"set-1.json.tmp"),"{");
  assert.equal((await store.open(1)).decks[0].cue,4);
  item.cue = 8;
  await store.save(1,state);
  await fs.writeFile(path.join(dir,"set-1.json"),"{");
  const fresh = setStore(dir);
  const saved = await fresh.open(1);
  assert.ok(saved.recovered);
  assert.equal(saved.favorites[0].cue,4);
  assert.equal(saved.playlist[0].credits,"DJ");
  assert.equal((await fresh.audio(item.ref)).bytes.toString(),"audio");
  await fs.rename(file,file+"2");
  await assert.rejects(fresh.audio(item.ref));
  saved.decks[0].ref = fresh.register({kind:"file",filename:file+"2"});
  await fresh.save(1,saved);
  assert.equal((await fresh.audio((await fresh.open(1)).decks[0].ref)).bytes.toString(),"audio");
});

test("recommend compatible tempo, harmonic key and similar energy", () => {
  const {nextTrack} = require("../sets.js");
  const {keysClash} = require("../mashup.js");
  const a = { bpm:120, energy:0.19, key:{root:0} };
  const fit = { bpm:121, energy:0.2, key:{root:7} };
  const options = [{...a, key:{root:1}}, {...a, energy:0.06}, {...a, bpm:130},fit];
  assert.equal(nextTrack(a,options,keysClash).item, fit);
  assert.equal(nextTrack(a,[{...a,bpm:154},{...a,energy:0}],keysClash),null);
});
