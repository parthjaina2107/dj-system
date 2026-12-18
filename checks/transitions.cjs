"use strict";
const {app,BrowserWindow}=require("electron");
const assert=require("node:assert/strict");
const path=require("node:path");
async function render(stop,bass,phrase,timed) {
  const rate=24000, starts=[];
  const $=s=>document.querySelector(s);
  let ctx,index=0;
  window.AudioContext=class extends OfflineAudioContext {
    constructor(){ super(1,rate*29,rate);ctx=this; }
    async resume(){}
    createBufferSource() {
      const source=super.createBufferSource();
      const start=source.start.bind(source);
      source.start=(when,offset)=>{starts.push(when);start(when,offset);};
      return source;
    }
    createDynamicsCompressor(){return Object.assign(this.createGain(),{threshold:{},ratio:{}});}
    async decodeAudioData() {
      const b=this.createBuffer(1,(phrase?40:12)*rate,rate);
      if(phrase){ b.getChannelData(0).fill(index++===0?0.1:0); return b; }
      const hz=(bass ? [60,80,100] : [880,1100,1320])[index++];
      const data=b.getChannelData(0);
      for(let i=0;i<data.length;i++) data[i]=0.2*Math.sin(i*hz*2*Math.PI/rate);
      return b;
    }
  };
  async function wait(test) {
    for(let i=0;i<500;i++){
      if(test())return;
      await new Promise(r=>setTimeout(r,10));
    }
    throw Error($("#blend-plan").textContent+" "+$("#status").textContent);
  }
  const mode=$("#set-length");
  mode.value=phrase?"smart":"30";
  mode.dispatchEvent(new Event("change"));
  const decks=[...document.querySelectorAll(".deck")];
  for(const deck of decks) {
    const transfer=new DataTransfer();
    transfer.items.add(new File(["a"],"tone.wav",{type:"audio/wav"}));
    deck.dispatchEvent(new DragEvent("drop",{dataTransfer:transfer}));
    await wait(()=>deck.dataset.loaded==="true");
    for(const [name,value,event] of [["level",100,"input"],["bpm",120,"change"],["key",0,"change"]]){
      const el=deck.querySelector('[data-part="'+name+'"]');
      el.value=value; el.dispatchEvent(new Event(event));
    }
    deck.querySelector('[data-part="beat"]').click();
  }
  await wait(()=>!$("#auto-dj").disabled);
  if (!phrase) {
    const setKey=(deck,value)=>{
      const key=deck.querySelector('[data-part="key"]');
      key.value=value;
      key.dispatchEvent(new Event("change"));
    };
    setKey(decks[1],1);
    setKey(decks[2],7);
    $("#smart-order").click();
    if (!/A .*→ C .*→ B /.test($("#blend-plan").textContent)) throw Error("Unexpected smart order");
    $("#smart-order").click();
    setKey(decks[1],0);
    setKey(decks[2],0);
  }
  if(timed){
    mode.value="timed";
    mode.dispatchEvent(new Event("change"));
    $("#deck-seconds").value="10";
    $("#deck-seconds").dispatchEvent(new Event("input"));
    $("#blend-beats").value="4";
    $("#blend-beats").dispatchEvent(new Event("change"));
    if($("#deck-window").hidden || $("#deck-time").textContent!=="10s" ||
      !$("#blend-plan").textContent.includes("Total 0:26"))throw Error($("#blend-plan").textContent);
  }
  const preview=$("#blend-plan").textContent;
  if(starts.length)throw Error("Preview started playback");
  $("#auto-dj").click();
  await wait(()=>$("#auto-dj").getAttribute("aria-pressed")==="true");
  if (timed && (!$("#deck-seconds").disabled || !$("#blend-beats").disabled)) throw Error("Timing lock");
  const paused=stop && ctx.suspend(stop);
  const output=ctx.startRendering();
  if(paused) {
    await paused;
    $("#auto-dj").click();
    await OfflineAudioContext.prototype.resume.call(ctx);
  }
  const data=(await output).getChannelData(0);
  await wait(()=>!mode.disabled);
  if (phrase) {
    const edge=Math.round((starts[0]+16)*rate);
    const before=data[edge-1000];
    const join=data.subarray(edge-480,edge+1);
    return {before,min:Math.min(...join)/before,max:Math.max(...join)/before};
  }
  if (decks.some(d=>d.querySelector('[data-part="tempo"]').valueAsNumber!==0 ||
    d.querySelector('[data-part="low"]').valueAsNumber!==0) || $("#smart-order").disabled)
    throw Error("Manual controls were not restored");
  const rms=t=>{
    let energy=0;
    const start=Math.round((starts[0]+t)*rate);
    for(let i=start;i<start+rate/10;i++)energy+=data[i]**2;
    return Math.sqrt(energy/(rate/10));
  };
  const relative=t=>rms(t)/rms(1);
  return {starts,preview,levels:stop ? [] : [8.1,9,9.4,9.95,10.6,11,11.8,16.1,18,19.8].map(relative),
    tail:data.subarray(Math.round(((stop||28)+0.1)*rate)).reduce((m,v)=>Math.max(m,Math.abs(v)),0),
    status:$("#status").textContent};
}
app.whenReady().then(async()=>{
  const w=new BrowserWindow({show:false,webPreferences:{partition:"mix-test",backgroundThrottling:false}});
  await w.loadFile(path.resolve("index.html"));
  const join=await w.webContents.executeJavaScript("("+render.toString()+")(17,false,true)",true);
  console.log("Phrase join",join);
  assert.ok(join.before>0 && join.min>0.995 && join.max<1.005);
  await w.loadFile(path.resolve("index.html"));
  const timed=await w.webContents.executeJavaScript("("+render.toString()+")(0,false,false,true)",true);
  assert.deepEqual(timed.starts.map(t=>Math.round((t-timed.starts[0])*1000)),[0,8000,16000]);
  assert.match(timed.status,/finished/);
  for(const [stop,bass] of [[0,false],[0,true],[10,true],[0.5,false]]){
    await w.loadFile(path.resolve("index.html"));
    const result=await w.webContents.executeJavaScript("("+render.toString()+")("+stop+","+bass+")",true);
    console.log(result);
    assert.deepEqual(result.starts.map(x=>Math.round((x-result.starts[0])*1000)),[0,8000,16000]);
    assert.ok(result.tail<0.00001);
    assert.match(result.status,stop ? /stopped/ : /finished/);
    if(bass)assert.match(result.preview,/Bass swap/);
    if(!stop&&!bass)assert.ok(result.levels.every(x=>Math.abs(x-1)<0.025));
    if(!stop&&bass)assert.ok(result.levels.every(x=>x>0.85&&x<1.05));
  }
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
