"use strict";

function installTakeEditor({el, dialog, api, range, setRange, blocked, getAudio}) {
  const canvas = el("wave"), ctx = canvas.getContext("2d");
  const {width:w,height:h} = canvas;
  const play = el("head"), tail = el("tail"), zoom = el("zoom");
  let take, view, peaks, drag, task, cursor, valid, request = 0;
  const x = frame => w*(frame-view.start)/(view.end-view.start);
  const frame = event => {
    const rect = canvas.getBoundingClientRect();
    const fraction = Math.max(0,Math.min(1,(event.clientX-rect.left)/rect.width));
    return Math.round(view.start+fraction*(view.end-view.start));
  };
  function draw() {
    const {start,end} = range();
    ctx.clearRect(0,0,w,h);
    if (valid) {
      ctx.fillStyle = "#745bda66";
      ctx.fillRect(x(start),0,x(end)-x(start),h);
    }
    if (peaks) {
      const step = w/peaks.length;
      for (let i=0; i<peaks.length; i++) {
        const height = Math.max(2,peaks[i]*(h-14));
        ctx.fillStyle = valid && i*step>=x(start) && i*step<x(end) ? "#a4f5eb" : "#7976a8";
        ctx.fillRect(i*step,(h-height)/2,Math.max(1,step-0.6),height);
      }
    }
    ctx.fillStyle = "#ffbb80";
    for (const mark of take.marks) {
      ctx.fillRect(x(mark)-1,0,2,h);
      ctx.fillRect(x(mark)-5,0,10,8);
    }
    if (valid) {
      ctx.fillStyle = "#fff";
      for (const f of [start,end]) ctx.fillRect(x(f)-2,0,4,h);
    }
    if (cursor!=null) {
      ctx.fillStyle = "#ff709b";
      ctx.fillRect(x(cursor)-2,0,4,h);
    }
  }
  function stop() {
    const old = task;
    task = cursor = null;
    if (old?.source) {
      cancelAnimationFrame(old.animation);
      const now = old.source.context.currentTime;
      old.gain.cancelAndHoldAtTime(now);
      old.gain.linearRampToValueAtTime(0,now+0.008);
      old.source.stop(now+0.01);
    }
    play.textContent = "▶ Start";
    tail.textContent = "▶ End";
    if (take && dialog.open) draw();
  }
  function update(ok) {
    valid = ok;
    stop();
    play.disabled = tail.disabled = !valid || blocked();
    zoom.disabled = !valid;
    el("full").disabled = view.start===0 && view.end===take.frames;
    el("hint").textContent = blocked() ? "Pause decks and stop recording or processing to preview." :
      "Drag to select · Click to trim the nearest edge · Preview up to 10 s on master output";
  }
  async function focus(selection) {
    const token = ++request;
    view = selection;
    drag = peaks = null;
    canvas.dataset.ready = "false";
    el("scale").textContent = (view.start/take.rate).toFixed(3)+" – "+(view.end/take.rate).toFixed(3)+" s";
    el("full").disabled = view.start===0 && view.end===take.frames;
    stop();
    const data = await api("peaks",view).catch(()=>null);
    if (request!==token) return;
    peaks = data;
    canvas.dataset.ready = String(!!data);
    if (!data) el("hint").textContent = "Waveform unavailable. Check the original WAV.";
    draw();
  }
  const full = () => focus({name:take.name,start:0,end:take.frames});
  zoom.onclick = () => focus(range());
  el("full").onclick = full;
  el("reset").onclick = () => { setRange(0,take.frames); full(); };
  canvas.onpointerdown = e => {
    if (!e.isPrimary || e.button!==0) return;
    canvas.setPointerCapture(e.pointerId);
    drag = {id:e.pointerId,from:frame(e)};
    stop();
  };
  canvas.onpointermove = e => {
    if (drag?.id!==e.pointerId) return;
    const f = frame(e);
    if (f!==drag.from) setRange(Math.min(f,drag.from),Math.max(f,drag.from));
  };
  canvas.onpointerup = e => {
    if (drag?.id!==e.pointerId) return;
    const f = frame(e), {start,end} = range();
    if (f!==drag.from) setRange(Math.min(f,drag.from),Math.max(f,drag.from));
    else if (valid && f<(start+end)/2) setRange(f,end);
    else if (valid) setRange(start,f);
    drag = null;
  };
  canvas.onlostpointercapture = () => { drag = null; };

  async function listen(button) {
    const toggle = task?.button===button;
    stop();
    if (toggle || blocked() || !valid) return;
    const current = task = {button};
    const selection = range();
    const length = 10*take.rate;
    if (button===play) selection.end = Math.min(selection.end,selection.start+length);
    else selection.start = Math.max(selection.start,selection.end-length);
    button.textContent = "Cancel";
    try {
      const {context,master} = getAudio();
      await context.resume();
      if (task!==current) return;
      const data = await api("preview",selection);
      if (task!==current) return;
      if (!data) throw Error();
      const buffer = await context.decodeAudioData(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength));
      if (task!==current) return;
      if (!dialog.open || blocked()) return stop();
      const source = context.createBufferSource(), level = context.createGain();
      source.buffer = buffer;
      source.connect(level).connect(master);
      const t = context.currentTime, fade = Math.min(0.008,buffer.duration/3);
      const gain = level.gain;
      gain.setValueAtTime(0,t);
      gain.linearRampToValueAtTime(0.45,t+fade);
      gain.setValueAtTime(0.45,t+buffer.duration-fade);
      gain.linearRampToValueAtTime(0,t+buffer.duration);
      Object.assign(current,{source,gain});
      source.onended = () => {
        source.disconnect();
        level.disconnect();
        if (task===current) { current.source = null; stop(); }
      };
      button.textContent = "■ Stop";
      source.start(t);
      function tick() {
        if (task!==current) return;
        if (blocked() || !dialog.open) return stop();
        cursor = selection.start+(context.currentTime-t)*take.rate;
        draw();
        current.animation = requestAnimationFrame(tick);
      }
      tick();
    } catch {
      if (task!==current) return;
      stop();
      el("hint").textContent = "Preview unavailable. Try a longer selection or check the WAV.";
    }
  }
  play.onclick = () => listen(play);
  tail.onclick = () => listen(tail);
  dialog.addEventListener("close",()=>{
    // A queued close from the previous session may arrive after showModal().
    if (dialog.open) return;
    request++;
    stop();
  });
  return {select(item) { take = item; valid = true; full(); },update,stop};
}
