"use strict";
const {app,BrowserWindow}=require("electron");
const path=require("node:path");

async function exercise() {
  const $=s=>document.querySelector(s);
  const decks=[...document.querySelectorAll(".deck")];
  const titles=()=>decks.map(d=>d.querySelector("[data-part=title]").textContent).join("/");
  const wait=async f=>{
    for(let i=0;i<300;i++){
      if(f())return;
      await new Promise(resolve=>setTimeout(resolve,20));
    }
    throw Error(f+" "+$("#picker-status").textContent);
  };
  const drop=(i,names)=>{
    const dataTransfer=new DataTransfer();
    for (const name of names) dataTransfer.items.add(new File([name],name+".wav",{type:"audio/wav"}));
    decks[i].dispatchEvent(new DragEvent("drop",{dataTransfer}));
  };
  let resume;
  window.AudioContext=class extends AudioContext {
    async decodeAudioData(bytes){
      const name=new TextDecoder().decode(bytes);
      if(name==="bad")throw Error("Invalid audio");
      if(name==="delay")await new Promise(resolve=>{resume=resolve;});
      return this.createBuffer(1,this.sampleRate*6,this.sampleRate);
    }
  };
  drop(2,["one","two","three"]);
  await wait(()=>!$("#music-picker").open);
  if(titles()!=="two/three/one" || decks.some(d=>d.dataset.playing==="true")) throw Error(titles());
  const unchanged=async names=>{
    drop(1,names);
    await wait(()=>$("#picker-status").dataset.error==="true");
    if(titles()!=="two/three/one") throw Error("Partial commit");
    $("#close-picker").click();
  };
  await unchanged(["new","bad"]);
  await unchanged(["a","b","c","d"]);
  drop(0,["delay","later"]);
  await wait(()=>!!resume);
  $("#close-picker").click();
  resume();
  await new Promise(resolve=>setTimeout(resolve,50));
  if(titles()!=="two/three/one") throw Error("Cancel");
  decks[1].querySelector("[data-part=play]").click();
  await wait(()=>decks[1].dataset.playing==="true");
  await unchanged(["blocked","live"]);
  if(decks[1].dataset.playing!=="true")throw Error("Interrupted playback");
  drop(2,["four","five"]);
  await wait(()=>!$("#music-picker").open);
  if(titles()!=="five/three/four" || decks[1].dataset.playing!=="true")throw Error("Untouched deck");
}
app.whenReady().then(async()=>{
  const win=new BrowserWindow({show:false,webPreferences:{partition:"batch-check",backgroundThrottling:false,autoplayPolicy:"no-user-gesture-required"}});
  win.webContents.setAudioMuted(true);
  await win.loadFile(path.resolve("index.html"));
  await win.webContents.executeJavaScript("("+exercise.toString()+")()",true);
  console.log("Batch order, cancellation, decode failure, overflow and live deck guards passed");
  app.exit(0);
}).catch(err=>{console.error(err);app.exit(1);});
