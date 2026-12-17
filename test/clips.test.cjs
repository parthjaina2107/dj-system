"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const {createWriter} = require("../recording.cjs");
const {takeLibrary} = require("../takes.cjs");
const {setStore} = require("../sets.cjs");

test("saved clips reopen with relative cues and stable audio after edits and re-trimming",async t=>{
  const dir = await fs.mkdtemp(path.join(require("node:os").tmpdir(),"clips-"));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const store = setStore(dir);
  let saved;
  const reopen = ()=>takeLibrary(dir,()=>null,store,file=>{saved=file;});
  const api = reopen();
  assert.deepEqual(await api("clips"),[]);
  const writer = await createWriter(dir,48000);
  for(let i=0;i<4;i++){
    await writer.append(new Int16Array(9600).fill(i));
    await writer.mark();
  }
  const source = await writer.finish();
  await api("clip",{name:path.basename(source),start:4800,end:19200});
  const original = await fs.readFile(saved);
  const [{name,marks}] = await api("clips");
  assert.deepEqual(marks,[0,4800,9600]);
  const edit = {name,title:"Drop / 01",starred:true};
  await api("edit",edit);
  const [updated] = await reopen()("clips");
  assert.equal(updated.title,edit.title);
  assert.equal(updated.starred,true);
  assert.deepEqual(updated.marks,marks);
  await fs.unlink(source);
  const ref = await api("load",{name,start:0,end:14400});
  assert.ok((await store.audio(ref)).bytes.equals(original));
  assert.equal((await api("clips")).length,1);
  await api("load",{name,start:1200,end:9600});
  const second = (await api("clips")).find(c=>c.name!==name);
  assert.deepEqual(second.marks,[3600]);
  for(const bad of [{name:"../"+name},{name:path.basename(source)},{title:"a".repeat(81)}])
    await assert.rejects(api("edit",{...edit,...bad}));
  const meta = saved.slice(0,-4)+".djclip.json";
  await fs.writeFile(meta,"corrupt");
  await assert.rejects(api("edit",edit));
  assert.equal(await fs.readFile(meta,"utf8"),"corrupt");
  await fs.unlink(meta);
  await api("edit",{...edit,title:"Legacy clip"});
  assert.ok((await api("clips")).some(c=>c.title==="Legacy clip"));
  assert.ok((await fs.readFile(saved)).equals(original));
});
