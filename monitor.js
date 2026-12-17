"use strict";

function separateOutputs(devices) {
  const outputs = devices.filter(d => d.kind === "audiooutput");
  const main = outputs.find(d => d.deviceId === "default");
  if (!main?.label) return [];
  return outputs.filter(d => d.deviceId && d.label && !["default","communications"].includes(d.deviceId)
    && !(main.groupId && main.groupId === d.groupId)
    && !main.label.toLowerCase().endsWith(d.label.toLowerCase()));
}
if (typeof module !== "undefined") module.exports = {separateOutputs};

function installMonitor(decks, now) {
  const $ = id => document.getElementById(id);
  const panel = $("gear-panel"), select = $("cue-output"), volume = $("cue-volume");
  const media = navigator.mediaDevices;
  let active, generation = 0, listVersion = 0;
  function message(text) {
    $("cue-info").textContent = text;
  }
  function render() {
    for (const d of decks) {
      const on = active?.deck === d;
      d.ui.monitor.setAttribute("aria-pressed",on);
      d.ui.monitor.textContent = on ? "Stop preview" : "Headphones";
      d.ui.monitor.disabled = !d.track;
    }
    $("stop-preview").disabled = !active;
  }
  function stop(deck) {
    if (deck && active?.deck !== deck) return;
    generation++;
    const last = active;
    active = null;
    if (last?.source) {
      const t = last.context.currentTime;
      last.level.gain.cancelAndHoldAtTime(t);
      last.level.gain.linearRampToValueAtTime(0,t+0.012);
      last.source.stop(t+0.016);
      setTimeout(()=>last.context.close().catch(()=>{}),45);
    } else if (last?.context) last.context.close().catch(()=>{});
    if (last) message("Preview stopped.");
    render();
  }
  async function refresh() {
    const request = ++listVersion;
    const previous = select.value;
    let outputs = [];
    try { outputs = separateOutputs(await media.enumerateDevices()); } catch {}
    if (request !== listVersion) return;
    select.replaceChildren(new Option("Choose separate output",""),
      ...outputs.map(d=>new Option(d.label,d.deviceId)));
    select.disabled = !outputs.length;
    if (outputs.some(d=>d.deviceId===previous)) select.value = previous;
    else stop();
    if (!active) message(outputs.length ? "Choose your headphones, then use Headphones on a deck."
      : "Connect a second audio output. Preview is disabled on the Windows default.");
  }
  function open() {
    if (!panel.open) panel.showModal();
    refresh();
  }
  async function preview(deck) {
    if (!deck.track || deck.root.closest("[inert]")) return;
    const same = active?.deck === deck;
    stop();
    if (same) return;
    const sink = select.value;
    if (!sink) return open();
    const version = generation;
    const task = active = {deck};
    render();
    try {
      const list = separateOutputs(await media.enumerateDevices());
      if (version !== generation) return;
      if (!list.some(d=>d.deviceId===sink)) throw Error();
      // No source exists until the isolated context confirms its non-default sink.
      const context = task.context = new AudioContext({sinkId:sink});
      if (context.sinkId !== sink) await context.setSinkId(sink);
      if (version !== generation) return;
      await context.resume();
      if (version !== generation) return;
      if (context.sinkId !== sink) throw Error();
      context.onsinkchange = () => {
        if (active===task && context.sinkId!==sink) stop();
      };
      const source = context.createBufferSource();
      const level = context.createGain();
      source.buffer = deck.track.buffer;
      source.playbackRate.value = deck.rate;
      source.connect(level).connect(context.destination);
      level.gain.value = 0;
      level.gain.setTargetAtTime(volume.valueAsNumber/100,context.currentTime,0.005);
      source.onended = () => {
        if (active !== task) return;
        active = null;
        context.close().catch(()=>{});
        message("Preview finished.");
        render();
      };
      const at = deck.positionAt(now());
      source.start(context.currentTime,at >= deck.duration ? 0 : at);
      Object.assign(task,{source,level});
      message("Previewing Deck " + deck.letter + " · original audio");
    } catch {
      if (version !== generation) return;
      stop();
      message("Output unavailable. Reconnect headphones and refresh.");
      if (!panel.open) panel.showModal();
    }
  }
  for (const d of decks) {
    d.ui.monitor.onclick = () => preview(d);
    d.ui.monitor.title = "Preview original audio on a separate device from this position";
  }
  $("gear").onclick = open;
  $("gear-close").onclick = () => panel.close();
  $("cue-refresh").onclick = refresh;
  $("stop-preview").onclick = () => stop();
  select.onchange = () => stop();
  volume.oninput = () => {
    $("cue-value").textContent = volume.value+"%";
    if (active?.level) active.level.gain.setTargetAtTime(volume.valueAsNumber/100,active.context.currentTime,0.008);
  };
  media?.addEventListener("devicechange",()=>{
    stop();
    select.value = "";
    refresh();
  });
  return {stop,render};
}
