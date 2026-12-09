function createDemoTracks() {
  const sampleRate = 44100;
  const bpm = 124;
  const beatSeconds = 60 / bpm;
  const beats = 32;
  const length = Math.round(beats * beatSeconds * sampleRate);
  const turn = 2 * Math.PI;
  const roots = [43, 39, 46, 41];
  const chords = [[67, 70, 74], [63, 67, 70], [65, 70, 74], [65, 69, 72]];
  let seed = 93712;

  function noise() {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    return seed / 2147483648;
  }

  function track(title, subtitle) {
    const buffer = new AudioBuffer({ length, sampleRate, numberOfChannels: 2 });
    return { title, subtitle, buffer, bpm, loop: true };
  }

  function addVoice({ buffer }, beat, duration, volume, pan, sample) {
    const left = buffer.getChannelData(0);
    const right = buffer.getChannelData(1);
    const leftGain = volume * Math.sqrt((1 - pan) / 2);
    const rightGain = volume * Math.sqrt((1 + pan) / 2);
    const start = Math.round(beat * beatSeconds * sampleRate);
    const frames = Math.floor(duration * sampleRate);
    for (let frame = 0; frame < frames; frame++) {
      const value = sample(frame / sampleRate);
      const index = (start + frame) % length;
      left[index] += value * leftGain;
      right[index] += value * rightGain;
    }
  }

  function synthNote(midi, duration, decay) {
    const angularFrequency = turn * 440 * 2 ** ((midi - 69) / 12);
    return time => {
      const envelope = Math.min(1, time / 0.009, (duration - time) / 0.026);
      const phase = angularFrequency * time;
      return (Math.sin(phase) + 0.29 * Math.sin(phase * 2) + 0.11 * Math.sin(phase * 3))
        * envelope * Math.exp(-time * decay);
    };
  }

  const drums = track("Night Shift", "Demo · House drums");
  const bass = track("Sublevel", "Demo · Synth bass");
  const keys = track("Signal Lights", "Demo · Chord stabs");

  for (let beat = 0; beat < beats; beat++) {
    addVoice(drums, beat, 0.30, beat % 4 === 0 ? 0.95 : 0.74, 0, time => {
      const phase = turn * (50 * time + 2.32 * (1 - Math.exp(-time * 48)));
      return Math.sin(phase) * Math.exp(-time * 16);
    });
    if (beat % 2 === 1) {
      addVoice(drums, beat, 0.17, 0.32, 0.1, time => {
        return (noise() * 0.82 + Math.sin(turn * 175 * time) * 0.18) * Math.exp(-time * 28);
      });
    }
    addVoice(drums, beat + 0.5, 0.12, 0.24, -0.25, time => noise() * Math.exp(-time * 38));
    if (beat % 4 === 3) {
      addVoice(drums, beat + 0.75, 0.07, 0.13, 0.28, time => noise() * Math.exp(-time * 52));
    }

    const chordIndex = Math.floor(beat / 8);
    const root = roots[chordIndex];
    const pitch = beat % 8 === 7 ? root + 7 : root;
    const noteLength = 0.23;
    addVoice(bass, beat + 0.5, noteLength, 0.65, 0, synthNote(pitch, noteLength, 3.5));
    if (beat % 4 === 2) {
      addVoice(bass, beat + 0.25, 0.10, 0.39, 0, synthNote(root + 12, 0.10, 8));
    }

    if (beat % 4 === 0 || beat % 4 === 2) {
      chords[chordIndex].forEach((note, index) => {
        const offset = beat % 4 === 0 ? 0.75 : 0.5;
        addVoice(keys, beat + offset, 0.32, 0.21, (index - 1) * 0.65, synthNote(note, 0.32, 7));
      });
    }
    if (beat % 8 === 7) {
      addVoice(keys, beat + 0.5, 0.20, 0.18, 0.4, synthNote(chords[chordIndex][2] + 12, 0.20, 7));
    }
  }

  return [drums, bass, keys];
}
