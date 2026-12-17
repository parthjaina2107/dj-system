"use strict";
const {app,BrowserWindow}=require("electron");
const assert=require("node:assert/strict");
async function exercise(){
  const $=s=>document.querySelector(s);
  const wait=async check=>{
    for(let i=0;i<200;i++){
      if(check()) return;
      await new Promise(r=>setTimeout(r,15));
    }
    throw Error(check.toString()+" "+$("#cue-info").textContent);
  };
  const devices=["default","communications","main","phones"].map((id,i)=>({
    deviceId:id,kind:"audiooutput",groupId:i===3?"b":"a",label:i===3?"Phones":"Speakers"
  }));
  navigator.mediaDevices.enumerateDevices=async()=>devices;
  const outputs=[];
  window.AudioContext=class extends OfflineAudioContext {
    constructor(options){
      super(1,24000,24000);
      this.sinkId=options?.sinkId || "";
      outputs.push(this);
    }
    async resume(){}
    async close(){ this.closed=true; }
    async decodeAudioData(){
      const b=this.createBuffer(1,18000,24000);
      b.getChannelData(0).fill(.5);
      return b;
    }
  };
  const drop=new DataTransfer();
  drop.items.add(new File(["track"],"monitor.wav",{type:"audio/wav"}));
  $(".deck").dispatchEvent(new DragEvent("drop",{dataTransfer:drop}));
  const cue=$(".monitor");
  await wait(()=>!cue.disabled);
  cue.click();
  await wait(()=>$("#cue-output").options.length===2);
  if($("#cue-output").options[1].value!=="phones") throw Error("Master alias exposed");
  $("#cue-output").value="phones";
  $("#gear-close").click();
  cue.click();
  await wait(()=>$("#cue-info").textContent.includes("Previewing"));
  const [master,phones]=outputs;
  const peak=async ctx=>(await ctx.startRendering()).getChannelData(0).reduce((a,b)=>Math.max(a,Math.abs(b)),0);
  const levels=await Promise.all([peak(master),peak(phones)]);
  await wait(()=>cue.getAttribute("aria-pressed")==="false");
  cue.click();
  await wait(()=>outputs.length===3 && $("#cue-info").textContent.includes("Previewing"));
  devices.pop();
  navigator.mediaDevices.dispatchEvent(new Event("devicechange"));
  await wait(()=>outputs[2].closed && $("#cue-output").disabled);
  return [phones.sinkId,...levels,cue.getAttribute("aria-pressed")];
}
app.whenReady().then(async()=>{
  const w=new BrowserWindow({show:false,webPreferences:{partition:"monitor-test",backgroundThrottling:false}});
  await w.loadFile(require("node:path").resolve("index.html"));
  const result=await w.webContents.executeJavaScript("("+exercise.toString()+")()",true);
  console.log(result);
  assert.equal(result[0],"phones");
  assert.equal(result[1],0);
  assert.ok(Math.abs(result[2]-0.125)<0.001);
  assert.equal(result[3],"false");
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});

