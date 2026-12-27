"use strict";
const { app, BrowserWindow } = require("electron");
const { setStore, connectSets } = require("../sets.cjs");
const { createWriter } = require("../recording.cjs");
const path = require("node:path");
const fs = require("node:fs");
const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "reopen-"));
app.setPath("userData", dir);
app.setPath("music",dir);

app.whenReady().then(async () => {
  const writer = await createWriter(dir, 44100);
  for (let i = 0; i < 10; i++) await writer.append(new Int16Array(44100).fill(1600));
  const store = setStore(path.join(dir,"sets"));
  const ref = store.register({kind:"file", filename:await writer.finish()});
  const item = {ref, title:"Cold start", subtitle:"Fixture", credits:"Test", cue:1, position:2, hasCue:true,
    loop:true, controls:["72","-6","0","1","5","2","124","fast"]};
  await store.save(2, { decks:[null,item,null], favorites:[item], playlist:[{id:"test",kind:"file",ref,
    title:item.title,artist:"DJ",collection:"Test"}], controls:["60","45","remix","party","0","1","2","-1"] });
  const win = new BrowserWindow({show:false,webPreferences:{preload:path.resolve("preload.cjs"),backgroundThrottling:false}});
  const liveStore=connectSets(win, e => e.sender === win.webContents);
  require("../recording.cjs").connectRecorder(win,e=>e.sender===win.webContents,liveStore);
  await win.loadFile(path.resolve("index.html"));
  await win.webContents.executeJavaScript(`(async () => {
    const $ = s => document.querySelector(s);
    $("#sets-button").click();
    $("#sets-slot").value = "2";
    $("#sets-open").click();
    for (let i=0;i<250;i++) {
      if ($("#sets-note").textContent.includes("Opened paused")) break;
      await new Promise(r=>setTimeout(r,20));
    }
    const deck = $('.deck[data-deck=B]');
    const part = k => deck.querySelector('[data-part='+k+']');
    if (part("title").textContent !== "Cold start" || part("seek").value !== "2" ||
      part("bpm").value !== "124" || part("level").value !== "72" || part("credits").hidden ||
      $("#master-volume").value !== "60" || $("#set-length").value !== "remix" ||
      !$("#playlist-results").textContent.includes("Cold start") || part("playLabel").textContent !== "Play")
        throw Error($("#sets-note").textContent + " " + $("#status").textContent);
  })()`,true);
  const web=win.webContents;
  web.setAudioMuted(true);
  const js=code=>web.executeJavaScript(code,true);
  const init=()=>js(`window.$=s=>document.querySelector(s);
    window.wait=async check=>{
      for(let i=0;i<400;i++) {
        if(check()) return;
        await new Promise(r=>setTimeout(r,25));
      }
      throw Error($("#queue-message").textContent+" "+$("#plan-note").textContent+" "+$("#status").textContent);
    };void 0`);
  await init();
  await js(`$("#sets-close").click();wait(()=>{ $("#assistant").click();return $("#planner").open; })`);
  web.debugger.attach("1.3");
  const cmd=(name,params)=>web.debugger.sendCommand("DOM."+name,params);
  const {root}=await cmd("getDocument");
  const {nodeId}=await cmd("querySelector",{nodeId:root.nodeId,selector:"#queue-files"});
  await cmd("setFileInputFiles",{nodeId,files:[writer.filename]});
  web.debugger.detach();
  await js(`(async()=>{
    await wait(()=>document.querySelectorAll("#plan-inputs > div").length===2);
    $("#queue-length").value="20";
    $("#queue-blend").value="8";
    $("#queue-preview").click();
    $("#plan-output button").click();
    $("#plan-output .timing").click();
    $("#timing-cue").value="0.5";
    $("#timing-length").value="0.25";
    $("#timing-apply").click();
    if(!$("#track-timing").open || !$("#timing-error").textContent) throw Error("Invalid length accepted");
    $("#timing-end").value="3";
    $("#timing-end").dispatchEvent(new Event("input",{bubbles:true}));
    if ($("#timing-length").value!=="") throw Error("Conflicting timing modes");
    $("#timing-cue").value="";
    $("#timing-cue").dispatchEvent(new Event("input",{bubbles:true}));
    if ($("#timing-end").value!=="3" || !$("#timing-error").textContent) throw Error("Lost fixed end while editing");
    $("#timing-cue").value="0.5";
    $("#timing-bass").value="off";
    $("#timing-blend").value="0";
    $("#timing-curve").value="smooth";
    $("#timing-blend").dispatchEvent(new Event("input",{bubbles:true}));
    if (!$("#timing-bass").disabled || !$("#timing-result").textContent.includes("On repeat · Short fade"))
      throw Error("Wrong opener preview");
    $("#timing-apply").click();
    const checkTiming=()=>$("#plan-output span").dataset.timing==="From 0.50s · Play 2.50s";
    if(!checkTiming()) throw Error("Edit failed");
    $("#plan-output .timing").click();
    if ($("#fade-chart").dataset.shape!=="smooth") throw Error("Curve not displayed");
    $("#timing-reset").click();
    if(checkTiming()) throw Error("Reset failed");
    $("#undo-order").click();
    if(!checkTiming()) throw Error("Undo failed");
    $("#save-queue").click();
    await wait(()=>$("#queue-message").textContent.includes("Saved 2"));
  })()`);
  const saved=await setStore(path.join(dir,"sets")).openQueue(1);
  if(saved.tracks[0].queueBlend!==0 || saved.tracks[0].queueBass!==false) throw Error("Lost transition on save");
  if(saved.tracks[0].queueCue!==0.5 || saved.tracks[0].queueEnd!==3) throw Error("Missing queue timing");
  if(saved.tracks[1].title!=="Cold start" || saved.tracks[1].offset!==1 || saved.tracks[1].bpm!==124)
    throw Error("Lost deck metadata");
  await win.loadFile(path.resolve("index.html"));
  await init();
  await js(`(async()=>{
    $("#assistant").click();
    $("#open-queue").click();
    await wait(()=>$("#queue-message").textContent.includes("Opened slot"));
    if($("#queue-length").value!=="20" || $("#queue-blend").value!=="8" || $("#run-plan").disabled ||
       !$("#plan-output > div:last-child span").textContent.includes("Cold start") ||
       $(".deck[data-loaded=true]") || !$("#live-plan").hidden) throw Error("Incorrect queue restore");
    if($("#plan-output span").dataset.timing!=="From 0.50s · Play 2.50s") throw Error("Lost saved timing");
    $("#plan-output .timing").click();
    if ($("#timing-curve").value!=="smooth") throw Error("Curve not restored");
    if ($("#timing-blend").value!=="0" || $("#timing-bass").value!=="off") throw Error("Transition not restored");
    $("#timing-cancel").click();
    $("#export-wav").click();
    $("#cancel-render").click();
    await wait(()=>!$("#dismiss-render").hidden);
    if(!$("#render-status").textContent.includes("cancelled")) throw Error("Cancel failed");
    $("#dismiss-render").click();
    $("#export-bits").value="24";
    $("#export-plays").value="2";
    $("#export-plays").dispatchEvent(new Event("change"));
    if (!$("#export-size").textContent.includes("4 tracks") || document.querySelectorAll("#plan-output > div").length!==2)
      throw Error("Export plays changed the live preview");
    $("#export-wav").click();
    await wait(()=>!$("#dismiss-render").hidden);
    if($("#show-render").hidden || !$("#live-plan").hidden || $(".deck[data-playing=true]"))
      throw Error($("#render-status").textContent);
    $("#dismiss-render").click();
    $("#run-plan").click();
    await wait(()=>!$("#live-plan").hidden);
    $("#stop-plan").click();
    await wait(()=>$("#live-plan").hidden);
  })()`);
  const rendered=path.join(dir,"DJ System");
  const outputs=fs.readdirSync(rendered);
  if (outputs.length!==2) throw Error("Unexpected outputs "+outputs);
  const wav=fs.readFileSync(path.join(rendered,outputs.find(n=>n.endsWith(".wav"))));
  if(wav.readUInt16LE(34)!==24 || wav.readUInt32LE(24)!==44100 ||
      wav.length<10*44100*6 || wav.length>=13*44100*6+44 || !wav.readIntLE(44+44100*6,3))
    throw Error("Bad 24-bit export "+wav.length);
  const labels=fs.readFileSync(path.join(rendered,outputs.find(n=>n.endsWith(".txt"))),"utf8");
  if (labels.trim().split("\n").length!==3) throw Error("Missing repeat markers");
  console.log("Cancelled safely and exported a non-silent 24-bit WAV without starting playback");
  const moved=path.join(dir,"renamed.wav"), wrong=path.join(dir,"wrong.wav");
  fs.renameSync(writer.filename,moved);
  fs.writeFileSync(wrong,"wrong audio");
  await js(`(async()=>{
    $("#assistant").click();
    $("#queue-preview").click();
    $("#open-queue").click();
    await wait(()=>$("#queue-message").textContent.includes("missing files"));
    $("#planner").dispatchEvent(new Event("close"));
    if ($("#queue-repair").hidden) throw Error("Late close discarded active repair");
    if($("#run-plan").disabled || document.querySelectorAll("#plan-output > div").length!==2)
      throw Error("Missing files destroyed current queue");
  })()`);
  async function selectFiles(selector,files) {
    web.debugger.attach("1.3");
    const {root}=await cmd("getDocument");
    const {nodeId}=await cmd("querySelector",{nodeId:root.nodeId,selector});
    await cmd("setFileInputFiles",{nodeId,files});
    web.debugger.detach();
    await js('wait(()=>!$("#planner-body").inert)');
  }
  await selectFiles("#match-files",[wrong]);
  await js(`if(!$("#apply-repair").disabled || !$("#queue-message").textContent.includes("unmatched"))
    throw Error("Accepted a different recording");`);
  await selectFiles("#match-files",[wrong,moved]);
  await js(`if($("#apply-repair").disabled || !$("#repair-list").textContent.includes("Verified renamed.wav"))
    throw Error("Did not find match");
    $("#repair-list button").click();
    if(!$("#apply-repair").disabled) throw Error("Undo failed");
    $("#cancel-repair").click();
    if(!$("#queue-repair").hidden || $("#run-plan").disabled) throw Error("Cancel lost queue");
    $("#open-queue").click();wait(()=>!$("#queue-repair").hidden)`);
  await selectFiles("#match-files",[moved]);
  await js(`window.confirm=()=>true;
    $("#apply-repair").click();wait(()=>!$("#planner-body").inert)`);
  if(!(await setStore(path.join(dir,"sets")).openQueue(1)).issues.length) throw Error("Implicit overwrite");
  await js(`if(!$("#queue-repair").hidden || $("#run-plan").disabled ||
      !$("#queue-message").textContent.includes("new file locations") || !$("#live-plan").hidden)
      throw Error($("#queue-message").textContent);
    $("#save-queue").click();wait(()=>$("#queue-message").textContent.includes("Saved 2"))`);
  const fixed=await setStore(path.join(dir,"sets")).openQueue(1);
  if(fixed.tracks[0].queueCurve!=="smooth") throw Error("Repair lost curve");
  if(fixed.tracks[0].queueBlend!==0 || fixed.tracks[0].queueBass!==false) throw Error("Repair lost transition");
  if(fixed.tracks[0].queueCue!==0.5 || fixed.tracks[0].queueEnd!==3) throw Error("Repair lost timing");
  if(fixed.issues.length || fixed.tracks[1].offset!==1 || fixed.tracks[0].ref!==fixed.tracks[1].ref)
    throw Error("Repair failed to preserve duplicate cues");
  const slot=path.join(dir,"sets","queue-1.json");
  const old=JSON.parse(fs.readFileSync(slot,"utf8"));
  delete old.fingerprints;
  fs.writeFileSync(slot,JSON.stringify(old));
  fs.renameSync(moved,writer.filename);
  await js(`$("#open-queue").click();wait(()=>!!$("#repair-list input"))`);
  await selectFiles("#repair-list input",[writer.filename]);
  await js(`if(!$("#repair-list").textContent.includes("Manual")) throw Error("Legacy match missing");
    $("#apply-repair").click();wait(()=>$("#queue-message").textContent.includes("new file locations"))`);
  console.log("Verified rename, wrong file, undo, cancel, explicit save, duplicate cues and legacy repair");
  console.log("Queue saved, reopened paused, started, stopped and retained on missing file");
  console.log("Cold session opened paused with real audio through the sandboxed preload");
  app.exit(0);
}).catch(e=>{ console.error(e); app.exit(1); });
