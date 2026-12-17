"use strict";
// Original synthetic tracks for an audible Quick set regression check.
const {app,BrowserWindow} = require("electron");
const path=require("node:path");
const assert=require("node:assert/strict");
const fs=require("node:fs/promises");
const {execFileSync}=require("node:child_process");

async function exercise() {
  const rate=44100;
  const starts=[];
  const tempos=[120,126,116];
  const $=s=>document.querySelector(s);
  let ctx,sourceIndex=0;
  function compose(buffer,index){
    const pcm=buffer.getChannelData(0);
    const tau=Math.PI*2;
    const roots=[45,41,48,43];
    const scale=[69,72,76,79,81,84,88];
    const tune=[[0,2,1,2,3,2,1,2],[2,4,5,2,3,4,2,1],[4,2,1,2,0,1,3,2]][index];
    let seed=127;
    const pitch=note=>440*Math.pow(2,(note-69)/12);
    const sin=Math.sin, exp=Math.exp;
    for(let i=0;i<pcm.length;i++) {
      const t=i/rate*tempos[index]/120;
      const beat=t*2;
      const bar=Math.floor(beat/4);
      const b=t%0.5;
      const root=roots[bar%4];
      const noise=(seed=seed*16807%2147483647)/1073741824-1;
      const kick=0.45*exp(-14*b)*sin(tau*(52*b+2.1*(1-exp(-44*b))));
      const snare=t%1>=0.5 ? (noise*0.2+0.11*sin(tau*185*b))*exp(-30*b) : 0;
      const hat=noise*(b>=0.25 ? 0.115:0.038)*exp(-(index===1?39:65)*(t%(index===1?0.125:0.25)));
      const sub=tau*pitch(root-12)*b;
      const bass=0.22*(sin(sub)+0.32*sin(2*sub))*Math.min(1,b*8)*exp(-2*b)*Math.min(1,(0.5-b)*55);
      const step=Math.floor(t*4);
      const u=t%0.25;
      const phase=tau*pitch(scale[tune[step%8]])*u;
      const pluck=(sin(phase)+0.2*sin(phase*2)+0.09*sin(phase*3))*exp(-u*(index===2?10:18))*Math.min(1,u*220)*Math.min(1,(0.25-u)*100);
      const pad=(sin(tau*pitch(root+12)*t)+sin(tau*pitch(root+19)*t))*0.047*Math.sin(Math.PI*(t%2)/2);
      const melody=(index===0?0.09:index===1?0.06:0.15)*pluck;
      pcm[i]=kick+snare+hat+bass+melody+pad;
    }
    const echo=Math.round(rate*0.375*120/tempos[index]);
    for(let i=pcm.length-1;i>=echo;i--) pcm[i]=0.88*pcm[i]+0.10*pcm[i-echo];
  }
  window.AudioContext=class extends OfflineAudioContext {
    constructor(){super(1,rate*58,rate);ctx=this;}
    async resume(){}
    async decodeAudioData(){
      const index=sourceIndex++;
      const buffer=this.createBuffer(1,Math.round(rate*24*120/tempos[index]),rate);
      compose(buffer,index);
      return buffer;
    }
    createBufferSource(){
      const source=super.createBufferSource(),start=source.start.bind(source);
      source.start=(when,offset)=>{starts.push(when);start(when,offset);};
      return source;
    }
  };
  const wait=async check=>{
    for(let i=0;i<500;i++){
      if(check())return;
      await new Promise(r=>setTimeout(r,20));
    }
    throw Error($("#status").textContent);
  };
  const decks=[...document.querySelectorAll(".deck")];
  $("#set-length").value="30";
  $("#set-length").dispatchEvent(new Event("change"));
  for(const [i,deck] of decks.entries()){
    const dt=new DataTransfer();
    dt.items.add(new File(["demo"],"Demo "+i+".wav",{type:"audio/wav"}));
    deck.dispatchEvent(new DragEvent("drop",{dataTransfer:dt}));
    await wait(()=>deck.dataset.loaded==="true");
    for(const [part,value] of [["level",90],["bpm",tempos[i]],["key",21]]){
      const el=deck.querySelector('[data-part="'+part+'"]');
      el.value=value;
      el.dispatchEvent(new Event(part==="level"?"input":"change"));
    }
    deck.querySelector('[data-part=beat]').click();
  }
  await wait(()=>!$("#auto-dj").disabled);
  const preview=$("#blend-plan").textContent;
  $("#auto-dj").click();
  await wait(()=>starts.length===3);
  const raw=(await ctx.startRendering()).getChannelData(0);
  const pcm=new Int16Array(56*rate);
  let peak=0,min=1;
  for(let i=0;i<pcm.length;i++){
    const value=raw[i+Math.round(0.025*rate)];
    peak=Math.max(peak,Math.abs(value));
    pcm[i]=Math.round(value*32767);
  }
  for(let i=0;i<54*rate;i+=rate/2){
    let energy=0;
    for(let j=i;j<i+rate/2;j++)energy+=raw[j]*raw[j];
    min=Math.min(min,Math.sqrt(energy*2/rate));
  }
  return {preview,starts,peak,min,pcm:pcm.buffer};
}
app.whenReady().then(async()=>{
  const w=new BrowserWindow({show:false,webPreferences:{partition:"mix-demo",backgroundThrottling:false}});
  await w.loadFile(path.resolve("index.html"));
  const {pcm,...info}=await w.webContents.executeJavaScript("("+exercise.toString()+")()",true);
  console.log(info);
  assert.ok(info.min>0.01 && info.peak<1);
  assert.deepEqual(info.starts.map(t=>Math.round((t-info.starts[0])*1000)),[0,16000,32000]);
  await fs.mkdir("dist",{recursive:true});
  execFileSync("ffmpeg.exe",["-v","error","-y","-f","s16le","-ar","44100","-ac","1","-i","pipe:0","-b:a","192k","dist/Auto DJ 1.3 - Three decks.mp3"],{input:Buffer.from(pcm),windowsHide:true});
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
