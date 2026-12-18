"use strict";
const {app,BrowserWindow} = require("electron");
const path = require("node:path");
async function exercise() {
  const $ = s => document.querySelector(s);
  const wait = async fn => {
    for (let i=0;i<300;i++) {
      if (fn()) return;
      await new Promise(r=>setTimeout(r,15));
    }
    throw Error(fn.toString() + $("#sets-note").textContent + $("#status").textContent);
  };
  let saved, absent = false;
  window.musicSources = {
    localRef: async file => file.name,
    sets: async (action,id,data) => {
      if (action === "save") { saved = structuredClone(data); return true; }
      if (action === "open") return structuredClone(saved);
      if (action === "audio") return absent && id === "a.wav" ? null : new ArrayBuffer(8);
      if (action === "available") return id.map(()=>true);
    }
  };
  window.confirm = () => true;
  window.AudioContext = class extends AudioContext {
    async decodeAudioData() { return this.createBuffer(1, this.sampleRate*10, this.sampleRate); }
  };
  const a = $(".deck");
  const part = k => a.querySelector('[data-part="'+k+'"]');
  const dataTransfer = new DataTransfer();
  dataTransfer.items.add(new File(["x"],"a.wav",{type:"audio/wav"}));
  a.dispatchEvent(new DragEvent("drop",{dataTransfer}));
  await wait(()=>a.dataset.loaded==="true");
  part("hotCues").children[0].click();
  part("seek").value = 3;
  part("seek").dispatchEvent(new Event("change"));
  part("beat").click();
  part("hotCues").children[1].click();
  part("bpm").value = "127";
  part("bpm").dispatchEvent(new Event("change"));
  part("loop").click();
  $("#sets-button").click();
  $("#sets-decks button").click();
  await wait(()=>!$("#sets-dialog").inert);
  $("#set-length").value="timed";
  $("#deck-seconds").value="45";
  $("#blend-beats").value="8";
  $("#smart-order").checked=true;
  $("#sets-save").click();
  await wait(()=>$("#sets-note").textContent.includes("Saved Set"));
  if (saved.favorites.length!==1 || saved.decks[0].cue!==3) throw Error("save");
  $("#deck-seconds").value="10";
  $("#blend-beats").value="4";
  $("#smart-order").checked=false;
  $("#sets-open").click();
  await wait(()=>$("#sets-note").textContent.includes("Opened paused"));
  if ($("#deck-time").textContent!=="45s" || $("#blend-beats").value!=="8" ||
      !$("#smart-order").checked || $("#deck-window").hidden) throw Error("Timing restore");
  if (part("bpm").value!=="127" || part("seek").valueAsNumber!==3 || part("loop").getAttribute("aria-pressed")!=="true" || part("playLabel").textContent!=="Play") throw Error("paused restore");
  const pads = part("hotCues").children;
  pads[0].click();
  if (part("seek").valueAsNumber!==0) throw Error("Lost hot cue at zero");
  pads[1].click();
  if (part("seek").valueAsNumber!==3) throw Error("Lost second hot cue");
  part("clearPad").click();
  pads[1].click();
  if (pads[1].dataset.set!=="false") throw Error("Hot cue clear failed");
  absent = true;
  $("#sets-open").click();
  await wait(()=>$("#sets-note").textContent.includes("unavailable"));
  $("#sets-decks button").click();
  await wait(()=>!$("#sets-dialog").inert);
  const input = $("#sets-relink");
  input.files = dataTransfer.files;
  absent = false;
  input.dispatchEvent(new Event("change"));
  await wait(()=>$("#sets-note").textContent.includes("Relinked"));
  if (part("bpm").value!=="127") throw Error("correction lost");
}
app.whenReady().then(async()=>{
  const win = new BrowserWindow({show:false,webPreferences:{partition:"sets-test",backgroundThrottling:false}});
  await win.loadFile(path.resolve("index.html"));
  await win.webContents.executeJavaScript("("+exercise.toString()+")()",true);
  console.log("Paused restore, corrections and relink passed");
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
