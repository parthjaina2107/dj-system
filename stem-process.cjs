"use strict";

// Keep native inference outside both the mixer and the main Electron process.
process.parentPort.once("message", async ({ data: { channels, sampleRate, weights } }) => {
  try {
    const { default: separate } = await import("@audio/neural-separate");
    const { stems } = await separate(channels, { model: "scnet", sampleRate, weights, step: 0.75 });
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
