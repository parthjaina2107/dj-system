"use strict";
function installRecorder(getAudio, status) {
  const button = document.querySelector("#record");
  const show = document.querySelector("#show-take");
  const depth = document.querySelector("#depth");
  const exports = [...document.querySelectorAll("#mp3,#flac")];
  let bits = 16;
  depth.onclick = () => {
    bits = bits === 16 ? 24 : 16;
    depth.textContent = bits + "-bit";
    depth.setAttribute("aria-pressed", String(bits === 24));
  };
  const record = window.musicSources?.record;
  if (!record) return;
  let node, moduleReady = false;
  show.onclick = () => record("show");
  for (const exportButton of exports) exportButton.onclick = async () => {
    for (const control of [button,...exports]) control.disabled = true;
    exportButton.disabled = true;
    exportButton.textContent = "Encoding…";
    const ok = await record(exportButton.id).catch(() => false);
    for (const control of [button,...exports]) control.disabled = false;
    const format = exportButton.id.toUpperCase();
    exportButton.textContent = format;
    exportButton.disabled = ok;
    status.textContent = ok ? format + " saved beside the WAV." : format + " export failed. Check FFmpeg and available disk space. Your WAV is unchanged.";
  };
  button.onclick = async () => {
    button.disabled = true;
    if (node) {
      node.port.postMessage("stop");
      return;
    }
    depth.disabled = true;
    for (const control of exports) control.disabled = true;
    const { context, analyser } = getAudio();
    let opened = false;
    try {
      await context.resume();
      if (!moduleReady) await context.audioWorklet.addModule("capture-worklet.js");
      moduleReady = true;
      opened = await record("start", {rate:context.sampleRate, bits});
      if (!opened) throw Error();
      node = new AudioWorkletNode(context, "master-capture", { numberOfOutputs: 0, processorOptions: {bits} });
      const tap = node;
      let frames = 0, closing = false;
      const finish = async reason => {
        if (closing) return;
        closing = true;
        analyser.disconnect(tap);
        tap.port.close();
        const file = await record("stop");
        node = null;
        button.textContent = "● Rec";
        button.setAttribute("aria-pressed", "false");
        button.disabled = false;
        depth.disabled = false;
        for (const control of exports) control.disabled = false;
        if (file) {
          show.hidden = false;
          for (const control of exports) control.hidden = false;
          show.title = file;
        }
        status.textContent = !file ? "Recording stopped. Check disk space and the Music / DJ System folder."
          : reason === "stop" ? "Saved " + file : "Recording interrupted. Partial WAV saved to " + file;
      };
      tap.onprocessorerror = () => finish("error");
      tap.port.onmessage = async ({ data }) => {
        if (closing) return;
        if (typeof data === "string") return finish(data);
        frames += data.byteLength / (bits / 4);
        const seconds = Math.floor(frames / context.sampleRate);
        button.textContent = "■ " + Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
        if (await record("pcm", data)) tap.port.postMessage("ack");
        else finish("error");
      };
      analyser.connect(node);
      button.textContent = "■ 0:00";
      button.setAttribute("aria-pressed", "true");
      button.disabled = false;
    } catch {
      if (opened) await record("stop");
      depth.disabled = false;
      for (const control of exports) control.disabled = false;
      node = null;
      button.disabled = false;
      status.textContent = "Cannot start recording. Check the Music folder and available space.";
    }
  };
}
