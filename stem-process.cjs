"use strict";

// Keep native inference outside both the mixer and the main Electron process.
let model, loadedSpec;
async function session(spec) {
  if (loadedSpec !== spec) {
    model?.free();
    const { load } = await import("@audio/neural-runtime");
    model = await load(spec, { sessionOptions: {
      enableCpuMemArena: false, enableMemPattern: false, intraOpNumThreads: 4
    } });
    loadedSpec = spec;
  }
  // The separator frees its session at the end of every call. This process
  // owns the shared session and exits after cancellation or inactivity.
  return { inputs: model.inputs, outputs: model.outputs, run: model.run };
}

async function separateWindow({channels,sampleRate,weights,full,quality}) {
    if (full && channels.every(x=>x.every(v=>v===0))) {
      return Object.fromEntries(["vocals","drums","bass"].map(name=>[name,channels.map(c=>new Float32Array(c.length))]));
    }
    const { default: separate } = await import("@audio/neural-separate");
    const step = channels[0].length <= sampleRate * 11 ? 1 : 0.75;
    const options = { model: quality ? "scnet-large" : "scnet", sampleRate, weights, step, session };
    if (quality === "studio") process.parentPort?.postMessage({phase:"Pass 1 of 2"});
    const { stems } = await separate(channels, options);
    if (quality === "studio") {
      const { secondView, combineViews } = require("./studio-stems.cjs");
      const {data, shift} = secondView(channels,sampleRate);
      process.parentPort?.postMessage({phase:"Pass 2 of 2"});
      const second = await separate(data,options);
      combineViews(stems,second.stems,channels.length,shift);
      process.parentPort?.postMessage({phase:"Cleaning vocals"});
      await require("./stem-refine.cjs").refine(channels,stems);
    }
    if (full) {
      const result = {};
      for (const key of ["vocals", "drums", "bass"]) {
        result[key] = stems[key].slice(0, channels.length);
      }
      return result;
    }
    // Leave a little of the estimate behind to soften separation artifacts.
    const backing = channels.map((samples, channel) => {
      const voice = stems.vocals[channel];
      return samples.map((sample, i) => sample - 0.9 * voice[i]);
    });
    return backing;
}

module.exports = { separateWindow };
if (process.parentPort) process.parentPort.on("message", async ({data}) => {
  try {
    process.parentPort.postMessage(await separateWindow(data));
  } catch (error) {
    console.error("Stem separation failed", error);
    process.parentPort.postMessage(null);
  }
});
