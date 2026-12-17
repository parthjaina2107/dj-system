"use strict";
const {app,BrowserWindow}=require("electron");
async function exercise(){
  const $=id=>document.getElementById(id);
  const wait=async predicate=>{
    for(let i=0;i<300;i++){
      if(predicate()) return;
      await new Promise(r=>setTimeout(r,15));
    }
    throw Error(predicate.toString());
  };
  const port=Object.assign(new EventTarget(),{name:"Test",id:"test",state:"connected",async open(){},async close(){}});
  const send=(...data)=>port.dispatchEvent(Object.assign(new Event("midimessage"),{data}));
  const access={inputs:new Map([[port.id,port]])};
  navigator.requestMIDIAccess=async()=>access;
  window.AudioContext=class extends AudioContext {
    async decodeAudioData(){return this.createBuffer(1,10*this.sampleRate,this.sampleRate);}
  };
  for (const deck of document.querySelectorAll(".deck")) {
    const dataTransfer=new DataTransfer();
    dataTransfer.items.add(new File(["test"],"file.wav",{type:"audio/wav"}));
    deck.dispatchEvent(new DragEvent("drop",{dataTransfer}));
    await wait(()=>deck.dataset.loaded==="true");
  }
  await wait(()=>!$("auto-dj").disabled);
  $("gear").click();
  $("midi-connect").click();
  await wait(()=>!$("midi-input").disabled);
  const connect=()=>{
    $("midi-input").value="test";
    $("midi-input").dispatchEvent(new Event("change"));
  };
  connect();
  const learn=(name,...msg)=>{
    $("midi-action").value=name;
    $("midi-learn").click();
    send(...msg);
  };
  learn("Crossfader",176,8,120);
  learn("A · Play / pause",144,60,100);
  learn("A · Jog ±1",176,10,1);
  learn("A · Hot cue 1",144,61,64);
  if($("crossfade").value!== "50" || $("midi-bindings").children.length!==4) throw Error("Learning changed mix");
  $("gear-close").click();
  await wait(()=>!$("gear-panel").open);
  send(176,8,127);
  send(176,10,1);
  send(144,61,127);
  const deck=document.querySelector(".deck");
  if ($("crossfade").value!=="100" || deck.querySelector("[data-part=seek]").valueAsNumber!==0.05 ||
      deck.querySelector("[data-part=hotCues] button").dataset.set!=="true") throw Error("Control dispatch");
  send(144,60,127);
  await wait(()=>deck.dataset.playing==="true");
  send(144,60,127);
  send(128,60,0);
  if(deck.dataset.playing!=="true") throw Error("Repeated press");
  $("set-length").value="30";
  $("set-length").dispatchEvent(new Event("change"));
  $("auto-dj").click();
  await wait(()=>$("auto-dj").getAttribute("aria-pressed")==="true");
  send(176,8,0);
  if($("crossfade").value!=="100") throw Error("Locked control changed");
  port.state="disconnected";
  access.onstatechange();
  if($("auto-dj").getAttribute("aria-pressed")!=="true") throw Error("Interrupted set");
  $("auto-dj").click();
  send(176,8,0);
  if($("crossfade").value!=="100") throw Error("Stale MIDI");
  port.state="connected";
  access.onstatechange();
  connect();
  if($("midi-bindings").children.length!==4) throw Error("Lost mappings");
}
app.whenReady().then(async()=>{
  const win=new BrowserWindow({show:false,webPreferences:{partition:"midi-test",backgroundThrottling:false,autoplayPolicy:"no-user-gesture-required"}});
  win.webContents.setAudioMuted(true);
  await win.loadFile(require("node:path").resolve("index.html"));
  await win.webContents.executeJavaScript("("+exercise.toString()+")()",true);
  console.log("MIDI learning, input, lockout, disconnect and reconnect passed");
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
