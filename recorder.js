"use strict";
function installRecorder(getAudio, status) {
  const button = document.querySelector("#record");
  const show = document.querySelector("#show-take");
  const pause = document.querySelector("#pause-take");
  const mark = document.querySelector("#mark-take");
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
      pause.disabled = mark.disabled = true;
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
      let paused = false;
      pause.onclick = () => {
        paused = !paused;
        tap.port.postMessage(paused ? "pause" : "resume");
        pause.textContent = paused ? "Resume" : "Pause";
        pause.setAttribute("aria-pressed", String(paused));
        pause.title = paused ? "Resume recording" : "Pause recording only";
        mark.disabled = paused;
      };
      mark.onclick = () => {
        mark.disabled = true;
        tap.port.postMessage("mark");
      };
      let frames = 0, closing = false;
      const finish = async reason => {
        if (closing) return;
        closing = true;
        analyser.disconnect(tap);
        tap.port.close();
        pause.hidden = mark.hidden = true;
        pause.onclick = mark.onclick = null;
        const file = await record("stop").catch(() => false);
        depth.hidden = false;
        show.hidden = !show.title;
        for (const control of exports) control.hidden = show.hidden;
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
        if (data === "mark") {
          const count = await record("mark").catch(() => false);
          if (!closing && !button.disabled) {
            mark.textContent = count ? "Mark · " + count : "Mark";
            mark.disabled = paused;
            if (!count) status.textContent = "Could not save marker. Recording continues.";
          }
          return;
        }
        if (typeof data === "string") return finish(data);
        frames += data.byteLength / (bits / 4);
        const seconds = Math.floor(frames / context.sampleRate);
        button.textContent = "■ " + Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
        if (await record("pcm", data).catch(() => false)) tap.port.postMessage("ack");
        else finish("error");
      };
      analyser.connect(node);
      for (const control of [depth,show,...exports]) control.hidden = true;
      pause.hidden = mark.hidden = pause.disabled = mark.disabled = false;
      pause.textContent = "Pause";
      pause.title = "Pause recording only";
      pause.setAttribute("aria-pressed", "false");
      mark.textContent = "Mark";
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
