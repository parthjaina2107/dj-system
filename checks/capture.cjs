"use strict";
const {app, BrowserWindow} = require("electron");
const fs = require("node:fs/promises");
const path = require("node:path");
const assert = require("node:assert/strict");
const { connectRecorder, exportMp3 } = require("../recording.cjs");
app.whenReady().then(async () => {
  const dir = await fs.mkdtemp(path.join(app.getPath("temp"),"capture-"));
  app.setPath("music",dir);
  const win = new BrowserWindow({show:false, webPreferences:{partition:"capture",preload:path.resolve("preload.cjs"),backgroundThrottling:false,autoplayPolicy:"no-user-gesture-required"}});
  win.webContents.setAudioMuted(true);
  const isMixer = e=>e.sender===win.webContents;
  const store = require("../sets.cjs").connectSets(win,isMixer);
  connectRecorder(win,isMixer,store);
  await win.loadFile(path.resolve("index.html"));
  const file = await win.webContents.executeJavaScript(`(async () => {
    const previews = [];
    window.AudioContext = class extends AudioContext {
      createBufferSource() {
        const node = super.createBufferSource();
        const start = node.start.bind(node);
        node.start = (...args) => {
          previews.push(node.buffer.duration);
          return start(...args);
        };
        return node;
      }
      createGain() {
        const node = super.createGain();
        if (!this.tone) {
          this.tone = this.createOscillator();
          this.tone.connect(node);
          this.tone.start();
        }
        return node;
      }
    };
    const rec = document.querySelector("#record");
    const wait = async test => {
      for (let i=0;i<150;i++) {
        if(test()) return;
        await new Promise(resolve=>setTimeout(resolve,50));
      }
      throw Error(document.querySelector("#status").textContent);
    };
    document.querySelector("#depth").click();
    rec.click();
    await wait(()=>rec.textContent.startsWith("■ 0:01"));
    const $ = id=>document.getElementById("takes-"+id);
    const pause = document.querySelector("#pause-take");
    const mark = document.querySelector("#mark-take");
    mark.click();
    await wait(()=>mark.textContent.endsWith("1"));
    pause.click();
    if (!mark.disabled || pause.textContent !== "Resume") throw Error("Pause controls");
    await new Promise(resolve=>setTimeout(resolve,1100));
    pause.click();
    await new Promise(resolve=>setTimeout(resolve,350));
    mark.click();
    await wait(()=>mark.textContent.endsWith("2"));
    rec.click();
    const wav = document.querySelector("#show-take");
    await wait(()=>!wav.hidden);
    for (let i=0;i<3;i++) {
      $("open").click();
      await wait(()=>!$("editor").hidden && !document.getElementById("takes").inert);
      if ($("list").value === "" || $("list").selectedOptions[0].text.includes("Invalid")) throw Error("Take date");
      await wait(()=>$("wave").dataset.ready==="true");
      if (i===0) {
        const wave = $("wave");
        const rect = wave.getBoundingClientRect();
        const pointer = (type,x)=>wave.dispatchEvent(new PointerEvent(type,{
          isPrimary:true, pointerId:42, clientX:rect.left+rect.width*x, bubbles:true
        }));
        wave.setPointerCapture = () => {};
        pointer("pointerdown",0.8);
        pointer("pointermove",0.2);
        pointer("pointerup",0.2);
        const length = $("end").valueAsNumber-$("start").valueAsNumber;
        if (Math.abs(length/Number($("end").max)-0.6)>0.01) throw Error("Reverse trim");
        $("zoom").click();
        document.getElementById("takes").dispatchEvent(new Event("close"));
        await wait(()=>$("wave").dataset.ready==="true" && !$("full").disabled);
        $("head").click();
        await wait(()=>$("head").textContent.includes("Stop"));
        if (Math.abs(previews.at(-1)-length)>0.001) throw Error("Preview range");
        $("head").click();
        $("tail").click();
        $("reset").click();
        await wait(()=>$("wave").dataset.ready==="true");
        if (!$("full").disabled || $("tail").textContent.includes("Stop")) throw Error("Preview reset");
      }
      if (i===2) {
        $("from").selectedIndex=1;
        $("from").dispatchEvent(new Event("change"));
        $("to").selectedIndex=2;
        $("to").dispatchEvent(new Event("change"));
        $("tail").click();
        await wait(()=>$("tail").textContent.includes("Stop"));
        await wait(()=>!$("tail").textContent.includes("Stop"));
      }
      $("decks").children[i+1].click();
      await wait(()=>!document.getElementById("takes").open);
      const deck = document.querySelectorAll(".deck")[i];
      if (deck.dataset.playing==="true" || !deck.querySelector('[data-part="title"]').textContent.includes("Mix") ||
          deck.querySelectorAll('[data-part="hotCues"] [data-set="true"]').length!==(i===2?1:2))
        throw Error("Take, pads or paused state on deck " + i);
    }
    const idle = ()=>!document.getElementById("takes").inert;
    const clips = async () => {
      $("open").click();
      await wait(idle);
      $("clips").click();
      await wait(idle);
      if ($("editor").hidden || $("list").options.length!==1) throw Error("Saved clip missing");
    };
    await clips();
    $("name").value = "Night / Drop";
    $("rename").click();
    await wait(idle);
    $("star").click();
    await wait(idle);
    $("close").click();
    await clips();
    $("stars").click();
    if ($("editor").hidden || $("name").value!=="Night / Drop" || $("star").getAttribute("aria-pressed")!=="true")
      throw Error("Clip details lost");
    for (const query of ["absent","DROP"]) {
      $("search").value = query;
      $("search").dispatchEvent(new Event("input"));
      if ($("editor").hidden!==(query==="absent")) throw Error("Clip search");
    }
    await wait(()=>$("wave").dataset.ready==="true");
    $("head").click();
    await wait(()=>$("head").textContent.includes("Stop"));
    $("decks").children[1].click();
    await wait(()=>!document.getElementById("takes").open);
    const target = document.querySelector(".deck");
    if (target.querySelector('[data-part="title"]').textContent!=="Night / Drop" ||
        !target.querySelector('[data-part="hotCues"] [data-set="true"]') ||
        target.dataset.playing==="true") throw Error("Clip load");
    const first = wav.title;
    rec.click();
    await wait(()=>rec.getAttribute("aria-pressed")==="true");
    $("open").click();
    await wait(()=>!$("editor").hidden && !document.getElementById("takes").inert);
    if (!$("head").disabled || !$("tail").disabled || $("list").options.length!==1)
      throw Error("Recording preview guard");
    $("close").click();
    rec.click();
    await wait(()=>!wav.hidden && wav.title!==first);
    return first;
  })()`,true);
  await win.webContents.executeJavaScript(`(async()=>{
    const $ = id=>document.getElementById(id);
    const wait = async f=>{
      for(let i=0;i<500;i++){
        if(f()) return;
        await new Promise(resolve=>setTimeout(resolve,10));
      }
      throw Error($("takes-note").textContent);
    };
    $("takes-open").click();
    await wait(()=>!$("takes").inert);
    $("takes-clips").click();
    await wait(()=>!$("takes").inert);
    $("takes-pad").selectedIndex=2;
    $("takes-assign").click();
    await wait(()=>!$("takes").open);
    if(!$("sampler").open || !document.querySelector("#sample-pads").textContent.includes("Night / Drop"))
      throw Error("Assign failed");
    const pad = $("sample-pads").children[2].firstElementChild;
    const change = (el,value)=>{el.value=value;el.dispatchEvent(new Event("change"));};
    change($("sample-grid"),"bar");
    change($("sample-hits"),"8");
    pad.click();
    await wait(()=>$("sample-info").textContent.includes("BPM"));
    if(pad.dataset.queued==="true" || pad.dataset.live==="true") throw Error("Started without clock");
    const decks = [...document.querySelectorAll(".deck")];
    decks.forEach((deck,i)=>{
      change(deck.querySelector("[data-part=bpm]"),String(110+10*i));
      deck.querySelector("[data-part=loop]").click();
    });
    $("play-mix").click();
    await wait(()=>decks.every(d=>d.dataset.playing==="true"));
    for (const letter of ["A","B","C"]) {
      change($("sample-clock"),letter);
      await wait(()=>$("sample-tempo").textContent.includes("Deck "+letter));
      pad.click();
      await wait(()=>pad.dataset.queued==="true");
      if (pad.dataset.clock!==letter) throw Error("Wrong clock");
      pad.click();
      if (pad.dataset.queued==="true" || pad.dataset.live==="true") throw Error("Cancel queued pad");
    }
    change($("sample-grid"),"beat");
    pad.click();
    await wait(()=>pad.dataset.live==="true");
    const seen = new Set();
    try { await wait(()=>{ seen.add(pad.textContent); return pad.textContent.includes("2/8"); }); }
    catch { throw Error("Roll states "+[...seen]+" "+$("sample-tempo").textContent+" "+decks[2].dataset.playing); }
    decks[2].querySelector("[data-part=play]").click();
    await wait(()=>pad.dataset.live==="false");
    if(decks[0].dataset.playing!=="true" || decks[1].dataset.playing!=="true") throw Error("Other decks stopped");
    $("seq-open").click();
    const cells = [...$("seq-steps").querySelectorAll("button")];
    if(cells.length!==64) throw Error("Sequencer grid");
    cells[0].click();
    $("seq-play").click();
    if(!$("seq-note").textContent.includes("pad 1")) throw Error("Missing pad guard");
    $("seq-clear").click();
    cells[32].click();
    $("seq-accent").click();
    cells[39].click();
    $("seq-accent").click();
    cells[32].dispatchEvent(new MouseEvent("click",{shiftKey:true}));
    if(!cells[32].hasAttribute("data-accent") || !cells[39].hasAttribute("data-accent")) throw Error("Accent edit");
    cells[32].dispatchEvent(new MouseEvent("click",{shiftKey:true}));
    change($("seq-swing"),"70");
    $("seq-straight").click();
    if($("seq-swing").value!=="50") throw Error("Straight reset");
    change($("seq-swing"),"65");
    $("seq-clear").click();
    $("seq-undo").click();
    change($("seq-grid"),"beat");
    change($("seq-clock"),"A");
    change($("seq-bars"),"2");
    const legacy = Array.from({length:4},()=>Array(16).fill(false));
    legacy[1][1]=true;
    localStorage.setItem("dj.sequence.v1.B",JSON.stringify({rows:legacy,bars:"4",clock:"C",grid:"bar"}));
    change($("seq-slot"),"B");
    if(cells[17].getAttribute("aria-pressed")!=="true" || $("seq-swing").value!=="50" ||
       $("seq-steps").querySelector("[data-accent]")) throw Error("Legacy pattern");
    if(cells[32].getAttribute("aria-pressed")!=="false") throw Error("Pattern slot leak");
    change($("seq-slot"),"A");
    if(!cells[39].hasAttribute("data-accent") || cells[32].hasAttribute("data-accent") ||
        $("seq-amount").textContent!=="65%") throw Error("Accent undo or swing recall");
    $("seq-play").click();
    await wait(()=>$("seq-position").textContent.includes("Bar 1"));
    if(!cells[32].disabled || !$("seq-swing").disabled || !$("seq-accent").disabled || pad.dataset.clock!=="A") throw Error("Sequencer clock or lock");
    $("seq-close").click();
    $("seq-quick").click();
    if(pad.dataset.live==="true" || $("seq-quick").hasAttribute("data-running")) throw Error("Stop pattern");
    $("seq-open").click();
    const add = $("seq-add").children;
    add[0].click();
    add[2].click();
    $("seq-chain-play").click();
    if(!$("seq-note").textContent.includes("pattern C") || pad.dataset.live==="true") throw Error("Empty chain guard");
    change($("seq-slot"),"C");
    cells[35].click();
    cells[47].click();
    change($("seq-slot"),"A");
    add[3].click();
    $("seq-order").children[2].click();
    add[0].click();
    $("seq-chain-play").click();
    await wait(()=>$("seq-position").textContent.includes("C · Bar 2"));
    if($("seq-slot").value!=="C" || $("seq-swing").value!=="50" || $("seq-order").querySelector("[data-bar]")?.textContent!=="C" || !add[0].disabled ||
        cells[35].getAttribute("aria-pressed")!=="true" || $("seq-amount").textContent!=="50%") throw Error("Chain display");
    $("seq-play").click();
    if($("seq-slot").value!=="A" || $("seq-bars").value!=="2" || $("seq-amount").textContent!=="65%" || !cells[39].hasAttribute("data-accent") ||
       pad.dataset.live==="true") throw Error("Chain stop or restore");
    $("seq-close").click();
    for(const deck of decks.slice(0,2)) deck.querySelector("[data-part=play]").click();
  })()`,true);
  // A fresh page has no injected oscillator or decks. Only the sampler can reach the WAV.
  await win.loadFile(path.resolve("index.html"));
  const sampleFile = await win.webContents.executeJavaScript(`(async()=>{
    const $ = id=>document.getElementById(id);
    const wait = async f=>{
      for(let i=0;i<500;i++){
        if(f()) return;
        await new Promise(resolve=>setTimeout(resolve,10));
      }
      throw Error(f.toString());
    };
    if ($("seq-order").textContent!=="ACA" || $("seq-chain-play").disabled) throw Error("Chain recall");
    const restored = $("seq-steps").querySelectorAll('[aria-pressed="true"]');
    if(restored.length!==2 || !restored[1].hasAttribute("data-accent") || $("seq-swing").value!=="65" || $("seq-clock").value!=="A" || $("seq-bars").value!=="2" ||
       $("seq-play").hasAttribute("data-running")) throw Error("Pattern recall");
    const row = $("sample-pads").children[2];
    const pad = row.firstElementChild;
    $("sampler").open=true;
    await wait(()=>!pad.disabled);
    if(pad.dataset.live!=="false" || !pad.title.includes("Night / Drop")) throw Error("Unexpected autoplay or missing assignment");
    $("record").click();
    await wait(()=>$("record").getAttribute("aria-pressed")==="true");
    document.body.dispatchEvent(new KeyboardEvent("keydown",{code:"Digit3",shiftKey:true,bubbles:true}));
    await wait(()=>pad.dataset.live==="true");
    await wait(()=>pad.dataset.live==="false");
    $("record").click();
    await wait(()=>!$("show-take").hidden);
    pad.click();
    $("sample-stop").click();
    if(pad.dataset.live==="true") throw Error("Sample stop");
    row.lastElementChild.click();
    if(!pad.disabled || localStorage.getItem("dj.sample.2")) throw Error("Clear pad");
    return $("show-take").title;
  })()`,true);
  const capture = await fs.readFile(sampleFile);
  assert.ok(capture.subarray(44).some(v=>v),"Silent sampler recording");
  const wav = await fs.readFile(file);
  const labels = await fs.readFile(file.slice(0,-4)+".txt","utf8");
  const times = labels.trim().split("\n").map(line=>Number(line.split("\t")[0]));
  assert.equal(times.length,2);
  assert.ok(times[0]>=1 && times[1]-times[0]>0.2 && times[1]-times[0]<1,labels);
  assert.equal(wav.readUInt16LE(34),24);
  assert.equal(wav.readUInt16LE(32),6);
  assert.ok(wav.subarray(44).some((x,i)=>i%3===0 && x));
  const flac = await require("../recording.cjs").exportTake(file,"flac");
  const decoded = require("node:child_process").execFileSync("ffmpeg.exe",
    ["-v","error","-i",flac,"-f","s24le","pipe:1"],{windowsHide:true,maxBuffer:8000000});
  assert.ok(decoded.equals(wav.subarray(44)));
  assert.equal(wav.readUInt32LE(40),wav.length-44);
  assert.ok(wav.subarray(44).some(x=>x));
  const clips = path.join(path.dirname(file),"Clips");
  const [clip] = (await fs.readdir(clips)).filter(n=>n.endsWith(".wav"));
  const rate = wav.readUInt32LE(24);
  const [a,b] = times.map(s=>44+Math.round(s*rate)*6);
  assert.ok((await fs.readFile(path.join(clips,clip))).subarray(44).equals(wav.subarray(a,b)));
  const mp3 = await exportMp3(file);
  assert.ok((await fs.stat(mp3)).size>10000);
  await fs.rm(dir,{recursive:true});
  console.log("Pattern chaining and recall, three sampler clocks, roll, cancel, waveform trim, zoom, previews, deck loads, 24-bit capture, bit-exact FLAC and MP3 passed");
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
