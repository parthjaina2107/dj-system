"use strict";
// Isolated portable-build soak test. No user files or microphone input.
const fs = require("node:fs/promises");
const path = require("node:path");
const assert = require("node:assert/strict");

async function exercise(seconds) {
  const $ = s => document.querySelector(s);
  const wait = ms => new Promise(resolve => setTimeout(resolve,ms));
  const until = async predicate => {
    for (let i=0;i<400;i++) {
      if (predicate()) return;
      await wait(50);
    }
    throw Error(predicate.toString() + " " + $("#status").textContent);
  };
  function tone(hz) {
    const rate = 44100, frames = rate*8;
    const bytes = new ArrayBuffer(44+frames*2);
    const view = new DataView(bytes);
    const word = (i,s) => new Uint8Array(bytes,i,4).set(new TextEncoder().encode(s));
    word(0,"RIFF"); word(8,"WAVE"); word(12,"fmt "); word(36,"data");
    for (const [p,v] of [[4,bytes.byteLength-8],[16,16],[24,rate],[28,rate*2],[40,frames*2]]) view.setUint32(p,v,true);
    for (const [p,v] of [[20,1],[22,1],[32,2],[34,16]]) view.setUint16(p,v,true);
    for (let i=0;i<frames;i++) {
      const t = i/rate;
      view.setInt16(44+i*2,Math.sin(t*hz*Math.PI*2)*(1600+4800*Math.exp(-18*(t%0.5))),true);
    }
    return new File([bytes],"Rehearsal "+hz+".wav",{type:"audio/wav"});
  }
  let draws=0;
  const draw = MixStage.prototype.draw;
  MixStage.prototype.draw = function(...args) {
    if (this.width && this.height && args[3] > 0.001) draws++;
    return draw.apply(this,args);
  };
  const decks = [...document.querySelectorAll(".deck")];
  if (seconds===8) {
    const group = new DataTransfer();
    for (const hz of [88,220,440]) group.items.add(tone(hz));
    decks[0].dispatchEvent(new DragEvent("drop",{dataTransfer:group}));
    await until(()=>decks.every(d=>d.dataset.loaded==="true"));
    if (decks.some(d=>d.dataset.playing==="true")) throw Error("Batch autoplay");
    for (const deck of decks) deck.querySelector("[data-part=loop]").click();
  } else for (const [i,d] of decks.entries()) {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(tone([88,220,440][i]));
    d.dispatchEvent(new DragEvent("drop",{dataTransfer}));
    await until(()=>d.dataset.loaded==="true");
    d.querySelector("[data-part=loop]").click();
  }
  await until(()=>!$("#auto-dj").disabled);
  $("#play-mix").click();
  await until(()=>decks.every(d=>d.dataset.playing==="true"));
  if (seconds===-1) {
    const part = key=>decks[0].querySelector('[data-part="'+key+'"]');
    const phases=[];
    window.musicSources.onStemPhase(phase=>phases.push(phase));
    part("stemQuality").value="studio";
    part("remember").click();
    part("separate").click();
    await until(()=>phases.length>0);
    part("separate").click();
    await until(()=>part("stemStatus").textContent.includes("Cancelled"));
    phases.length=0;
    part("separate").click();
    const start=performance.now();
    while(part("stemBadge").textContent==="Preparing") {
      if (performance.now()-start>430000 || !decks.every(d=>d.dataset.playing==="true"))
        throw Error("Playback stopped or separation stalled");
      await wait(100);
    }
    if (part("stemBadge").textContent!=="Ready" || phases.length!==3) throw Error(part("stemStatus").textContent+" "+phases);
    const elapsed=(performance.now()-start)/1000;
    part("separate").click();
    part("separate").click();
    await until(()=>part("stemStatus").textContent.includes("Reused 1 of 1"));
    if (phases.length!==3) throw Error("Unexpected inference on cache hit");
    await createStemCache().clear();
    return {phases,elapsed,draws,cancelled:true,reused:true};
  }
  if (seconds === 8) $("#depth").click();
  $("#record").click();
  await until(()=>$("#record").getAttribute("aria-pressed")==="true");
  const started = performance.now();
  let samples = 0, previous = 0;
  while (performance.now() - started < seconds*1000) {
    await wait(Math.min(5000, Math.max(10,seconds*1000 - performance.now()+started)));
    if ($("#record").getAttribute("aria-pressed") !== "true" || !decks.every(d=>d.dataset.playing==="true"))
      throw Error("Transport interrupted: " + $("#status").textContent);
    if (draws===previous && performance.now()-started < (seconds-1)*1000) throw Error("Visuals stalled");
    if (seconds === 8 && !samples) $("#mark-take").click();
    previous = draws;
    if (++samples % 12 === 0) document.querySelectorAll("input[name=scene]")[samples/12%2].click();
  }
  $("#record").click();
  await until(()=>!$("#show-take").hidden);
  if (seconds===8) {
    const open = async () => {
      $("#takes-open").click();
      await until(()=>!$("#takes-editor").hidden && !$("#takes").inert);
    };
    await open();
    const targets = [...document.querySelectorAll("#takes-decks button")];
    if (!$("#takes-head").disabled || !$("#takes-tail").disabled) throw Error("Live preview guard");
    if (targets.length!==3 || targets.some(b=>!b.disabled)) throw Error("Playing deck not protected");
    $("#takes-close").click();
    $("#play-mix").click();
    await until(()=>decks.every(d=>d.dataset.playing!=="true"));
    for (const [i,button] of targets.entries()) {
      await open();
      if (i===2) {
        $("#takes-from").selectedIndex = 1;
        $("#takes-from").dispatchEvent(new Event("change"));
      }
      if (i===0) {
        await until(()=>$("#takes-wave").dataset.ready==="true");
        $("#takes-tail").click();
        await until(()=>$("#takes-tail").textContent.includes("Stop"));
        $("#takes-tail").click();
      }
      button.click();
      await until(()=>!$("#takes").open);
      if (decks[i].dataset.playing==="true" || !decks[i].querySelector("[data-part=title]").textContent.includes("Mix") ||
          !decks[i].querySelector("[data-part=hotCues] [data-set=true]")) throw Error("Failed to reload take");
    }
    await open();
    $("#takes-clips").click();
    await until(()=>!$("#takes").inert);
    if ($("#takes-editor").hidden || $("#takes-list").options.length!==1) throw Error("No saved clip");
    $("#takes-name").value = "Soundcheck";
    $("#takes-rename").click();
    await until(()=>!$("#takes").inert);
    $("#takes-close").click();
    await open();
    $("#takes-clips").click();
    await until(()=>!$("#takes").inert);
    if ($("#takes-name").value!=="Soundcheck") throw Error("Name not retained");
    $("#takes-assign").click();
    await until(()=>!$("#takes").open);
    const pad = $("#sample-pads button");
    if (pad.disabled || !pad.title.includes("Soundcheck")) throw Error("Sampler assignment");
    $("#play-mix").click();
    await until(()=>decks.every(d=>d.dataset.playing==="true"));
    const bpm = decks[1].querySelector("[data-part=bpm]");
    bpm.value = "120";
    bpm.dispatchEvent(new Event("change"));
    $("#sample-clock").value = "B";
    $("#sample-grid").value = "beat";
    $("#sample-hits").value = "4";
    await until(()=>$("#sample-tempo").textContent.includes("Deck B"));
    pad.click();
    await until(()=>pad.dataset.live==="true");
    if (pad.dataset.clock!=="B") throw Error("Wrong sampler clock");
    await until(()=>pad.textContent.includes("2/4"));
    $("#sample-stop").click();
    $("#seq-open").click();
    const cells = [...$("#seq-steps").querySelectorAll("button")];
    for (const n of [0,3,6,10,15]) cells[n].click();
    $("#seq-swing").value = "65";
    $("#seq-swing").dispatchEvent(new Event("change"));
    cells[3].dispatchEvent(new MouseEvent("click",{shiftKey:true}));
    if (!cells[3].hasAttribute("data-accent") || $("#seq-amount").textContent!=="65%") throw Error("Groove controls");
    $("#seq-clock").value = "B";
    $("#seq-grid").value = "beat";
    $("#seq-add button").click();
    $("#seq-add button").click();
    $("#seq-chain-play").click();
    await until(()=>$("#seq-position").textContent.includes("Bar 1"));
    if (pad.dataset.clock!=="B" || !$("#seq-steps [data-current]")) throw Error("Pattern failed");
    $("#seq-close").click();
        if (!decks.every(d=>d.dataset.playing==="true")) throw Error("Sampler interrupted decks");
    $("#play-mix").click();
    await until(()=>pad.dataset.live==="false" && decks.every(d=>d.dataset.playing!=="true"));
    await open();
    $("#takes-clips").click();
    await until(()=>!$("#takes").inert);
    targets[0].click();
    await until(()=>!$("#takes").open);
    if (decks[0].querySelector("[data-part=title]").textContent!=="Soundcheck" ||
        !decks[0].querySelector("[data-part=hotCues] [data-set=true]")) throw Error("Clip cues lost");
  }
  return {file:$("#show-take").title, draws, samples};
}

async function run(win, seconds, folder) {
  const report = path.join(folder,"report.json");
  win.webContents.setAudioMuted(true);
  win.webContents.setFrameRate(24);
  const progress = async info => fs.writeFile(report,JSON.stringify(info));
  try {
    await progress({state:"running",seconds,started:new Date()});
    await win.loadFile(path.join(__dirname,"index.html"));
    const result = await win.webContents.executeJavaScript("("+exercise.toString()+")("+seconds+")",true);
    if (seconds===-1) {
      await progress({state:"passed",...result});
      console.log(result);
      return 0;
    }
    const f = await fs.open(result.file);
    const size = (await f.stat()).size;
    const buf = Buffer.alloc(4096);
    await f.read(buf,0,44,0);
    const rate = buf.readUInt32LE(28);
    assert.equal(buf.readUInt32LE(40),size-44);
    const duration = (size-44)/rate;
    assert.equal(buf.readUInt16LE(34),seconds === 8 ? 24 : 16);
    if (seconds === 8) {
      const label = result.file.slice(0,-4)+".txt";
      const mark = parseFloat(await fs.readFile(label,"utf8"));
      assert.ok(mark > 0 && mark < duration);
      if (path.dirname(label) === path.join(folder,"DJ System")) await fs.unlink(label);
    }
    for (let second=1;second<duration-1;second+=10) {
      await f.read(buf,0,4096,44+second*rate);
      assert.ok(buf.some(b=>b!==0),"Silent block at "+second);
    }
    await f.close();
    assert.ok(Math.abs(seconds-duration)<Math.max(2,seconds*0.002),"Duration "+duration);
    assert.ok(result.draws>0);
    await progress({state:"passed",duration,draws:result.draws,samples:result.samples,size});
    if (path.dirname(result.file) === path.join(folder,"DJ System")) await fs.unlink(result.file);
    console.log("Rehearsal passed",duration,result.draws);
    return 0;
  } catch (err) {
    await progress({state:"failed",error:String(err)});
    console.error(err);
    return 1;
  }
}
module.exports = {run};
