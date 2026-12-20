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
  const events=Array.from({length:120},(_,i)=>({
    track,start:30*i,end:30*i+(i===119?30:31),length:i===119?30:31,
    mix:i?{overlap:1}:null,nextMix:i===29?null:{overlap:1},
    rate:1,offset:0,trim:1
  }));
  // Force boundaries inside both halves of a bass swap, including a
  // non-integer playback rate, then compare with a single continuous render.
  const mix={overlap:2,bassSwap:true};
  const pair=[
    {...events[0],length:5,end:5,nextMix:mix},
    {...events[1],length:5,start:3,end:8,rate:1.025,offset:0.25,mix,nextMix:null}
  ];
  const total=8*44100, signal=new AbortController().signal;
  const [ref]=await renderWindow(pair,0,total);
  let at=0, maxJump=0, difference=0;
  for await (const [left] of queueWindows(pair,total,signal,32768)) {
    for (let i=0;i<left.length;i++,at++) {
      maxJump=Math.max(maxJump,Math.abs(left[i]-(i ? left[i-1] : ref[at-1] || 0)));
      difference=Math.max(difference,Math.abs(left[i]-ref[at]));
    }
  }
  if (at!==total || difference>0.012 || maxJump>0.02) throw Error(JSON.stringify({at,difference,maxJump}));
  const abort=new AbortController();
  try {
    await renderQueueWav({queue:true,duration:8,events:pair},16,window.musicSources.renderQueue,
      abort.signal,phase=>{if(phase==="Writing WAV") abort.abort();});
    throw Error("Cancellation ignored");
  } catch(e) { if (e.name!=="AbortError") throw e; }
  const render=duration=>renderQueueWav({queue:true,duration,events},24,
    window.musicSources.renderQueue,new AbortController().signal,()=>{});
  let refused=false;
  try { await render(3601); } catch (e) { refused=e.message.includes("60 minutes"); }
  if (!refused) throw Error("Over-limit queue accepted");
  return {name:await render(3600),maxJump,difference};
}

app.whenReady().then(async()=>{
  const win=new BrowserWindow({show:false,webPreferences:{preload:path.resolve("preload.cjs"),backgroundThrottling:false}});
  win.webContents.setAudioMuted(true);
  require("../recording.cjs").connectRecorder(win,e=>e.sender===win.webContents);
  await win.loadFile(path.resolve("index.html"));
  const {name,maxJump,difference}=await win.webContents.executeJavaScript("("+check.toString()+")()",true);
  const file=path.join(dir,"DJ System",name);
  const labels=file.slice(0,-4)+".txt";
  assert.equal(fs.statSync(file).size,44+3600*44100*6);
  assert.equal(fs.readFileSync(labels,"utf8").trim().split("\n").length,119);
  assert.equal(fs.readdirSync(path.dirname(file)).length,2);
  console.log("60 minutes, 24-bit WAV, 119 markers, cancellation and duration guard passed",{maxJump,difference});
  fs.unlinkSync(file);
  fs.unlinkSync(labels);
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
