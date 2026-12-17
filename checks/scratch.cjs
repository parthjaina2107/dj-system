"use strict";
const {app,BrowserWindow}=require("electron");
const assert=require("node:assert/strict");
async function exercise(){
  const deck=document.querySelector(".deck");
  const part=k=>deck.querySelector('[data-part="'+k+'"]');
  let ctx;
  const calls=[];
  window.AudioContext=class extends AudioContext {
    constructor(){super();ctx=this;}
    createBufferSource(){
      const node=super.createBufferSource();
      calls.push(node);
      return node;
    }
    async decodeAudioData(){
      const b=this.createBuffer(1,this.sampleRate*4,this.sampleRate);
      const pcm=b.getChannelData(0);
      for(let i=0;i<pcm.length;i++) pcm[i]=0.2*i/pcm.length;
      return b;
    }
  };
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  const dataTransfer=new DataTransfer();
  dataTransfer.items.add(new File(["1"],"jog.wav",{type:"audio/wav"}));
  deck.dispatchEvent(new DragEvent("drop",{dataTransfer}));
  for(let i=0;i<100 && deck.dataset.loaded!=="true";i++) await wait(20);
  part("seek").value=1;
  part("seek").dispatchEvent(new Event("change"));
  const platter=part("platter");
  platter.setPointerCapture=()=>{};
  const rect=platter.getBoundingClientRect();
  const send=(type,angle)=>platter.dispatchEvent(new PointerEvent(type,{pointerId:5,
    clientX:rect.x+rect.width/2+40*Math.cos(angle),clientY:rect.y+rect.height/2+40*Math.sin(angle)}));
  send("pointerdown",0);
  await wait(30);
  send("pointermove",0.4);
  send("pointerup",0.4);
  if(calls.length) throw Error("Default jog played audio");
  part("scratch").checked=true;
  send("pointerdown",0);
  await wait(35);
  send("pointermove",0.2);
  await wait(35);
  send("pointermove",0);
  send("pointerup",0);
  const dirs=calls.map(n=>{
    const s=n.buffer.getChannelData(0);
    return Math.sign(s[s.length-1]-s[0]);
  });
  if(part("playLabel").textContent!=="Play") throw Error("Unexpected transport");
  part("play").click();
  await wait(150);
  send("pointerdown",0);
  await wait(35);
  send("pointermove",0.4);
  send("pointercancel",0.4);
  await wait(150);
  if(part("playLabel").textContent!=="Pause" || ctx.state!=="running") throw Error("Playback lost");
  return dirs;
}
app.whenReady().then(async()=>{
  const w=new BrowserWindow({show:false,webPreferences:{partition:"jog-test",backgroundThrottling:false,autoplayPolicy:"no-user-gesture-required"}});
  w.webContents.setAudioMuted(true);
  await w.loadFile(require("node:path").resolve("index.html"));
  const dirs=await w.webContents.executeJavaScript("("+exercise.toString()+")()",true);
  assert.deepEqual(dirs,[1,-1]);
  console.log("Silent jog, forward/reverse scratch and cancellation passed");
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
