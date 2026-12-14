"use strict";

// Waveform-similarity overlap-add. Read each grain at the original pitch,
// choosing its position near the tempo grid to avoid phase jumps at joins.
function stretchPhrase(channels, sampleRate, rate) {
  const length = channels[0].length;
  const target = Math.max(1, Math.round(length / rate));
  if (target === length) return channels;
  const output = channels.map(() => new Float32Array(target));
  const hop = Math.max(1, Math.round(sampleRate * 0.020));
  const overlap = Math.round(sampleRate * 0.012);
  const radius = Math.round(sampleRate * 0.006);
  const step = Math.max(1, Math.round(sampleRate / 11025));
  const fade = Float32Array.from({ length: overlap }, (_, i) => 0.5 - 0.5 * Math.cos(Math.PI * i / overlap));
  for (let out = 0; out < target; out += hop) {
    const ideal = Math.min(length - 1, Math.round(out * rate));
    const size = Math.min(hop + overlap, target - out);
    const blend = out === 0 ? 0 : Math.min(size, overlap);
    let best = ideal;
    if (blend === overlap && ideal + overlap < length) {
      // Use one alignment for every channel so the stereo image stays intact.
      let bestScore = -Infinity;
      const compare = candidate => {
        let dot = 0, power = 0;
        for (let channel = 0; channel < channels.length; channel++) {
          const input = channels[channel];
          const result = output[channel];
          for (let j = 0; j < blend; j += step) {
            const a = input[candidate + j];
            const b = result[out + j];
            dot += a * b;
            power += a * a + b * b;
          }
        }
        const score = 2 * dot / (power + 1e-12) - 0.035 * Math.abs(candidate - ideal) / radius;
        if (score > bestScore) {
          best = candidate;
          bestScore = score;
        }
      };
      const min = Math.max(0, ideal - radius);
      const max = Math.min(length - overlap, ideal + radius);
      compare(ideal);
      for (let i = min; i <= max; i += step) compare(i);
      const coarse = best;
      for (let i = Math.max(min, coarse - step); i <= Math.min(max, coarse + step); i++) compare(i);
    }
    for (let channel = 0; channel < channels.length; channel++) {
      const input = channels[channel];
      const result = output[channel];
      for (let j = 0; j < size; j++) {
        const sample = input[(best + j) % length];
        const mix = j < blend ? fade[j] : 1;
        result[out + j] += (sample - result[out + j]) * mix;
      }
    }
  }
  return output;
}

if (typeof module !== "undefined") {
  module.exports = { stretchPhrase };
} else {
  self.onmessage = ({ data: { channels, sampleRate, rate } }) => {
    const output = stretchPhrase(channels, sampleRate, rate);
    self.postMessage(output, output.map(channel => channel.buffer));
  };
}
