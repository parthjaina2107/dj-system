"use strict";
const {app,BrowserWindow}=require("electron");
const path=require("node:path");
const assert=require("node:assert/strict");

async function render() {
  const rate=24000;
  let context;
  window.AudioContext=class extends OfflineAudioContext {
    constructor() { super(1,rate*5,rate); context=this; }
    async resume(){}
    createDynamicsCompressor(){return Object.assign(this.createGain(),{threshold:{},ratio:{}});}
    async decodeAudioData(){
      const b=this.createBuffer(1,rate*6,rate);
      const pcm=b.getChannelData(0);
      for(let i=0;i<pcm.length;i++) pcm[i]=0.02*(1+Math.floor(i/rate*2));
      return b;
    }
  };
  const deck=document.querySelector(".deck");
  const ui=key=>deck.querySelector('[data-part="'+key+'"]');
  const dataTransfer=new DataTransfer();
  dataTransfer.items.add(new File(["1"],"ramp.wav",{type:"audio/wav"}));
  deck.dispatchEvent(new DragEvent("drop",{dataTransfer}));
  for(let i=0;i<300 && document.querySelector("#auto-dj").disabled;i++){
    if(deck.dataset.loaded==="true" && !ui("key").options[0].text.includes("Analyzing")) break;
    await new Promise(r=>setTimeout(r,10));
  }
  ui("livePanel").open=true;
  ui("bpm").value=120;
  ui("bpm").dispatchEvent(new Event("change"));
  ui("beat").click();
  ui("beatSize").value="1";
  ui("play").click();
  await new Promise(r=>setTimeout(r,50));
  const steps=[
    [0.22,()=>ui("beatLoop").click()],
    [1.22,()=>ui("beatLoop").click()],
    [2.25,()=>ui("roll").dispatchEvent(new KeyboardEvent("keydown",{code:"Space"}))],
    [3.28,()=>window.dispatchEvent(new Event("blur"))],
    [4.3,()=>ui("play").click()]
  ];
  const stops=steps.map(([t])=>context.suspend(t));
  const output=context.startRendering();
  for(const [i,[,act]] of steps.entries()){
    await stops[i];
    act();
    await OfflineAudioContext.prototype.resume.call(context);
  }
  const samples=(await output).getChannelData(0);
  return [0.2,0.8,1.12,1.75,2.2,2.8,3.1,3.8,4.7].map(t=>Math.round(samples[Math.round(t*rate)]/samples[4800]));
}
app.whenReady().then(async()=>{
  const w=new BrowserWindow({show:false,webPreferences:{partition:"pads-test",backgroundThrottling:false}});
  await w.loadFile(path.resolve("index.html"));
  const result=await w.webContents.executeJavaScript("("+render.toString()+")()",true);
  console.log(result);
  assert.deepEqual(result,[1,1,1,2,3,3,3,6,0]);
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
