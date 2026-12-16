"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { planMashup, planRelay } = require("../mashup.js");

const tracks = [120, 124, 126].map(bpm => ({ bpm, rate: 1, duration: 60, offset: 0, sampleRate: 48000 }));
const full = { drums: 0.08, vocals: 0.1, bass: 0.05 };

test("stem relay rotates leads and keeps automation ordered across presets", () => {
  for (const preset of ["party", "chill", "club", "festival"]) {
    for (const count of [2, 3]) {
      const input = tracks.slice(0, count);
      const plan = planRelay(planMashup(input, true, preset), input.map(() => full));
      assert.deepEqual(plan.relay.vocals, [0, 1, 2 % count]);
      for (const [i, part] of plan.parts.entries()) {
        const phrase = part.phrases[0];
        const start = plan.boundaries[plan.leads.indexOf(i)];
        const beat = ((start - part.start) * part.rate + phrase.phase) / phrase.length;
        assert.ok(Math.abs(beat - Math.round(beat)) < 1e-7);
      }
      for (const part of plan.parts) {
        const { curves } = part.phrases[0];
        for (const events of Object.values(curves)) {
          let previous = part.start;
          for (const [time, gain] of events) {
            assert.ok(time >= previous && time < plan.end);
            assert.ok(gain >= 0 && gain <= 1);
            previous = time;
          }
        }
        assert.equal(curves.drums[2][0], plan.boundaries[1] - plan.bar);
        assert.equal(curves.bass[3][1], 0);
      }
    }
  }
});

test("quiet stems fall back independently, never borrowing from a deck before entry", () => {
  const plan = planRelay(planMashup(tracks, true), [
    { ...full, vocals: 0 }, { ...full, bass: 0 }, { ...full, drums: 0, vocals: 0.007 }
  ]);
  assert.deepEqual(plan.relay.vocals, [-1, 1, 1]);
  assert.deepEqual(plan.relay.drums, [0, 1, 0]);
  assert.deepEqual(plan.relay.bass, [0, 0, 2]);
  assert.equal(plan.parts[2].phrases[0].curves.vocals.at(-1)[1], 0);
});
