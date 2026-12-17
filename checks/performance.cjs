"use strict";
const {app,BrowserWindow} = require("electron");
const path = require("node:path");

async function test() {
  const $ = s => document.querySelector(s);
  const wait = async (condition,timeout=6000) => {
    const end = performance.now()+timeout;
    while (performance.now()<end) {
      if (condition()) return;
      await new Promise(r=>setTimeout(r,30));
    }
    throw Error(condition.toString()+" "+$("#plan-note").textContent+" "+$("#status").textContent);
  };
  let context, starts=0, meter;
  window.AudioContext = class extends AudioContext {
    constructor() {super(); context=this;}
    createAnalyser() { return meter=super.createAnalyser(); }
    createBufferSource() { starts++; return super.createBufferSource(); }
    async decodeAudioData() {
      const buffer = this.createBuffer(1,this.sampleRate*10,this.sampleRate);
      for (let i=0;i<buffer.length;i++) buffer.getChannelData(0)[i]=0.09*Math.sin(2*Math.PI*i*220/this.sampleRate);
      return buffer;
    }
  };
  const decks = [...document.querySelectorAll(".deck")];
  for (const [i,deck] of decks.entries()) {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(["1"],"song"+i+".wav",{type:"audio/wav"}));
    deck.dispatchEvent(new DragEvent("drop",{dataTransfer}));
    await wait(()=>deck.dataset.loaded==="true");
    const bpm = deck.querySelector("[data-part=bpm]");
    bpm.value=120; bpm.dispatchEvent(new Event("change"));
  }
  await wait(()=>!$("#auto-dj").disabled);
  $("#assistant").click();
  const dt = new DataTransfer();
  dt.items.add(new File(["2"],"extra.wav",{type:"audio/wav"}));
  $("#queue-files").files=dt.files;
  $("#queue-files").dispatchEvent(new Event("change"));
  await wait(()=>!$("#queue-files").disabled);
  const tags=[...document.querySelectorAll("#plan-inputs input")];
  tags.forEach((el,i)=>{ el.value= i%2 ? "120" : i%4 ? "EDM":"Bollywood"; el.dispatchEvent(new Event("input")); });
  function preview(text) {
    $("#request").value=text;
    $("#plan-form").requestSubmit();
  }
  preview("15 min techno");
  if (!$("#run-plan").disabled) throw Error("Missing genre accepted");
  preview("15 min vocals A");
  if (!$("#run-plan").disabled) throw Error("Missing stem accepted");
  preview("Build a 15-minute Bollywood and EDM set");
  if (!$("#plan-note").textContent.includes("15:00") || starts) throw Error("Invalid preview");
  preview("15 seconds high energy");
  $("#plan-output button").click();
  if (!$("#plan-output span").textContent.includes("song1")) throw Error("Move failed");
  $("#run-plan").click();
  await wait(()=>!$("#live-plan").hidden);
  $("#drop-form").requestSubmit();
  if (!$("#drop-note").textContent.includes("Beat")) throw Error("No planned beat");
  $("#cancel-drop").click();
  if (!$("#cancel-drop").hidden) throw Error("Didn't cancel");
  $("#drop-command").value = "Drop in 2 seconds";
  $("#drop-form").requestSubmit();
  await wait(()=>$("#drop-note").textContent.includes("Dropped"));
  await wait(()=>starts>=4);
  const data = new Float32Array(2048);
  meter.getFloatTimeDomainData(data);
  if(Math.max(...data)<0.005) throw Error("silent mix");
  await wait(()=>$("#plan-clock").textContent.includes("0:14"),16000);
  $("#stop-plan").click();
  await new Promise(r=>setTimeout(r,300));
  meter.getFloatTimeDomainData(data);
  if(Math.max(...data)>0.0001 || $("#decks").inert || starts<6) throw Error("Stop failed "+starts);
  if (!decks.every((d,i)=>d.querySelector("[data-part=title]").textContent==="song"+i)) throw Error("Deck lost");
  return [context.currentTime,starts];
}
app.whenReady().then(async()=>{
  const w=new BrowserWindow({show:false,webPreferences:{partition:"live-test",backgroundThrottling:false,autoplayPolicy:"no-user-gesture-required"}});
  w.webContents.setAudioMuted(true);
  await w.loadFile(path.resolve("index.html"));
  console.log("Performance and last-second stop",await w.webContents.executeJavaScript("("+test.toString()+")()",true));
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
