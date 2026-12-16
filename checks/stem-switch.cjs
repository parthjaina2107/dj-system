"use strict";

// Exercise the real deck graph without a sound card, a model or a music file.
const { app, BrowserWindow } = require("electron");
const path = require("node:path");
const assert = require("node:assert/strict");

async function render(tone) {
  const rate = 48000;
  let context;
  window.AudioContext = class extends OfflineAudioContext {
    constructor() {
      super(1, rate * 2, rate);
      context = this;
    }
    async resume() {} // withAudio runs before the offline render starts.
    createDynamicsCompressor() {
      // Measure the deck directly, without the master compressor's release.
      return Object.assign(this.createGain(), { threshold: {}, ratio: {} });
    }
    async decodeAudioData() {
      const buffer = this.createBuffer(1, 3 * rate, rate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = tone ? 0.1 * Math.cos(2 * Math.PI * 1000 * i / rate) : 0.1;
      return buffer;
    }
  };
  window.musicSources = {
    async separate([samples]) {
      return { vocals: [samples], drums: [new Float32Array(samples.length)], bass: [new Float32Array(samples.length)] };
    }
  };
  const deck = document.querySelector(".deck");
  const part = key => deck.querySelector('[data-part="' + key + '"]');
  const drop = new DataTransfer();
  drop.items.add(new File(["test"], "test.wav", { type: "audio/wav" }));
  deck.dispatchEvent(new DragEvent("drop", { dataTransfer: drop }));
  async function waitFor(predicate) {
    for (let i = 0; i < 500; i++) {
      if (predicate()) return;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw new Error("Deck did not reach the expected playback state");
  }
  await waitFor(() => deck.dataset.loaded === "true");
  part("play").click();
  await waitFor(() => deck.dataset.playing === "true");

  const mute = deck.querySelector('[data-stem="vocals"] button');
  const solo = deck.querySelector('[data-stem="drums"] button:last-child');
  const level = deck.querySelector('[data-stem="vocals"] input');
  const adjust = value => {
    level.value = value;
    level.dispatchEvent(new Event("input"));
  };
  const silent = deck.querySelector('[data-stem="drums"] button');
  const actions = tone ? [
    [0.2, () => part("separate").click()],
    [0.45, () => silent.click()],
    [0.55, () => silent.click()],
    [0.56, () => silent.click()],
    [0.8, () => part("resetStems").click()],
    [1.3, () => silent.click()],
    [1.7, () => part("separate").click()]
  ] : [
    [0.2, () => part("separate").click()],
    [0.45, () => mute.click()],
    [0.6, () => mute.click()],
    [0.75, () => solo.click()],
    [0.76, () => solo.click()],
    [0.9, () => { adjust(55); adjust(20); }],
    [0.91, () => adjust(85)],
    [0.92, () => adjust(0)],
    [0.952, () => adjust(65)],
    [0.984, () => adjust(0)],
    [1.1, () => part("resetStems").click()],
    [1.3, () => part("separate").click()],
    [1.5, () => part("separate").click()],
    [1.65, () => mute.click()],
    [1.8, () => part("separate").click()]
  ];
  const pauses = actions.map(([time]) => context.suspend(time));
  const output = context.startRendering();
  const badges = [];
  let fallback;
  if (!tone) {
    const transaction = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (...args) {
      if (args[1] === "readwrite") throw new DOMException("Full", "QuotaExceededError");
      return transaction.apply(this, args);
    };
    part("remember").click();
  }
  for (const [index, [, action]] of actions.entries()) {
    await pauses[index];
    action();
    await waitFor(() => part("stemBadge").textContent !== "Preparing");
    if (!index) fallback = part("stemStatus").textContent;
    badges.push(part("stemBadge").textContent);
    await OfflineAudioContext.prototype.resume.call(context);
  }
  const samples = (await output).getChannelData(0);
  const at = time => samples[Math.round(time * rate)];
  const unity = at(0.18);
  let switchError = 0, maxStep = 0;
  for (let i = Math.round(0.18 * rate); i < samples.length; i++) {
    const t = i / rate;
    if (tone) {
      const expected = samples[Math.round(0.18 * rate) + i % 48];
      switchError = Math.max(switchError, Math.abs((samples[i] - expected) / unity));
    } else if (t < 0.4 || (t > 1.2 && t < 1.6)) {
      switchError = Math.max(switchError, Math.abs(samples[i] / unity - 1));
    }
    maxStep = Math.max(maxStep, Math.abs((samples[i] - samples[i - 1]) / unity));
  }
  return { fallback, unity, switchError, maxStep, badges, levels: [0.55, 0.7, 0.85, 1.04, 1.2, 1.75, 1.95].map(t => at(t) / unity) };
}

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { partition: "stem-test", backgroundThrottling: false } });
  await win.loadFile(path.join(__dirname, "..", "index.html"));
  const result = await win.webContents.executeJavaScript("(" + render.toString() + ")()");
  console.log("Steady level", result.switchError, "largest step", result.maxStep);
  assert.match(result.fallback, /Ready in memory/);
  assert.ok(result.unity > 0);
  assert.equal(result.badges[0], "Ready");
  assert.equal(result.badges.at(-1), "AI");
  assert.ok(result.switchError < 0.001, "Unity switch changed output level");
  assert.ok(result.maxStep < 0.001, "Abrupt gain change");
  [0, 1, 1, 0, 1, 0, 1].forEach((level, i) => assert.ok(Math.abs(result.levels[i] - level) < 0.001));
  await win.loadFile(path.join(__dirname, "..", "index.html"));
  const tone = await win.webContents.executeJavaScript("(" + render.toString() + ")(true)");
  console.log("1 kHz phase check, maximum relative error", tone.switchError);
  assert.ok(tone.switchError < 0.001, "Stem handoff shifted the tone");
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
