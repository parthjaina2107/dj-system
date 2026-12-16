"use strict";
function installRecorder(getAudio, status) {
  const button = document.querySelector("#record");
  const show = document.querySelector("#show-take");
  const exportButton = document.querySelector("#mp3");
  const record = window.musicSources?.record;
  if (!record) return;
  let node, moduleReady = false;
  show.onclick = () => record("show");
  exportButton.onclick = async () => {
    exportButton.disabled = true;
    exportButton.textContent = "Encoding…";
    const ok = await record("mp3");
    exportButton.textContent = "MP3";
    exportButton.disabled = ok;
    status.textContent = ok ? "MP3 saved beside the WAV." : "MP3 export failed. Check FFmpeg and available disk space. Your WAV is unchanged.";
  };
  button.onclick = async () => {
    button.disabled = true;
    if (node) {
      node.port.postMessage("stop");
      return;
    }
    const { context, analyser } = getAudio();
    let opened = false;
    try {
      await context.resume();
      if (!moduleReady) await context.audioWorklet.addModule("capture-worklet.js");
      moduleReady = true;
      opened = await record("start", context.sampleRate);
      if (!opened) throw Error();
      node = new AudioWorkletNode(context, "master-capture", { numberOfOutputs: 0 });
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
        if (file) {
          show.hidden = exportButton.hidden = false;
          exportButton.disabled = false;
          show.title = file;
        }
        status.textContent = !file ? "Recording stopped. Check disk space and the Music / DJ System folder."
          : reason === "stop" ? "Saved " + file : "Recording interrupted. Partial WAV saved to " + file;
      };
      tap.onprocessorerror = () => finish("error");
      tap.port.onmessage = async ({ data }) => {
        if (closing) return;
        if (typeof data === "string") return finish(data);
        frames += data.length / 2;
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
      node = null;
      button.disabled = false;
      status.textContent = "Cannot start recording. Check the Music folder and available space.";
    }
  };
}
