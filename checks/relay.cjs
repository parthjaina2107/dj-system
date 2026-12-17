"use strict";

// Render the actual transport and gain automation with known, isolated stems.
const { app, BrowserWindow } = require("electron");
const path = require("node:path");
const assert = require("node:assert/strict");

async function render(stopAt) {
  const rate = 24000;
  const decks = [...document.querySelectorAll(".deck")];
  const custom = stopAt === 5;
  const active = stopAt ? decks : decks.slice(1);
  const button = document.querySelector("#auto-dj");
  let context, separated = 0, sources = 0;
  const waitFor = async predicate => {
    for (let i = 0; i < 500; i++) {
      if (predicate()) return;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw new Error(document.querySelector("#status").textContent);
  };
  window.AudioContext = class extends OfflineAudioContext {
    constructor() {
      super(1, rate * 49, rate);
      context = this;
    }
    async resume() {}
    createBufferSource() {
      sources++;
      return super.createBufferSource();
    }
    async decodeAudioData() {
      const buffer = this.createBuffer(1, rate * 8, rate);
      buffer.getChannelData(0).fill(0.2);
      return buffer;
    }
    createDynamicsCompressor() {
      return Object.assign(this.createGain(), { threshold: {}, ratio: {} });
    }
  };
  window.musicSources = {
    async separate([samples], sampleRate, quality) {
      if (quality !== (custom ? ["studio",true,false][separated] : false)) throw Error("Wrong model");
      separated++;
      const part = owner => [new Float32Array(samples.length).fill(custom && separated !== owner ? 0 : 0.05)];
      return { vocals: part(1), bass: part(3), drums: part(2) };
    }
  };
  const mode = document.querySelector("#set-length");
  mode.value = custom ? "remix" : "relay";
  mode.dispatchEvent(new Event("change"));
  for (const deck of active) {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(["fixture"], "fixture.wav", { type: "audio/wav" }));
    deck.dispatchEvent(new DragEvent("drop", { dataTransfer }));
    await waitFor(() => deck.dataset.loaded === "true");
    if (custom) deck.querySelector('[data-part="stemQuality"]').value=["studio","detail","fast"][active.indexOf(deck)];
    const bpm = deck.querySelector('[data-part="bpm"]');
    bpm.value = 120;
    bpm.dispatchEvent(new Event("change"));
  }
  await waitFor(() => !button.disabled);
  if (sources || separated) throw new Error("Started without a click");
  button.click();
  await waitFor(() => button.getAttribute("aria-pressed") === "true");
  const switchPause = custom && context.suspend(1);
  const restore = custom && context.suspend(3);
  const pause = stopAt && context.suspend(stopAt);
  const output = context.startRendering();
  let cut;
  if (custom) {
    await switchPause;
    for (const select of document.querySelectorAll("#remix select")) {
      select.value = "1";
      select.dispatchEvent(new Event("change", { bubbles: true }));
      select.value = "-1";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
    await OfflineAudioContext.prototype.resume.call(context);
    await restore;
    const vocals = document.querySelector('[data-route="vocals"]');
    vocals.value = "0";
    vocals.dispatchEvent(new Event("change", { bubbles: true }));
    await OfflineAudioContext.prototype.resume.call(context);
  }
  if (pause) {
    await pause;
    cut = Math.round(context.currentTime * rate);
    button.click();
    await OfflineAudioContext.prototype.resume.call(context);
  }
  const pcm = (await output).getChannelData(0);
  await waitFor(() => !mode.disabled);
  const peak = (start, end) => pcm.subarray(start, end).reduce((max, value) => Math.max(max, Math.abs(value)), 0);
  return {
    restored: peak(4.25 * rate, 4.9 * rate), before: peak(1.9 * rate, 2 * rate), after: peak(2.25 * rate, 2.9 * rate),
    separated, sources, playing: peak(rate, 2 * rate),
    spike: cut && peak(cut, cut + 480) / peak(cut - 480, cut),
    tail: peak((cut || 48 * rate) + rate / 10),
    status: document.querySelector("#status").textContent
  };
}

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
  for (const stopAt of [5, 2.5, 15.4, 0]) {
    await win.loadFile(path.join(__dirname, "..", "index.html"));
    const result = await win.webContents.executeJavaScript("(" + render.toString() + ")(" + stopAt + ")");
    console.log(result);
    assert.equal(result.separated, stopAt ? 3 : 2);
    assert.equal(result.sources, result.separated * 4);
    assert.ok(result.playing > 0.01);
    assert.equal(result.tail, 0);
    if (stopAt === 5) {
      // Deck trims default to 90, 82 and 65 percent.
      assert.ok(Math.abs(result.restored - result.before * 90 / 237) < 0.0001);
      assert.ok(result.before > 0.01);
      assert.ok(result.after < 0.00001);
    }
    if (stopAt) assert.ok(result.spike <= 1.01, "Output rose when stopping");
    assert.match(result.status, stopAt ? /stopped/ : /finished/);
  }
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
