"use strict";

// All times are relative to the same audio-clock start, in seconds.
function tempoRatio(target, bpm) {
  let ratio = target / bpm;
  while (ratio > Math.SQRT2) ratio /= 2;
  while (ratio < 1 / Math.SQRT2) ratio *= 2;
  return ratio;
}

const arrangements = {
  chill: { entry: 3, returnBar: 20, hookBars: 4, ramp: 2, layers: 0.72 },
  party: { entry: 2, returnBar: 16, hookBars: 2, ramp: 1, layers: 1 },
  club: { entry: 1, returnBar: 16, hookBars: 1, ramp: 0.5, layers: 1.08 },
  festival: { entry: 1, returnBar: 12, hookBars: 2, ramp: 0.25, layers: 1.12 }
};

function planMashup(tracks, smart, energy = "party") {
  const arrangement = smart ? arrangements[energy] : arrangements.party;
  const anchor = tracks.find(track => track.bpm);
  let tempo = anchor ? anchor.bpm * anchor.rate : 120;
  if (smart && anchor) {
    // Keep the anchor's tempo whenever all decks can reach it comfortably.
    const bpms = tracks.filter(track => track.bpm).map(track => tempo / tempoRatio(tempo, track.bpm));
    const minimum = Math.max(...bpms) * 0.92;
    const maximum = Math.min(...bpms) * 1.08;
    if (minimum > maximum) return null;
    tempo = Math.max(minimum, Math.min(maximum, tempo));
  }
  const bar = 240 / tempo;
  const end = 24 * bar;
  const boundaries = [0, 8 * bar, arrangement.returnBar * bar];
  const leads = smart ? [0, 1, 0] : [0, 1, 2 % tracks.length];
  const rates = tracks.map(track => track.bpm ? tempoRatio(tempo, track.bpm) : track.rate);
  const parts = tracks.map((track, index) => {
    const rate = rates[index];
    const start = index * bar * (smart ? arrangement.entry : 1);
    const selection = smart && !track.hasCue ? track.picks?.[index] : null;
    const offset = Math.min(selection?.offset ?? track.offset, track.duration - 1 / track.sampleRate);
    const sourceBar = bar * rate;
    const available = track.duration - offset;
    const bars = [8, 4, 2, 1].find(count => count <= (selection?.bars ?? 8) && count * sourceBar <= available);
    const length = bars ? bars * sourceBar : available;
    const phrases = [{ start, offset, length }];
    const changes = leads.map((lead, section) => {
      const time = section === 0 ? start : boundaries[section];
      const primary = index === lead;
      if (smart && section === 1 && index < 2) {
        // Trade the groove and the lighter break as the bass changes hands.
        const alternate = selection && track.picks[1 - index];
        if (alternate && Math.abs(alternate.offset - offset) >= sourceBar && alternate.offset + length <= track.duration) {
          phrases.push({ start: time, offset: alternate.offset, length });
        } else if (!selection && index === 0 && available >= 2 * length) {
          phrases.push({ start: time, offset: offset + length, length });
        }
      }
      const drop = index === 0 && selection?.drop;
      if (smart && section === 2 && drop && drop.offset + drop.length <= track.duration) {
        phrases.push({ start: time, offset: drop.offset, length: drop.length });
      } else if (smart && section === 2 && (phrases.length > 1 || index === 2)) {
        const hookLength = Math.min(length, arrangement.hookBars * sourceBar);
        phrases.push({ start: time, offset, length: index === 2 ? hookLength : length });
      }
      const levels = [[0.84, 0.36, 0.56], [0.28, 0.84, 0.46], [0.86, 0.32, 0.6]];
      let gain = smart ? levels[section][index] : (primary ? 0.84 : 0.42);
      const clash = smart && !primary && keysClash(track.key, tracks[lead].key);
      if (smart && !primary) gain *= arrangement.layers;
      if (clash) gain *= 0.6;
      // Leave room for the lead, especially under the repeating third-deck hook.
      const mid = smart && !primary ? (index === 2 ? -4 : -2) : 0;
      return { time, gain, bass: primary ? 0 : -14, mid, clash };
    });
    return { start, rate, phrases, changes };
  });
  return { tempo, bar, end, leads, parts, boundaries, rampBeats: arrangement.ramp };
}

const noteNames = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];

function keyName(key) {
  return noteNames[key.root] + (key.minor ? "m" : "");
}

function keysClash(a, b) {
  if (!a || !b) return false;
  // Phrase mashup preserves pitch, so compare the original relative majors.
  const interval = a.root + (a.minor ? 3 : 0) - b.root - (b.minor ? 3 : 0);
  const distance = ((interval % 12) + 12) % 12;
  return ![0, 5, 7].includes(distance);
}

// Measure note energy at semitone intervals on short, evenly spaced excerpts.
// Keep the analysis cost bounded even for hour-long recordings.
function estimateKey(samples, sampleRate) {
  const stride = Math.max(1, Math.floor(sampleRate / 6000));
  const size = Math.round(0.35 * sampleRate / stride);
  const length = size * stride;
  const windows = Math.min(64, Math.floor(samples.length / length));
  if (windows < 4) return null;
  const excerpt = new Float32Array(size);
  const chroma = new Float64Array(12);
  const coefficients = Array.from({ length: 48 }, (_, note) => {
    const hz = 440 * 2 ** ((note + 36 - 69) / 12);
    return 2 * Math.cos(2 * Math.PI * hz * stride / sampleRate);
  });
  for (let window = 0; window < windows; window++) {
    const start = Math.floor(window * (samples.length - length) / (windows - 1));
    for (let i = 0; i < size; i++) {
      let sum = 0;
      for (let j = 0; j < stride; j++) sum += samples[start + i * stride + j];
      excerpt[i] = sum / stride * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / size));
    }
    coefficients.forEach((coefficient, note) => {
      let previous = 0, older = 0;
      for (let i = 0; i < size; i++) {
        const value = excerpt[i] + coefficient * previous - older;
        older = previous;
        previous = value;
      }
      const power = previous ** 2 + older ** 2 - coefficient * previous * older;
      chroma[note % 12] += Math.sqrt(Math.max(0, power));
    });
  }
  const total = chroma.reduce((sum, value) => sum + value, 0);
  if (total < 0.001 || chroma.filter(value => value > total * 0.095).length < 3) return null;
  const candidates = [];
  for (let root = 0; root < 12; root++) {
    const energy = interval => chroma[(root + interval) % 12] / total;
    for (const minor of [false, true]) {
      const third = minor ? 3 : 4;
      const score = energy(0) + 0.85 * energy(third) + 0.8 * energy(7)
        + 0.35 * (energy(2) + energy(5) + energy(minor ? 8 : 9) + energy(minor ? 10 : 11));
      candidates.push({ root, minor, score });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  const [best, second] = candidates;
  if (best.score < 0.42 || best.score - second.score < 0.018) return null;
  return { root: best.root, minor: best.minor };
}

// A manual cue can keep the same loop across a lead change. Switch mixes
// at the current point in that loop instead of restarting its downbeat.
function planVocals(plan) {
  plan.echoes = plan.boundaries.slice(1).map((time, i) => ({
    deck: plan.leads[i], time, delay: plan.bar / 8
  }));
  for (const [index, part] of plan.parts.entries()) {
    const starts = new Set(part.phrases.map(p => p.start));
    plan.boundaries.forEach((time, section) => {
      if (section && (plan.leads[section] === index || plan.leads[section - 1] === index)) starts.add(time);
    });
    part.phrases = [...starts].sort((a, b) => a - b).map(start => {
      const phrase = part.phrases.findLast(p => p.start <= start);
      const section = plan.boundaries.findLastIndex(time => time <= start);
      const phase = (start - phrase.start) * part.rate % phrase.length;
      return { ...phrase, start, phase, backing: plan.leads[section] !== index };
    });
  }
  return plan;
}

function phrasePosition(phrases, elapsed, rate) {
  const phrase = phrases.findLast(item => item.start <= elapsed) || phrases[0];
  return phrase.offset + ((phrase.phase ?? 0) + Math.max(0, elapsed - phrase.start) * rate) % phrase.length;
}

// Measure positive energy changes on a 10 ms grid and look for a stable pulse.
function estimateBeat(buffer) {
  const hop = Math.round(buffer.sampleRate / 100);
  const data = buffer.getChannelData(0);
  const count = Math.min(4500, Math.floor(data.length / hop));
  if (count < 600) return null;
  const onsets = new Float32Array(count);
  let previous = 0, power = 0;
  for (let i = 0; i < count; i++) {
    let energy = 0;
    for (let j = 0; j < hop; j += 4) energy += data[i * hop + j] ** 2;
    const level = Math.sqrt(energy / hop);
    onsets[i] = Math.max(0, level - previous);
    power += onsets[i] ** 2;
    previous = level;
  }
  let best = 0, period = 0;
  for (let lag = 34; lag <= 85; lag++) {
    let correlation = 0;
    for (let i = lag; i < count; i++) correlation += onsets[i] * onsets[i - lag];
    if (correlation > best) { best = correlation; period = lag; }
  }
  if (!power || best < power * 0.30) return null;
  // A single 10 ms bin error accumulates over 96 beats. Measure a longer
  // interval, then fit a line to onsets around the resulting beat grid.
  const span = Math.min(32, Math.floor(count / (2 * period)));
  const center = span * period;
  let strongest = 0;
  let interval = center;
  // The coarse estimate is rounded to one frame. A wider search can lock
  // onto an offbeat half a beat away over a long interval.
  const radius = Math.ceil(span / 2);
  for (let lag = center - radius; lag <= center + radius; lag++) {
    let score = 0;
    for (let i = lag; i < count; i++) score += onsets[i] * onsets[i - lag];
    if (score > strongest) {
      strongest = score;
      interval = lag;
    }
  }
  if (strongest < power * 0.16) return null;
  period = interval / span;
  const phases = new Float32Array(Math.round(period));
  for (let i = 0; i < count; i++) phases[Math.round(i % period) % phases.length] += onsets[i];
  const phase = phases.indexOf(Math.max(...phases));
  let weight = 0, sumX = 0, sumY = 0, sumXX = 0, sumXY = 0;
  for (let i = 0; i < count; i++) {
    const beat = Math.round((i - phase) / period);
    if (Math.abs(i - phase - beat * period) > 2) continue;
    const w = onsets[i] ** 2;
    weight += w;
    sumX += w * beat;
    sumY += w * i;
    sumXX += w * beat * beat;
    sumXY += w * beat * i;
  }
  const denominator = weight * sumXX - sumX * sumX;
  if (denominator <= 0) return null;
  const fitted = (weight * sumXY - sumX * sumY) / denominator;
  if (Math.abs(fitted - period) > 0.5) return null;
  const offset = Math.max(0, (sumY - fitted * sumX) / weight);
  return { bpm: 60 * buffer.sampleRate / (fitted * hop), offset: offset * hop / buffer.sampleRate };
}

// Measure 50 ms windows. Two low-pass filters separate bass, midrange and
// treble without copying the decoded audio into the result.
function analyzeTrack(samples, sampleRate) {
  const hop = Math.round(sampleRate / 20);
  const stride = Math.max(1, Math.floor(sampleRate / 12000));
  const alpha = hz => 1 - Math.exp(-2 * Math.PI * hz * stride / sampleRate);
  const lowAlpha = alpha(160);
  const midAlpha = alpha(2200);
  const frames = [];
  let low = 0, mid = 0, previous = 0;
  for (let start = 0; start + hop <= samples.length; start += hop) {
    let bass = 0, body = 0, highs = 0;
    for (let i = start; i < start + hop; i += stride) {
      const sample = samples[i];
      low += lowAlpha * (sample - low);
      mid += midAlpha * (sample - mid);
      bass += low * low;
      body += (mid - low) ** 2;
      highs += (sample - mid) ** 2;
    }
    const level = Math.sqrt((bass + body + highs) * stride / hop);
    frames.push({ level, bass: Math.sqrt(bass * stride / hop), body: Math.sqrt(body * stride / hop),
      highs: Math.sqrt(highs * stride / hop), attack: Math.max(0, level - previous) });
    previous = level;
  }
  // Prefer a pulse repeated across the song over an isolated intro rhythm.
  const pulses = [];
  for (let start = 0; start < samples.length; start += 40 * sampleRate) {
    const pulse = estimateBeat({ sampleRate, getChannelData: () => samples.subarray(start) });
    if (pulse) pulses.push({ bpm: pulse.bpm, offset: pulse.offset + start / sampleRate });
  }
  let beat = null;
  let support = 0;
  for (const pulse of pulses) {
    const matches = pulses.filter(other => Math.abs(other.bpm - pulse.bpm) < 0.6);
    if (matches.length <= support) continue;
    support = matches.length;
    const bpm = matches.reduce((sum, match) => sum + match.bpm, 0) / support;
    beat = { bpm, offset: pulse.offset, uncertain: support === 1 && samples.length > 90 * sampleRate };
  }
  return { frames, frameTime: hop / sampleRate, beat, key: estimateKey(samples, sampleRate) };
}

function pickPhrases(analysis, bpm, duration) {
  if (!analysis || !bpm) return null;
  const { frames, frameTime, beat } = analysis;
  const pulse = 60 / bpm;
  const phase = (beat?.offset || 0) % pulse;
  const picks = [null, null, null];
  const best = [0, 0, 0];
  const peak = frames.reduce((max, frame) => Math.max(max, frame.level), 0);
  if (!peak) return null;
  let drop = null;
  const barFrames = Math.round(4 * pulse / frameTime);
  for (const bars of [8, 4]) {
    const length = bars * 4 * pulse;
    for (let n = 0; phase + n * pulse + length <= duration; n++) {
      const offset = phase + n * pulse;
      const from = Math.round(offset / frameTime);
      const to = Math.min(frames.length, Math.round((offset + length) / frameTime));
      let bass = 0, body = 0, highs = 0, attack = 0, quiet = 0;
      for (let i = from; i < to; i++) {
        const frame = frames[i];
        bass += frame.bass;
        body += frame.body;
        highs += frame.highs;
        attack += frame.attack;
        if (frame.level < peak * 0.035) quiet++;
      }
      const count = to - from;
      if (quiet > count * 0.6) continue;
      // A drop needs a build before it and a sustained return of bass.
      // Silence followed by the first note is an intro, not a drop.
      if (bars === 4 && from >= barFrames) {
        let build = 0, oldBass = 0, newBass = 0;
        for (let i = 0; i < barFrames; i++) {
          const prior = frames[from - barFrames + i];
          build += prior.level;
          oldBass += prior.bass;
          newBass += frames[from + i].bass;
        }
        const jump = (newBass - oldBass) / barFrames;
        if (build > peak * barFrames * 0.05 && newBass > oldBass * 1.8 &&
            jump > Math.max(peak * 0.08, drop?.jump || 0)) {
          drop = { offset, length, jump };
        }
      }
      // Favor a clean attack after a quieter passage, especially on the groove.
      const before = frames[Math.max(0, from - Math.round(pulse / frameTime))].level;
      const rise = Math.max(0, frames[from].level - before);
      const scores = [
        bass + attack + rise * count * 0.12,
        highs * 2 + attack * 2 - bass * 0.25,
        body - bass * 0.25 + attack * 0.3
      ];
      scores.forEach((score, index) => {
        const value = score / count * (bars === 8 ? 1.08 : 1);
        if (value > best[index]) {
          best[index] = value;
          picks[index] = { offset, bars };
        }
      });
    }
  }
  if (picks[0] && drop) picks[0].drop = drop;
  return picks;
}

// Use the strongest available source if a loop lacks a usable part.
function planRelay(plan, energies, keys = []) {
  const beat = plan.bar / 4;
  const count = plan.parts.length;
  const owners = (key, floor) => plan.boundaries.map((time, section) => {
    const levels = energies.map((e, i) => plan.parts[i].start <= time ? e[key] : 0);
    const max = Math.max(...levels);
    if (max < floor) return -1;
    const preferred = section % count;
    return levels[preferred] >= Math.max(floor, max * 0.28) ? preferred : levels.indexOf(max);
  });
  const vocals = owners("vocals", 0.006);
  const bass = owners("bass", 0.003);
  const drums = owners("drums", 0.003);
  plan.relay = { vocals, bass, drums };
  plan.leads = vocals.map((v, i) => v < 0 ? i % count : v);
  for (const [i, part] of plan.parts.entries()) {
    // Backing can enter several bars before the first lead. Start it partway
    // through its loop so the selected downbeat returns at the vocal handoff.
    const phrase = part.phrases[0];
    const firstLead = plan.leads.indexOf(i);
    if (firstLead >= 0) {
      const elapsed = (plan.boundaries[firstLead] - part.start) * part.rate;
      const phase = (phrase.length - elapsed % phrase.length) % phrase.length;
      phrase.phase = Math.min(phase, phrase.length - phase) < 1e-6 ? 0 : phase;
    }
    const curves = { vocals: [], bass: [], drums: [], other: [] };
    const move = (key, time, duration, value) => {
      const curve = curves[key];
      curve.push([time, curve.at(-1)?.[1] ?? 0], [time + duration, value]);
    };
    plan.boundaries.forEach((time, section) => {
      const at = section ? time : part.start;
      const lead = plan.leads[section] === i;
      const ramp = beat * plan.rampBeats;
      move("vocals", at, Math.min(0.12, ramp), vocals[section] === i ? 1 : 0);
      const clash = keysClash(keys[i], keys[plan.leads[section]]);
      move("other", at, ramp, lead ? 0.9 : clash ? 0.15 : 0.32);
      // Cross the drums before the vocals, then leave room for the downbeat.
      const drumAt = section ? time - plan.bar : at;
      move("drums", drumAt, section ? plan.bar : ramp, drums[section] === i ? 1 : 0.14);
      if (section) move("bass", time - beat, beat * 0.8, 0);
      move("bass", at, 0.025, bass[section] === i ? 1 : 0);
    });
    phrase.curves = curves;
    part.changes = [{ time: part.start, gain: 0.88, bass: 0, mid: 0 }];
  }
  return plan;
}

if (typeof module !== "undefined") module.exports = { tempoRatio, planMashup, planVocals, planRelay, phrasePosition, estimateBeat, analyzeTrack, pickPhrases, estimateKey, keysClash };
