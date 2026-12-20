"use strict";
const {app,BrowserWindow}=require("electron");
const path=require("node:path");
const fs=require("node:fs");
const assert=require("node:assert/strict");
app.setPath("userData",fs.mkdtempSync(path.join(require("node:os").tmpdir(),"dj-album-check-")));
const files=(process.env.DJ_ALBUM||"").split(";").filter(Boolean);
app.whenReady().then(async()=>{
  assert.ok(files.length===3 && files.every(f=>path.isAbsolute(f)&&fs.statSync(f).isFile()),
    "Set DJ_ALBUM to three absolute audio paths separated by semicolons");
  const win=new BrowserWindow({show:false,webPreferences:{partition:"album-test",backgroundThrottling:false,
    autoplayPolicy:"no-user-gesture-required",preload:path.resolve("preload.cjs")}});
  const web=win.webContents;
  web.setAudioMuted(true);
  require("../sets.cjs").connectSets(win,e=>e.sender===web);
  await win.loadFile(path.resolve("index.html"));
  const js=code=>web.executeJavaScript(code,true);
  const wait=async (condition,ms=60000)=>{
    const end=Date.now()+ms;
    while(Date.now()<end){
      if(await js(condition))return;
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    throw Error(condition+" "+await js("$('#status').textContent+' '+$('#picker-status').textContent"));
  };
  await js(`window.$=s=>document.querySelector(s);
    window.choose=(s,value)=>{ $(s).value=value; $(s).dispatchEvent(new Event("change")); };
    choose("#set-length","timed");
    $("#deck-seconds").value=10;
    $("#deck-seconds").dispatchEvent(new Event("input"));
    choose("#blend-beats","4");`);
  web.debugger.attach("1.3");
  const cmd=(name,params)=>web.debugger.sendCommand("DOM."+name,params);
  const {root}=await cmd("getDocument");
  const {nodeId}=await cmd("querySelector",{nodeId:root.nodeId,selector:"#audio-file"});
  if (process.env.DJ_BATCH==="1") {
    await js(`$("#add-music").click();choose("#target-deck","A")`);
    await cmd("setFileInputFiles",{nodeId,files});
    await wait("!$('#music-picker').open");
    const titles=await js("Array.from(document.querySelectorAll('.deck [data-part=title]'),n=>n.textContent)");
    assert.deepEqual(titles,files.map(f=>path.parse(f).name));
    console.log("Batch loaded",titles);
  } else for (const [i,file] of files.entries()){
    await js(`$("#add-music").click();choose("#target-deck","${"ABC"[i]}")`);
    await cmd("setFileInputFiles",{nodeId,files:[file]});
    await js("$('#music-picker').dispatchEvent(new Event('close'))");
    await wait("!$('#music-picker').open");
    console.log("Loaded deck "+"ABC"[i]);
  }
  await wait("!$('#auto-dj').disabled");
  const queue=process.env.DJ_QUEUE==="1";
  if (queue) {
    await js("$('#assistant').click()");
    await wait("$('#planner').open");
    const input=await cmd("querySelector",{nodeId:root.nodeId,selector:"#queue-files"});
    await cmd("setFileInputFiles",{nodeId:input.nodeId,files:[files[0]]});
    await wait("document.querySelectorAll('#plan-inputs > div').length===4");
    await js("choose('#queue-length','10');$('#queue-preview').click()");
    assert.equal(await js("document.querySelectorAll('#plan-output > div').length"),4);
    console.log(await js("$('#plan-note').textContent"));
    await js("$('#suggest-order').click();$('#plan-output .listen').click()");
    await wait("!$('#listening').hidden && !$('#stop-listening').disabled");
    await wait("$('#listening').hidden && !$('#run-plan').disabled");
    console.log("Transition audition completed");
    const labels="Array.from(document.querySelectorAll('#plan-output span'),el=>el.textContent)";
    const original=await js(labels);
    await js("$('#save-queue').click()");
    await wait("!$('#planner-body').inert");
    assert.match(await js("$('#queue-message').textContent"),/Saved 4/);
    const repair=process.env.DJ_REPAIR==="1";
    if (repair) {
      // Simulate stale locations in the temporary test profile only.
      const slot=path.join(app.getPath("userData"),"sets","queue-1.json");
      const state=JSON.parse(fs.readFileSync(slot,"utf8"));
      for (const [id,source] of state.sources) source.filename=path.join(app.getPath("userData"),id+".mp3");
      fs.writeFileSync(slot,JSON.stringify(state));
    }
    await win.loadFile(path.resolve("index.html"));
    await js("window.$=s=>document.querySelector(s);$('#assistant').click();$('#open-queue').click()");
    await wait("!$('#planner-body').inert");
    if (repair) {
      const doc=await cmd("getDocument");
      const input=await cmd("querySelector",{nodeId:doc.root.nodeId,selector:"#match-files"});
      await cmd("setFileInputFiles",{nodeId:input.nodeId,files:[...files].reverse()});
      await wait("!$('#apply-repair').disabled && !$('#planner-body').inert");
      assert.equal(await js("document.querySelectorAll('#repair-list .matched').length"),3);
      await js("$('#apply-repair').click()");
      await wait("!$('#planner-body').inert");
      console.log("Batch matched three files in reverse order");
    }
    assert.match(await js("$('#queue-message').textContent"),/Opened slot/);
    assert.deepEqual(await js(labels),original);
    console.log("Four MP3 queue entries restored with matching transitions");
  }
  web.debugger.detach();
  console.log(await js("$('#blend-plan').textContent"));
  await js(`window.live=new Set();window.peaks=0;
    window.watch=setInterval(()=>{
      document.querySelectorAll(".deck").forEach((d,i)=>{if(d.dataset.playing==="true")live.add(i)});
      if(/\\d/.test($("#meter-value").textContent))peaks++;
    },100);
    $("${queue ? "#run-plan" : "#auto-dj"}").click()`);
  await wait("$('#auto-dj').getAttribute('aria-pressed')==='true'");
  if (queue) await wait("$('#plan-clock').textContent.includes('4/4')",45000);
  await wait("$('#status').textContent.includes('finished')",40000);
  const stats=await js("clearInterval(watch);({decks:live.size,peaks,paused:![...document.querySelectorAll('.deck')].some(d=>d.dataset.playing==='true')})");
  console.log(stats);
  assert.ok(stats.decks===3 && stats.peaks>10 && stats.paused);
  app.exit(0);
}).catch(err=>{console.error(err);app.exit(1);});
