"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { stemWindows, writeStemWindow, stemGain } = require("../stems.js");

test("SCNet windows cover the whole song without redundant final inference", () => {
  for (const seconds of [0.1, 10, 11, 11.1, 21, 34, 300]) {
    const length = Math.round(seconds * 48000);
    const windows = stemWindows(length, 48000);
    assert.equal(windows[0].start, 0);
    assert.equal(windows.at(-1).end, length);
    assert.equal(windows.length, 1 + Math.ceil(Math.max(0, seconds - 11) / 10));
    windows.forEach(({ start, end, overlap }, i) => {
      assert.equal(end - start, Math.min(length, 11 * 48000));
      if (i) assert.equal(windows[i - 1].end - start, overlap);
    });
  }
});

test("high detail uses at least three seconds of context on both sides of a join", () => {
  const windows = stemWindows(33 * 44100, 44100, true);
  assert.equal(windows.length, 4);
  assert.ok(windows.slice(1).every(w => w.overlap >= 3 * 44100));
  assert.equal(windows.at(-1).end, 33 * 44100);
});

test("blended estimates preserve the original stereo signal at unity", () => {
  const length = 210;
  function buffer() {
    const data = [new Float32Array(length), new Float32Array(length)];
    return { numberOfChannels: 2, getChannelData: i => data[i] };
  }
  const input = buffer();
  input.getChannelData(0).fill(0.2);
  input.getChannelData(1).fill(-0.3);
  const output = { vocals: buffer(), drums: buffer(), bass: buffer(), other: buffer() };
  for (const w of stemWindows(length, 10)) {
    const estimate = {};
    for (const key of ["vocals", "drums", "bass"]) {
      estimate[key] = [1, -1].map(sign =>
        new Float32Array(w.end - w.start).fill(sign * (w.start ? 0.3 : 0.1)));
    }
    writeStemWindow(input, output, estimate, w);
  }
  assert.ok(Math.abs(output.vocals.getChannelData(0)[105] - 0.2) < 1e-6);
  assert.ok(output.vocals.getChannelData(0)[101] < 0.11);
  for (const channel of [0, 1]) {
    for (let i = 0; i < length; i++) {
      const mix = Object.values(output).reduce((sum, b) => sum + b.getChannelData(channel)[i], 0);
      assert.ok(Math.abs(mix - input.getChannelData(channel)[i]) < 1e-6);
    }
  }
});

test("solo retains fader levels and respects mute", () => {
  assert.equal(stemGain({ level: 45 }, false), 0.45);
  assert.equal(stemGain({ level: 45 }, true), 0);
  assert.equal(stemGain({ level: 45, solo: true }, true), 0.45);
  assert.equal(stemGain({ level: 45, solo: true, muted: true }, true), 0);
});
