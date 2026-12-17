"use strict";

function beatWindow(position, origin, bpm, beats, duration) {
  if (!(bpm > 0 && beats > 0 && position >= 0 && position < duration)) return null;
  const beat = 60 / bpm;
  const size = beat * beats;
  const step = Math.min(beat, size);
  const start = origin + Math.floor((position-origin)/step + 1e-9)*step;
  if (start < -1e-7 || start + size > duration + 1e-7) return null;
  return {start:Math.max(0,start), end:Math.min(duration,start+size)};
}

function wrapBeat(position, region) {
  if (!region || position < region.end) return position;
  return region.start + (position-region.start) % (region.end-region.start);
}

if (typeof module !== "undefined") module.exports = {beatWindow,wrapBeat};

function createPads(deck, clock, format) {
  const {ui} = deck;
  const pads = [...ui.hotCues.querySelectorAll("button")];
  let region, held;
  const tell = message => { ui.padStatus.textContent = message; };
  function display() {
    pads.forEach((pad,i) => {
      const cue = deck.track?.hotCues?.[i];
      pad.dataset.set = cue != null;
      pad.textContent = cue == null ? "+ " + (i+1) : format(cue);
      pad.title = cue == null ? "Store hot cue " + (i+1) : "Jump to cue " + (i+1) + " · Shift-click to clear";
    });
    ui.beatLoop.setAttribute("aria-pressed", !!region && !region.roll);
    ui.roll.setAttribute("aria-pressed", !!region?.roll);
    ui.padBadge.textContent = region ? (region.roll ? "Roll " : "Loop ") + ui.beatSize.value : "Live";
    ui.liveControls.disabled = !deck.track;
  }
  pads.forEach((pad,i) => pad.onclick = e => {
    if (!deck.track) return;
    const cues = deck.track.hotCues ??= [null,null,null,null];
    if (e.shiftKey || ui.clearPad.checked) {
      cues[i] = null;
      ui.clearPad.checked = false;
      tell("Cleared cue " + (i+1));
    } else if (cues[i] == null) {
      const position = deck.positionAt(clock());
      if (position >= deck.duration) return tell("Seek before the end to set a cue.");
      cues[i] = position;
      tell("Stored cue " + (i+1));
    } else {
      deck.seek(cues[i]);
      tell("Cue " + (i+1) + " · " + format(cues[i]));
    }
    display();
  });
  function configure(node) {
    node.loopStart = region?.start ?? 0;
    node.loopEnd = region?.end ?? 0;
    node.loop = Boolean(region || deck.loop);
  }
  function rebase(now) {
    if (!region?.roll) return;
    region.slip += Math.max(0,now-region.since)*deck.rate;
    region.since = Math.max(region.since,now);
  }
  function exit(resume=false) {
    if (!region) return;
    const now = clock();
    const old = region;
    rebase(now);
    const at = deck.positionAt(now);
    region = held = null;
    if (deck.voice) {
      deck.position = at;
      deck.startedAt = Math.max(now,deck.startedAt);
      deck.voice.sources.forEach(configure);
      if (resume && old.roll) {
        const target = old.slip + 0.025 * deck.rate;
        if (!deck.loop && target >= deck.duration) {
          deck.pause(now);
          deck.seek(deck.duration);
        } else deck.seek(target % deck.duration);
      }
    }
    tell("Tap to store or jump. Hold Roll while playing.");
    display();
  }
  function enter(roll) {
    if (!deck.voice) return tell("Play this deck first.");
    if (!deck.bpm) return tell("Set BPM under EQ & tempo.");
    const now = clock();
    const at = deck.positionAt(now);
    const window = beatWindow(at,deck.beatOrigin,deck.bpm,Number(ui.beatSize.value),deck.duration);
    if (!window) return tell("Choose a shorter loop or move away from the edge.");
    region = {...window,roll,slip:at,since:Math.max(deck.startedAt,now)};
    deck.voice.sources.forEach(configure);
    tell((roll ? "Rolling" : "Looping") + " · " + format(window.start) + " – " + format(window.end));
    display();
  }
  ui.beatLoop.onclick = () => region ? exit(true) : enter(false);
  ui.beatSize.onchange = () => {
    if (!region) return;
    const repeat = !region.roll;
    exit(true);
    if (repeat) enter(false);
  };
  function hold(id) {
    if (held != null) return;
    exit();
    enter(true);
    if (region) held = id;
  }
  function release(id) {
    if (id != null && held === id) exit(true);
  }
  ui.roll.onpointerdown = e => {
    if (e.button !== 0) return;
    ui.roll.setPointerCapture(e.pointerId);
    hold(e.pointerId);
  };
  ui.roll.onpointerup = ui.roll.onpointercancel = ui.roll.onlostpointercapture = e => release(e.pointerId);
  ui.roll.onkeydown = e => {
    if (["Space","Enter"].includes(e.code)) {
      e.preventDefault();
      if (!e.repeat) hold(e.code);
    }
  };
  ui.roll.onkeyup = e => release(e.code);
  ui.roll.onblur = () => release(held);
  window.addEventListener("blur", () => release(held));
  ui.livePanel.addEventListener("toggle", () => { if (!ui.livePanel.open) release(held); });
  return { exit, rebase, configure, display, position: value => wrapBeat(value,region),
    reset() {
      exit();
      ui.clearPad.checked = false;
      tell("Tap to store or jump. Hold Roll while playing.");
      display();
    }
  };
}
