"use strict";

// ID3v2.3/2.4 APIC, restricted to bounded JPEG and PNG payloads.
function albumPicture(data) {
  const bytes = new Uint8Array(data);
  const tag = i => String.fromCharCode(...bytes.subarray(i, i + 4));
  if (bytes.length < 10 || !tag(0).startsWith("ID3") || ![3, 4].includes(bytes[3]) || bytes[5] & 0xc0) return;
  const size = (at, base) => bytes.subarray(at, at + 4).reduce((n, b) => n * base + b, 0);
  const end = Math.min(10 + size(6, 128), bytes.length, 12 * 1024 * 1024);
  for (let i = 10, next; i + 10 <= end; i = next) {
    const id = tag(i);
    if (!/^[A-Z0-9]{4}$/.test(id)) return;
    next = i + 10 + size(i + 4, bytes[3] === 4 ? 128 : 256);
    if (next > end) return;
    if (id !== "APIC" || bytes[i + 9]) continue;
    const frame = bytes.subarray(i + 10, next);
    const mimeEnd = frame.indexOf(0, 1);
    if (mimeEnd < 2 || ![0, 3].includes(frame[mimeEnd + 1])) continue;
    const step = [1, 2].includes(frame[0]) ? 2 : 1;
    let p = mimeEnd + 2;
    while (p < frame.length && (frame[p] || (step === 2 && frame[p + 1]))) p += step;
    p += step;
    const header = tag(i + 10 + p);
    const type = header.startsWith("\xff\xd8\xff") ? "image/jpeg" : header === "\x89PNG" ? "image/png" : null;
    if (type && p + 4 <= frame.length) return new Blob([frame.subarray(p)], { type });
  }
}

function setCover(element, track) {
  element.style.backgroundImage = track?.art ? 'url("' + track.art + '")' : "";
}

if (typeof module !== "undefined") module.exports = { albumPicture };

// At 33 1/3 RPM one complete turn corresponds to 1.8 seconds of audio.
function scratchSlice(context, deck, from, to, speed) {
  const {buffer,stems} = deck.track;
  const rate = buffer.sampleRate;
  const reverse = to < from;
  const end = Math.min(buffer.length, Math.round(to*rate));
  const frames = Math.min(Math.round(rate*0.06*speed),reverse ? buffer.length-end : end);
  if (frames < 2) return null;
  const slice = context.createBuffer(buffer.numberOfChannels,frames,rate);
  const solo = stems && Object.values(deck.stemControls).some(c=>c.solo);
  const parts = stems ? Object.entries(stems).map(([key,audio])=>[audio,stemGain(deck.stemControls[key],solo)]) : [[buffer,1]];
  for (let channel=0;channel<buffer.numberOfChannels;channel++) {
    const out = slice.getChannelData(channel);
    for (const [audio,gain] of parts) {
      if (!gain) continue;
      const data = audio.getChannelData(channel);
      for (let i=0;i<frames;i++) out[i] += gain*data[reverse ? end+frames-1-i : end-frames+i];
    }
  }
  return slice;
}

function createTurntable(deck) {
  const { platter, vinyl, emptyAction } = deck.ui;
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const turn = Math.PI * 2;
  let gesture;

  function fadeSlice(state) {
    const current = state?.slice;
    if (!current) return;
    const now = current.source.context.currentTime;
    current.gain.cancelAndHoldAtTime(now);
    current.gain.linearRampToValueAtTime(0,now+0.006);
    current.source.stop(now+0.007);
    state.slice = null;
  }

  function cancel() {
    if (!gesture) return;
    fadeSlice(gesture);
    if (gesture.muted && deck.voice===gesture.muted) {
      const gain = deck.voice.envelope.gain;
      gain.cancelAndHoldAtTime(deck.channel.low.context.currentTime);
      gain.linearRampToValueAtTime(1,deck.channel.low.context.currentTime+0.008);
    }
    gesture = null;
    deck.previewPosition = null;
    deck.renderPosition();
  }

  function scratch(state, time) {
    if (!state.scratch || state.position===state.from || time-state.time < 7) return;
    const context = deck.channel.low.context;
    const now = context.currentTime;
    const speed = Math.max(0.2,Math.min(4,Math.abs(state.position-state.from)*1000/(time-state.time)));
    const buffer = scratchSlice(context,deck,state.from,state.position,speed);
    state.time = time;
    state.from = state.position;
    if (!buffer) return;
    if (deck.voice && !state.muted) {
      state.muted = deck.voice;
      const param = deck.voice.envelope.gain;
      param.cancelAndHoldAtTime(now);
      param.linearRampToValueAtTime(0,now+0.006);
    }
    fadeSlice(state);
    const source = context.createBufferSource();
    const level = context.createGain();
    const length = buffer.duration/speed;
    source.buffer = buffer;
    source.playbackRate.value = speed;
    source.connect(level).connect(deck.channel.low);
    level.gain.setValueAtTime(0,now);
    level.gain.linearRampToValueAtTime(0.85,now+Math.min(0.006,length/3));
    level.gain.setValueAtTime(0.85,now+length*0.66);
    level.gain.linearRampToValueAtTime(0,now+length);
    state.slice = {source,gain:level.gain};
    source.onended = () => {
      source.disconnect();
      level.disconnect();
      if (state.slice?.source===source) state.slice=null;
    };
    source.start(now);
  }

  function reset() {
    fadeSlice(gesture);
    gesture = null;
    const loaded = Boolean(deck.track);
    platter.setAttribute("role", loaded ? "slider" : "button");
    platter.setAttribute("aria-label", loaded ? "Jog Deck " + deck.letter : "Select record for Deck " + deck.letter);
    platter.title = loaded ? "Turn to seek, or use the arrow keys" : "Choose music";
    platter.setAttribute("aria-disabled", "false");
    if (loaded) {
      platter.setAttribute("aria-valuemin", "0");
      platter.setAttribute("aria-valuemax", String(deck.duration));
    } else {
      for (const key of ["min", "max", "now", "text"]) platter.removeAttribute("aria-value" + key);
    }
  }

  function render(position) {
    const degrees = motion.matches && !gesture ? 0 : position * 200;
    vinyl.style.transform = "rotate(" + degrees + "deg)";
    if (!deck.track) return;
    const value = String(Math.min(deck.duration, Number(position.toFixed(1))));
    if (platter.getAttribute("aria-valuenow") !== value) {
      platter.setAttribute("aria-valuenow", value);
      platter.setAttribute("aria-valuetext", value + " seconds");
    }
  }

  function angle(event) {
    const rect = platter.getBoundingClientRect();
    return Math.atan2(event.clientY - rect.top - rect.height / 2, event.clientX - rect.left - rect.width / 2);
  }

  platter.addEventListener("click", () => {
    if (!deck.track) emptyAction.click();
  });
  platter.addEventListener("pointerdown", event => {
    if (!deck.track || event.button !== 0 || gesture) return;
    platter.setPointerCapture(event.pointerId);
    const position = Number(deck.ui.seek.value);
    gesture = {id:event.pointerId,angle:angle(event),position,moved:false,
      scratch:deck.ui.scratch.checked,from:position,time:event.timeStamp};
    if (gesture.scratch) deck.channel.low.context.resume().catch(()=>{});
  });
  platter.addEventListener("pointermove", event => {
    if (gesture?.id !== event.pointerId) return;
    const next = angle(event);
    const delta = next - gesture.angle;
    gesture.angle = next;
    if (!delta) return;
    // Unwrap across the -π/π boundary without jumping a full turn.
    const distance = Math.atan2(Math.sin(delta), Math.cos(delta)) / turn;
    gesture.position = Math.max(0, Math.min(deck.duration, gesture.position + distance * 1.8));
    gesture.moved = true;
    scratch(gesture,event.timeStamp);
    deck.previewPosition = gesture.position;
    deck.ui.seek.value = gesture.position;
    deck.renderPosition();
  });
  platter.addEventListener("pointerup", event => {
    if (gesture?.id !== event.pointerId) return;
    const { moved, position } = gesture;
    fadeSlice(gesture);
    gesture = null;
    if (moved) deck.seek(position);
  });
  platter.addEventListener("lostpointercapture", event => {
    if (gesture?.id !== event.pointerId) return;
    cancel();
  });
  window.addEventListener("blur",cancel);
  platter.addEventListener("pointercancel",cancel);
  platter.addEventListener("keydown", event => {
    if (!deck.track) {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        emptyAction.click();
      }
      return;
    }
    const position = Number(deck.ui.seek.value);
    const step = event.shiftKey ? 5 : 0.1;
    const targets = { ArrowRight: position + step, ArrowUp: position + step,
      ArrowLeft: position - step, ArrowDown: position - step, Home: 0, End: deck.duration };
    if (!Object.hasOwn(targets, event.key)) return;
    event.preventDefault();
    deck.seek(Math.max(0, Math.min(deck.duration, targets[event.key])));
  });
  motion.addEventListener("change", () => deck.renderPosition());
  return { reset, render, cancel };
}

function createLibrary(decks, picker) {
  const target = () => decks.find(deck => !deck.track) || decks[0];
  const form = document.querySelector("#library-search");
  form.addEventListener("submit", event => {
    event.preventDefault();
    const term = form.querySelector("input").value.trim();
    if (term) picker.browse(target(), term);
  });
  for (const button of document.querySelectorAll(".library [data-search]")) {
    button.addEventListener("click", () => picker.browse(target(), button.dataset.search));
  }
  document.querySelector("#library-files").addEventListener("click", () => picker.openFiles(target(), false));
  document.querySelector("#library-spotify").addEventListener("click", () => picker.openFiles(target(), true));
  const covers = { A: "portrait", B: "night", C: "sunset" };
  const rows = decks.map(deck => {
    const row = document.createElement("button");
    row.innerHTML = '<i class="cover"></i><span></span><i class="transport-icon"></i>';
    row.firstElementChild.classList.add(covers[deck.letter]);
    row.addEventListener("click", () => deck.ui.play.click());
    document.querySelector("#session-tracks").append(row);
    return row;
  });
  function refresh() {
    const loaded = decks.filter(deck => deck.track);
    const playing = loaded.filter(deck => deck.audible);
    document.querySelector("#library-empty").hidden = Boolean(loaded.length);
    decks.forEach((deck, index) => {
      const row = rows[index];
      row.hidden = !deck.track;
      setCover(row.firstElementChild, deck.track);
      if (!deck.track) return;
      row.dataset.playing = deck.audible;
      row.querySelector("span").textContent = deck.letter + " · " + deck.track.title;
      row.title = (deck.audible ? "Pause " : "Play ") + deck.track.title + " on Deck " + deck.letter;
      row.setAttribute("aria-label", row.title);
    });
    const first = playing[0] || loaded[0];
    setCover(document.querySelector("#now-cover"), first?.track);
    document.querySelector("#now-cover").className = "cover " + covers[first?.letter || "A"];
    const heading = document.querySelector("#master-heading");
    heading.textContent = playing.length > 1 ? playing.length + " decks playing" : first?.track.title || "Your mix";
    heading.title = heading.textContent;
  }
  return { refresh };
}
