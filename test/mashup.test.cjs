"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { planMashup, planVocals, phrasePosition, estimateBeat, analyzeTrack, pickPhrases, estimateKey, keysClash } = require("../mashup.js");

function clicks(bpm, offset, drift = 0) {
  const sampleRate = 44100;
  const samples = new Float32Array(45 * sampleRate);
  for (let time = offset; time < 45; time += 60 / (bpm + drift * time)) {
    const start = Math.round(time * sampleRate);
    samples.fill(1, start, start + 110);
  }
  return { sampleRate, getChannelData: () => samples };
}

test("steady clicks stay within 20 ms over 96 beats, including a quiet intro", () => {
  for (const bpm of [120, 124, 128]) {
    const beat = estimateBeat(clicks(bpm, 0.123 + 16 * 60 / bpm));
    assert.ok(beat);
    for (const index of [0, 96]) {
      const error = beat.offset - 0.123 + index * (60 / beat.bpm - 60 / bpm);
      assert.ok(Math.abs(error) < 0.02, `${bpm} BPM drifted by ${error}s`);
    }
  }
});

test("silence and a rapidly drifting pulse do not return a steady grid", () => {
  assert.equal(estimateBeat(clicks(120, 46)), null);
  assert.equal(estimateBeat(clicks(100, 0, 1)), null);
});

const tracks = [120, 124, 128].map(bpm => ({ bpm, rate: 1, duration: 60, offset: 0, sampleRate: 44100 }));

test("AI vocal mix keeps one full lead and echoes the outgoing half-beat", () => {
  for (const energy of ["chill", "party", "club", "festival"]) {
    for (const count of [2, 3]) {
      const plan = planVocals(planMashup(tracks.slice(0, count), true, energy));
      assert.deepEqual(plan.echoes.map(e => e.deck), [0, 1]);
      assert.ok(plan.echoes.every(e => e.delay === 30 / plan.tempo));
      for (const [section, start] of plan.boundaries.entries()) {
        const active = plan.parts.map(p => p.phrases.findLast(item => item.start <= start));
        assert.equal(active.filter(p => p && !p.backing).length, 1);
        assert.equal(active[plan.leads[section]].backing, false);
      }
      if (count === 3) assert.ok(plan.parts[2].phrases.every(p => p.backing));
    }
  }
  assert.equal(planMashup(tracks, true).echoes, undefined);
});

test("manual loops keep their phase when AI vocals switch roles", () => {
  const plan = planMashup(tracks.map(t => ({ ...t, hasCue: true, offset: 3 })), true);
  const original = plan.parts[1].phrases;
  planVocals(plan);
  const { phrases, rate } = plan.parts[1];
  for (const t of [16, 17, 31.9, 32, 33]) {
    assert.ok(Math.abs(phrasePosition(phrases, t, rate) - phrasePosition(original, t, rate)) < 1e-6);
  }
});

test("phrase EQ follows the lead and leaves classic layers unchanged", () => {
  const mids = smart => planMashup(tracks, smart).parts.map(part => part.changes.map(change => change.mid));
  assert.deepEqual(mids(true), [[0, -2, 0], [-2, 0, -2], [-4, -4, -4]]);
  assert.deepEqual(mids(false), Array(3).fill([0, 0, 0]));
});

test("key detection distinguishes major and minor chords and skips silence", () => {
  const rate = 16000;
  const samples = new Float32Array(rate * 4);
  assert.equal(estimateKey(samples, rate), null);
  for (const minor of [true, false]) {
    for (const root of [0, 2, 7, 9]) {
      samples.fill(0);
      for (const interval of [0, minor ? 3 : 4, 7]) {
        const frequency = 440 * 2 ** ((root + interval - 9) / 12);
        for (let i = 0; i < samples.length; i++) samples[i] += Math.sin(2 * Math.PI * frequency * i / rate) / 3;
      }
      assert.deepEqual(estimateKey(samples, rate), { root, minor });
    }
  }
});

test("the planner compares original keys while matching tempo", () => {
  const c = { root: 0, minor: false };
  const aMinor = { root: 9, minor: true };
  assert.equal(keysClash(c, aMinor), false);
  assert.equal(keysClash(c, null), false);
  const matched = planMashup([{ ...tracks[0], key: c }, { ...tracks[2], key: aMinor }], true);
  assert.notEqual(matched.parts[1].rate, 1);
  assert.equal(matched.parts[1].changes[0].clash, false);
  const pair = [c, { root: 6, minor: false }].map(key => ({ ...tracks[0], key }));
  const plan = planMashup(pair, true);
  assert.equal(plan.parts[1].changes[0].clash, true);
  assert.ok(plan.parts[1].changes[0].gain < planMashup(tracks, true).parts[1].changes[0].gain);
  assert.equal(plan.parts[1].changes[1].clash, false);
  assert.equal(planMashup(pair, false).parts[1].changes[0].clash, false);
});

test("energy presets vary entries, transitions and the final drop on the same 24-bar grid", () => {
  for (const [energy, entry, drop, ramp] of [
    ["chill", 12, 40, 2], ["party", 8, 32, 1], ["club", 4, 32, 0.5], ["festival", 4, 24, 0.25]
  ]) {
    const plan = planMashup(tracks, true, energy);
    assert.equal(plan.end, 48);
    assert.equal(plan.parts[2].start, entry);
    assert.equal(plan.rampBeats, ramp);
    assert.equal(plan.boundaries[2], drop);
    assert.equal(plan.parts[2].phrases.at(-1).start, drop);
    assert.equal(plan.parts[0].changes[2].time, drop);
  }
});

test("phrase tempo stays within 8 percent or declines the mix before playback", () => {
  const compatible = planMashup([...tracks.slice(0, 2), { ...tracks[2], bpm: 136 }], true);
  assert.ok(compatible.parts.every(part => part.rate >= 0.92 && part.rate <= 1.08));
  const incompatible = [{ ...tracks[0], bpm: 164 }, ...tracks.slice(1)];
  assert.equal(planMashup(incompatible, true), null);
  assert.ok(planMashup(incompatible, false));
});

test("analysis locates a beat beyond a quiet intro and ignores silence as a drop", () => {
  const samples = new Float32Array(80 * 8000);
  for (let time = 50; time < 80; time += 0.5) samples.fill(1, time * 8000, time * 8000 + 80);
  const analysis = analyzeTrack(samples, 8000);
  assert.equal(Math.round(analysis.beat.bpm), 120);
  assert.equal(pickPhrases(analysis, 120, 80)[0]?.drop, undefined);
  assert.equal(pickPhrases(analysis, null, 80), null);
});

test("the groove, break and hook follow the audio and a manual zero cue wins", () => {
  const sampleRate = 16000;
  const samples = new Float32Array(64 * sampleRate);
  for (let i = 16 * sampleRate; i < samples.length; i++) {
    const time = i / sampleRate;
    const frequency = time < 32 ? 5000 : time < 48 ? 600 : 55;
    samples[i] = Math.sin(2 * Math.PI * frequency * time);
  }
  const analysis = analyzeTrack(samples, sampleRate);
  analysis.beat = { bpm: 120, offset: 0 };
  const picks = pickPhrases(analysis, 120, 64);
  assert.deepEqual(picks.map(pick => pick.offset), [48, 16, 32]);
  assert.equal(picks[0].drop.offset, 48);
  const first = { ...tracks[0], duration: 64, picks };
  const selected = planMashup([first, tracks[1]], true).parts[0];
  assert.deepEqual(selected.phrases.map(phrase => phrase.offset), [48, 16, 48]);
  const manual = planMashup([{ ...first, hasCue: true }, tracks[1]], true);
  assert.equal(manual.parts[0].phrases[0].offset, 0);
  assert.equal(planMashup([first, tracks[1]], false).parts[0].phrases[0].offset, 0);
});

test("phrase mashup switches bass and sections on the grid", () => {
  const { parts, end } = planMashup(tracks, true);
  assert.equal(end, 48);
  assert.deepEqual(parts.map(part => part.start), [0, 4, 8]);
  for (const [section, lead] of [0, 1, 0].entries()) {
    assert.deepEqual(parts.map(part => part.changes[section].bass), tracks.map((_, i) => i === lead ? 0 : -14));
  }
  assert.equal(phrasePosition(parts[0].phrases, 18, 1), 18);
  assert.equal(phrasePosition(parts[0].phrases, 33, 1), 1);
  assert.equal(parts[2].phrases.at(-1).length, 4 * 120 / 128);
});

test("two loaded decks and late cues stay inside available audio in both modes", () => {
  const pair = tracks.slice(1).map(track => ({ ...track, offset: 59.9 }));
  for (const smart of [true, false]) {
    const plan = planMashup(pair, smart);
    assert.equal(plan.tempo, 124);
    assert.equal(plan.parts[1].start, plan.bar * (smart ? 2 : 1));
    for (const part of plan.parts) {
      for (const phrase of part.phrases) assert.ok(phrase.length > 0 && phrase.offset + phrase.length <= 60);
    }
  }
  assert.deepEqual(planMashup(tracks, false).leads, [0, 1, 2]);
});
