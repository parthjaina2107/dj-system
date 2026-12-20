"use strict";
const {app,BrowserWindow}=require("electron");
const fs=require("node:fs");
const path=require("node:path");
const assert=require("node:assert/strict");
const dir=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"dj-export-check-"));
app.setPath("userData",dir);
app.setPath("music",dir);

async function check() {
  const context=new OfflineAudioContext(2,1,44100);
  const buffer=context.createBuffer(1,44100*31,44100);
  const samples=buffer.getChannelData(0);
  for (let i=0;i<samples.length;i++) samples[i]=Math.sin(i*2*Math.PI*220/44100)*0.2;
  const track={audio:{buffer},title:"Test"};
  const events=Array.from({length:30},(_,i)=>({
    track,start:30*i,end:30*i+(i===29?30:31),length:i===29?30:31,
    mix:i?{overlap:1}:null,nextMix:i===29?null:{overlap:1},
    rate:1,offset:0,trim:1
  }));
  const render=duration=>renderQueueWav({queue:true,duration,events},24,
    window.musicSources.renderQueue,new AbortController().signal,()=>{});
  let refused=false;
  try { await render(901); } catch (e) { refused=e.message.includes("15 minutes"); }
  if (!refused) throw Error("Over-limit queue accepted");
  return render(900);
}

app.whenReady().then(async()=>{
  const win=new BrowserWindow({show:false,webPreferences:{preload:path.resolve("preload.cjs"),backgroundThrottling:false}});
  win.webContents.setAudioMuted(true);
  require("../recording.cjs").connectRecorder(win,e=>e.sender===win.webContents);
  await win.loadFile(path.resolve("index.html"));
  const name=await win.webContents.executeJavaScript("("+check.toString()+")()",true);
  const file=path.join(dir,"DJ System",name);
  const labels=file.slice(0,-4)+".txt";
  assert.equal(fs.statSync(file).size,44+900*44100*6);
  assert.equal(fs.readFileSync(labels,"utf8").trim().split("\n").length,29);
  console.log("15 minutes, 24-bit WAV, 29 markers and duration guard passed");
  fs.unlinkSync(file);
  fs.unlinkSync(labels);
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
