"use strict";
const {app,BrowserWindow} = require("electron");
const path = require("node:path");

async function test(full,queue) {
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
      const buffer = this.createBuffer(1,this.sampleRate*(queue ? 3 : 10),this.sampleRate);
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
  if (queue) for (const i of [2,3]) dt.items.add(new File(["2"],"extra"+i+".wav",{type:"audio/wav"}));
  $("#queue-files").files=dt.files;
  $("#queue-files").dispatchEvent(new Event("change"));
  await wait(()=>!$("#queue-files").disabled);
  const tags=[...document.querySelectorAll("#plan-inputs input")];
  tags.forEach((el,i)=>{ el.value= i%2 ? "120" : i%4 ? "EDM":"Bollywood"; el.dispatchEvent(new Event("input")); });
  if (queue) {
    const restored=()=>decks.every((d,i)=>d.querySelector("[data-part=title]").textContent==="song"+i);
    tags[3].value="95";
    tags[3].dispatchEvent(new Event("input"));
    $("#queue-preview").click();
    if (!$("#plan-note").textContent.includes("6 tracks") || starts) throw Error($("#plan-note").textContent);
    const labels=()=>Array.from(document.querySelectorAll("#plan-output span"),s=>s.textContent);
    const original=labels();
    $("#plan-output .timing").click();
    const slider=$("#cue-slider");
    slider.value="0.65";
    slider.dispatchEvent(new Event("input",{bubbles:true}));
    $("#cue-snap").click();
    if ($("#timing-cue").valueAsNumber!==0.5) throw Error("Snap failed "+$("#timing-cue").value);
    $("#cue-next").click();
    if ($("#timing-cue").valueAsNumber!==1) throw Error("Beat step failed");
    $("#cue-back").click();
    if ($("#timing-cue").valueAsNumber!==0.5) throw Error("Reverse failed");
    $("#cue-zoom").value="16";
    $("#cue-zoom").dispatchEvent(new Event("change"));
    if (Number(slider.max)-Number(slider.min)!==1 || $("#timing-cue").valueAsNumber!==0.5)
      throw Error("Invalid zoom window");
    if (!$("#beat-lengths [data-count='8']").disabled) throw Error("Incomplete beat selection allowed");
    $("#beat-lengths [data-count='4']").click();
    if ($("#timing-end").valueAsNumber!==2.5 || Number(slider.min)!==2) throw Error("Beat selection failed");
    $("#point-start").click();
    $("#cue-zoom").value="1";
    $("#cue-zoom").dispatchEvent(new Event("change"));
    $("#cue-listen").click();
    await wait(()=>$("#cue-listen").textContent==="Stop cue");
    await wait(()=>decks[0].dataset.playing==="true");
    await wait(()=>!$("#cue-playhead").hidden && parseFloat($("#cue-playhead").style.left)>17);
    if (starts!==1 || !$("#timing-apply").parentElement.inert) throw Error("Cue not isolated");
    $("#cue-listen").click();
    await wait(()=>$("#cue-listen").textContent==="Hear cue");
    if (!$("#cue-playhead").hidden) throw Error("Playhead remained visible");
    $("#point-end").click();
    slider.value="2.16";
    slider.dispatchEvent(new Event("input",{bubbles:true}));
    if ($("#timing-end").valueAsNumber!==2 || $("#timing-cue").valueAsNumber!==0.5)
      throw Error("End snap changed start or missed beat");
    $("#cue-next").click();
    if ($("#timing-end").valueAsNumber!==2.5) throw Error("End beat nudge failed");
    $("#cue-listen").click();
    await wait(()=>$("#cue-listen").textContent==="Stop end");
    await wait(()=>$("#cue-listen").textContent==="Hear end");
    if (starts!==2) throw Error("End preview must play solo");
    $("#timing-length").value="1.5";
    $("#timing-length").dispatchEvent(new Event("input",{bubbles:true}));
    if ($("#timing-end").value!=="") throw Error("Length did not clear fixed end");
    $("#timing-blend").value="0";
    $("#timing-curve").value="linear";
    $("#timing-curve").dispatchEvent(new Event("input",{bubbles:true}));
    if ($("#fade-chart").dataset.shape!=="linear" || !$("#timing-result").textContent.includes("Linear"))
      throw Error("Incorrect curve preview");
    $("#draft-in").click();
    await wait(()=>$("#draft-in").textContent==="Stop blend");
    if (!$("#draft-status").textContent.includes("Short fade") || !$("#draft-status").textContent.includes("extra3.wav"))
      throw Error("Wrong return preview "+$("#draft-status").textContent);
    await wait(()=>!$("#cue-playhead").hidden);
    $("#track-timing").dispatchEvent(new Event("cancel",{cancelable:true}));
    await wait(()=>$("#draft-in").textContent==="Hear return in");
    if (!$("#track-timing").open || !restored()) throw Error("Draft not restored on stop");
    $("#draft-out").click();
    await wait(()=>$("#draft-out").textContent==="Stop blend");
    await wait(()=>$("#fade-chart").dataset.shape==="power");
    if (!$("#draft-status").textContent.includes("song1")) throw Error("Wrong outgoing track");
    await wait(()=>$("#draft-out").textContent==="Hear exit");
    if ($("#fade-chart").dataset.shape!=="linear") throw Error("Draft curve lost");
    if (starts!==6 || !$("#draft-status").hidden || $("#timing-length").value!=="1.5")
      throw Error("Preview changed draft");
    $("#timing-cancel").click();
    if (!restored() || original.join()!==labels().join()) throw Error("Cue draft leaked");
    starts=0;
    $("#suggest-order").click();
    if (labels()[0]!==original[0] || !labels().at(-1).includes("song1") || starts) throw Error("Smart order failed "+labels());
    $("#undo-order").click();
    if (labels().join()!==original.join()) throw Error("Undo failed");
    $("#plan-output button[title='Exclude from sequence']").click();
    if (labels().length!==5) throw Error("Exclude failed");
    $("#undo-order").click();
    if (labels().join()!==original.join()) throw Error("Undo exclusion failed");
    const listen=()=>document.querySelectorAll("#plan-output .listen")[2].click();
    listen();
    await wait(()=>!$("#stop-listening").disabled && !$("#listening").hidden);
    const rect=$("#stop-listening").getBoundingClientRect();
    if (document.elementFromPoint(rect.x+5,rect.y+5)!==$("#stop-listening")) throw Error("Stop button obscured");
    if (!$("#planner").open || starts!==2 || !$("#planner-body").inert) throw Error("Audition did not isolate pair");
    await wait(()=>decks[0].dataset.playing==="true" && decks[2].dataset.playing==="true");
    const signal=new Float32Array(2048);
    meter.getFloatTimeDomainData(signal);
    if (Math.max(...signal)<0.005) throw Error("Silent transition");
    await wait(()=>$("#listening").hidden);
    if (!restored() || labels().join()!==original.join() || $("#run-plan").disabled) throw Error("Lost queue after listening");
    listen();
    await wait(()=>!$("#stop-listening").disabled && !$("#listening").hidden);
    $("#stop-listening").click();
    await wait(()=>$("#listening").hidden);
    if (!restored() || starts!==4 || $("#planner-body").inert) throw Error("Audition stop failed");
    starts=0;
    $("#plan-output button").click();
    $("#queue-blend").value="8";
    $("#queue-blend").dispatchEvent(new Event("change"));
    if (!$("#plan-output span").textContent.includes("song1")) throw Error("Queue order lost");
    $("#run-plan").click();
    await wait(()=>!$("#live-plan").hidden);
    if (!$("#drop-form").hidden || starts!==3) throw Error("Wrong queue controls or sources");
    await wait(()=>!$("#live-fade").hidden && $("#live-fade").dataset.shape==="power");
    await wait(()=>$("#plan-clock").textContent.includes("4/6"),10000);
    const data=new Float32Array(2048);
    meter.getFloatTimeDomainData(data);
    if (Math.max(...data)<0.005) throw Error("Silent handoff");
    await wait(()=>$("#plan-clock").textContent.includes("6/6"),9000);
    await wait(()=>$("#live-plan").hidden);
    if (!restored() || starts!==6 || $("#decks").inert) throw Error("Incomplete queue "+starts);
    $("#assistant").click();
    $("#queue-preview").click();
    if ($("#live-plays").value!=="1" || !$("#listen-return").hidden) throw Error("Unexpected repeat");
    $("#live-plays").value="2";
    $("#live-plays").dispatchEvent(new Event("change"));
    for(let i=0;i<4;i++) $("#plan-output button[title='Exclude from sequence']").click();
    if ($("#listen-return").hidden || !$("#plan-note").textContent.includes("4 tracks") || starts!==6)
      throw Error("Repeat preview changed playback or lost edits");
    $("#listen-return").click();
    await wait(()=>!$("#listening").hidden && !$("#stop-listening").disabled);
    if (starts!==8 || !$("#listen-title").textContent.includes("extra3.wav")) throw Error("Wrong return audition");
    $("#stop-listening").click();
    await wait(()=>$("#listening").hidden);
    $("#run-plan").click();
    await wait(()=>$("#plan-clock").textContent.includes("Pass 2/2"),9000);
    if (!$("#plan-clock").textContent.includes("3/4") || starts!==12) throw Error("Repeat boundary missed");
    $("#stop-plan").click();
    await new Promise(resolve=>setTimeout(resolve,400));
    meter.getFloatTimeDomainData(data);
    if (!restored() || !$("#live-plan").hidden || Math.max(...data)>0.0001) throw Error("Queue stop failed");
    $("#assistant").click();
    $("#queue-preview").click();
    if ($("#live-plays").value!=="1" || !$("#listen-return").hidden) throw Error("Repeat leaked into new preview");
    return "Rotation, signal, completion, return audition, second pass, stop and reset passed";
  }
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
  if (!full) preview("15 seconds high energy");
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
  await wait(()=>starts>=4,full ? 45000 : 6000);
  const data = new Float32Array(2048);
  meter.getFloatTimeDomainData(data);
  if(Math.max(...data)<0.005) throw Error("silent mix");
  if (full) {
    await wait(()=>$("#live-plan").hidden,910000);
    if (starts !== 28 || !$("#status").textContent.includes("finished")) throw Error("Incomplete performance: "+starts);
  } else {
    await wait(()=>$("#plan-clock").textContent.includes("0:14"),16000);
    $("#stop-plan").click();
  }
  await new Promise(r=>setTimeout(r,300));
  meter.getFloatTimeDomainData(data);
  if(Math.max(...data)>0.0001 || $("#decks").inert || starts<6) throw Error("Stop failed "+starts);
  if (!decks.every((d,i)=>d.querySelector("[data-part=title]").textContent==="song"+i)) throw Error("Deck lost");
  if (!full) {
    const parts = ["vocals","drums","bass"];
    let index = 0;
    window.musicSources = {
      async separate([samples]) {
        const chosen = parts[index++];
        return Object.fromEntries(parts.map(part=>[part,[part === chosen ? samples : new Float32Array(samples.length)]]));
      }
    };
    for (const deck of decks) {
      deck.querySelector("[data-part=separate]").click();
      await wait(()=>deck.querySelector("[data-part=stemBadge]").textContent==="Ready");
    }
    $("#assistant").click();
    preview("1 minute vocals A drums B bass C");
    const before = starts;
    $("#run-plan").click();
    await wait(()=>decks.every(d=>d.dataset.playing==="true"));
    if (starts!==before+3) throw Error("Expected exactly one part per deck");
    $("#drop-command").value="Drop in 2 seconds";
    $("#drop-form").requestSubmit();
    await new Promise(r=>setTimeout(r,1800));
    $("#cancel-drop").click();
    await new Promise(r=>setTimeout(r,340));
    meter.getFloatTimeDomainData(data);
    if (Math.max(...data)<0.05 || !$("#drop-note").textContent.includes("cancelled")) throw Error("Cancelled drop did not restore level");
    $("#auto-dj").click();
    await wait(()=>$("#live-plan").hidden);
  }
  return [context.currentTime,starts];
}
app.whenReady().then(async()=>{
  const w=new BrowserWindow({show:false,webPreferences:{partition:"live-test",backgroundThrottling:false,autoplayPolicy:"no-user-gesture-required"}});
  w.webContents.setAudioMuted(true);
  await w.loadFile(path.resolve("index.html"));
  const full = process.argv.includes("--full");
  const queue = process.argv.includes("--queue");
  const result = await w.webContents.executeJavaScript("("+test.toString()+")("+full+","+queue+")",true);
  console.log(queue ? "Queue" : full ? "Full 15-minute performance" : "Last-second stop",result);
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
