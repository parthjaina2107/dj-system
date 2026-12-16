"use strict";
const { app, BrowserWindow } = require("electron");
const path = require("node:path");
const assert = require("node:assert/strict");

async function exercise() {
  const $ = selector => document.querySelector(selector);
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const until = async predicate => {
    for (let i = 0; i < 120; i++) {
      if (predicate()) return;
      await wait(50);
    }
    throw new Error(predicate.toString() + " " + $("#status").textContent);
  };
  let count = 0, meter;
  window.AudioContext = class extends AudioContext {
    createAnalyser() { return meter = super.createAnalyser(); }
    async decodeAudioData() {
      const rate = this.sampleRate;
      const b = this.createBuffer(1, rate * 30, rate);
      const hz = [90,440,3500][count++];
      const data = b.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = (0.05 + 0.08 * Math.exp(-20 * (i / rate % 0.5))) * Math.sin(i * hz * 2 * Math.PI / rate);
      return b;
    }
  };
  const decks = [...document.querySelectorAll(".deck")];
  for (const deck of decks) {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(["fixture"], "Fixture " + count + ".wav", {type:"audio/wav"}));
    deck.dispatchEvent(new DragEvent("drop", {dataTransfer}));
    await until(() => deck.dataset.loaded === "true");
  }
  await until(() => !$("#auto-dj").disabled);
  $("#play-mix").click();
  await until(() => $("#play-mix").dataset.playing === "true");
  await wait(400);
  const samples = new Float32Array(meter.fftSize);
  const check = () => {
    for (const el of document.querySelectorAll(".stage button,.stage select,.scene-switch,.deck .transport button")) {
      const box = el.getBoundingClientRect();
      if (!box.width || document.fullscreenElement && !el.closest(".stage")) continue;
      if (box.left < 0 || box.right > innerWidth + 1) throw Error("Clipped " + el.outerHTML.slice(0,100));
    }
    meter.getFloatTimeDomainData(samples);
    if (Math.max(...samples) < 0.001 || $("#play-mix").dataset.playing !== "true") throw Error("Mix interrupted");
  };
  check();
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
    for (const wave of document.querySelectorAll(".detail-wave")) {
      if (wave.hidden || !wave.getContext("2d").getImageData(0,0,300,36).data.some(value => value)) throw Error("No waveform");
    }
  }
  const start = meter.context.currentTime;
  $("#expand-stage").click();
  await until(() => !!document.fullscreenElement);
  await until(() => $("#stage-lineup button").dataset.live === "true");
  for (const option of $("#theme").options) {
    $("#theme").value = option.value;
    $("#theme").dispatchEvent(new Event("change"));
    $("input[value=orbit]").click();
    await wait(240);
    if (document.documentElement.dataset.theme !== option.value || document.querySelectorAll("#stage-lineup [data-live=true]").length !== 3) throw Error("Stage mismatch");
    check();
    $("input[name=scene][value=aurora]").click();
    await wait(160);
    check();
  }
  $("#expand-stage").click();
  await until(() => !document.fullscreenElement);
  await wait(250);
  check();
  return meter.context.currentTime - start;
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width:820, height:620, useContentSize:true, show:false,
    webPreferences:{partition:"visual-test", backgroundThrottling:false, autoplayPolicy:"no-user-gesture-required"} });
  win.webContents.setAudioMuted(true);
  await win.loadFile(path.join(__dirname,"..","index.html"));
  const elapsed = await win.webContents.executeJavaScript("(" + exercise.toString() + ")()", true);
  assert.ok(elapsed >= 1.5);
  console.log("Compact mixer, fullscreen, four themes and three live decks passed", elapsed);
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
