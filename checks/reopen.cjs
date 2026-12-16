"use strict";
const { app, BrowserWindow } = require("electron");
const { setStore, connectSets } = require("../sets.cjs");
const { createWriter } = require("../recording.cjs");
const path = require("node:path");
const fs = require("node:fs");
const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "reopen-"));
app.setPath("userData", dir);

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
  connectSets(win, e => e.sender === win.webContents);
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
  fs.unlinkSync(writer.filename);
  console.log("Cold session opened paused with real audio through the sandboxed preload");
  app.exit(0);
}).catch(e=>{ console.error(e); app.exit(1); });
