"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { stretchPhrase } = require("../stretch-worker.js");

test("pitch stays at 440 Hz while stereo phrases change length at both tempo limits", () => {
  for (const sampleRate of [44100, 48000]) {
    const tone = Float32Array.from({ length: sampleRate * 3 }, (_, i) => Math.sin(2 * Math.PI * 440 * i / sampleRate));
    for (const rate of [0.92, 1.08]) {
      const [left, right] = stretchPhrase([tone, tone.map(sample => -sample)], sampleRate, rate);
      assert.equal(left.length, Math.round(tone.length / rate));
      let cycles = 0;
      for (let i = 1; i < left.length; i++) {
        assert.ok(Math.abs(left[i] + right[i]) < 0.00001);
        if (left[i - 1] < 0 && left[i] >= 0) cycles++;
      }
      const frequency = cycles * sampleRate / left.length;
      assert.ok(Math.abs(frequency - 440) < 1, `Measured ${frequency} Hz at ${rate}x`);
    }
  }
});

test("short cues, silence and unchanged tempo remain playable", () => {
  const tiny = new Float32Array([0.5]);
  assert.equal(stretchPhrase([tiny], 44100, 1.08)[0][0], 0.5);
  const silence = new Float32Array(44100);
  assert.equal(stretchPhrase([silence], 44100, 1)[0], silence);
  assert.ok(stretchPhrase([silence], 44100, 0.92)[0].every(sample => sample === 0));
});

test("percussion stays on the beat across an eight-bar loop", () => {
  const sampleRate = 44100;
  for (const rate of [0.92, 0.9375, 1.04, 1.08]) {
    const samples = new Float32Array(Math.round(16 * sampleRate * rate));
    for (let beat = 0; beat < 32; beat++) {
      const start = Math.round(beat * sampleRate * rate / 2);
      samples.fill(0.9, start, start + 100);
    }
    const [rendered] = stretchPhrase([samples], sampleRate, rate);
    assert.equal(rendered.length, 16 * sampleRate);
    for (let beat = 0; beat < 32; beat++) {
      const center = beat * sampleRate / 2;
      const tolerance = Math.ceil(sampleRate * 0.005);
      const window = rendered.subarray(Math.max(0, center - tolerance), center + tolerance);
      assert.ok(window.some(value => value > 0.15), `Missing beat ${beat} at ${rate}x`);
    }
  }
});
