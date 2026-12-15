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

process.parentPort.on("message", async ({ data: { channels, sampleRate, weights, full, quality } }) => {
  try {
    const { default: separate } = await import("@audio/neural-separate");
    const step = channels[0].length <= sampleRate * 11 ? 1 : 0.75;
    const { stems } = await separate(channels, { model: quality ? "scnet-large" : "scnet", sampleRate, weights, step, session });
    if (full) {
      const result = {};
      for (const key of ["vocals", "drums", "bass"]) {
        result[key] = stems[key].slice(0, channels.length);
      }
      process.parentPort.postMessage(result);
      return;
    }
    // Leave a little of the estimate behind to soften separation artifacts.
    const backing = channels.map((samples, channel) => {
      const voice = stems.vocals[channel];
      return samples.map((sample, i) => sample - 0.9 * voice[i]);
    });
    process.parentPort.postMessage(backing);
  } catch (error) {
    console.error("Stem separation failed", error);
    process.parentPort.postMessage(null);
  }
});
