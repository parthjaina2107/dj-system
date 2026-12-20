"use strict";

function stereoBlock(left,right,start,count,bits,gain) {
  const pcm = bits===16 ? new Int16Array(count*2) : new Uint8Array(count*6);
  const scale = bits===16 ? 32767 : 8388607;
  let at = 0;
  for (let i=start;i<start+count;i++) {
    for (let channel=0;channel<2;channel++) {
      const sample = Math.round((channel ? right[i] : left[i])*gain*scale);
      if (bits===16) pcm[at++]=sample;
      else {
        pcm[at++]=sample;
        pcm[at++]=sample>>8;
        pcm[at++]=sample>>16;
      }
    }
  }
  return pcm;
}

const exportRate=44100;
const exportLimit=3600;

// Replay a shared handoff on a local clock. Start a ramp crossing the window
// boundary at its interpolated value, even when the previous event is far away.
function windowParam(param,origin) {
  let time=0, value=0;
  return {
    cancelScheduledValues() {}, // fresh AudioParams
    setValueAtTime(v,t) {
      param.setValueAtTime(v,Math.max(0,t-origin));
      time=t;
      value=v;
    },
    linearRampToValueAtTime(v,t) {
      if (t<=origin) param.setValueAtTime(v,0);
      else {
        if (time<origin) param.setValueAtTime(value+(v-value)*(origin-time)/(t-time),0);
        param.linearRampToValueAtTime(v,t-origin);
      }
      time=t;
      value=v;
    }
  };
}

async function renderWindow(events,first,last) {
  // Warm the low shelf before the first exported frame.
  const warm=Math.min(first,8192);
  const origin=(first-warm)/exportRate;
  const offline=new OfflineAudioContext(2,last-first+warm,exportRate);
  for (const e of events) {
    if (e.end<=origin || e.start>=last/exportRate) continue;
    const source=offline.createBufferSource(), low=offline.createBiquadFilter(), amp=offline.createGain();
    source.buffer=e.track.audio.buffer;
    source.playbackRate.value=e.rate;
    low.type="lowshelf";
    low.frequency.value=220;
    source.connect(amp).connect(low).connect(offline.destination);
    automateHandoff(windowParam(amp.gain,origin),windowParam(low.gain,origin),0,e,e.nextMix,e.start,e.end,0);
    source.start(Math.max(0,e.start-origin),e.offset+Math.max(0,origin-e.start)*e.rate);
    source.stop(e.end-origin);
  }
  const audio=await offline.startRendering();
  return [0,1].map(c=>audio.getChannelData(c).subarray(warm));
}

// Overlap adjacent renders briefly to smooth sub-sample differences when
// restarting resampled sources. Every output frame is emitted exactly once.
async function* queueWindows(events,frames,signal,stride=128*10336) {
  let tails;
  for (let first=0;first<frames;first+=stride) {
    signal.throwIfAborted();
    const end=Math.min(frames,first+stride);
    const channels=await renderWindow(events,first,Math.min(frames,end+2048));
    signal.throwIfAborted();
    if (tails) for (let c=0;c<2;c++) {
      const tail=tails[c], samples=channels[c];
      for (let i=0;i<tail.length;i++) samples[i]=tail[i]+(samples[i]-tail[i])*i/tail.length;
    }
    tails=channels.map(ch=>ch.slice(end-first));
    yield channels.map(ch=>ch.subarray(0,end-first));
  }
}

async function renderQueueWav(plan,bits,send,signal,progress) {
  const frames=Math.round(exportRate*plan.duration);
  if (!plan.queue || plan.audition || plan.duration>exportLimit || !Number.isInteger(frames) || frames<1)
    throw Error("Choose a queue up to 60 minutes.");
  // Scan first so one peak correction applies across the entire recording.
  let peak=0, checked=0;
  for await (const [left,right] of queueWindows(plan.events,frames,signal)) {
    for (let i=0;i<left.length;i++) peak=Math.max(peak,Math.abs(left[i]),Math.abs(right[i]));
    checked+=left.length;
    progress("Checking peaks",40*checked/frames);
  }
  signal.throwIfAborted();
  if (!Number.isFinite(peak)) throw Error("Invalid audio levels.");
  const gain=Math.min(1,0.97/peak);
  const marks=plan.events.slice(1).map(e=>Math.round(exportRate*e.start));
  if (!await send("start",{bits,frames,marks})) throw Error("Cannot create WAV in Music/DJ System.");
  try {
    let written=0;
    for await (const [left,right] of queueWindows(plan.events,frames,signal)) {
      for(let i=0;i<left.length;i+=32768) {
        signal.throwIfAborted();
        const count=Math.min(32768,left.length-i);
        const block=stereoBlock(left,right,i,count,bits,gain);
        if (!await send("pcm",block)) throw Error("Could not write audio. Check free disk space.");
        written+=count;
        progress("Writing WAV",40+59*written/frames);
      }
    }
    signal.throwIfAborted();
    progress("Finishing",99,true);
    const name=await send("finish");
    if (!name) throw Error("Could not finish WAV. Check free disk space.");
    return name;
  } catch (err) { await send("cancel"); throw err; }
}

function installQueueExport(dialog,currentPlan) {
  const $=id=>document.getElementById(id);
  const api=window.musicSources?.renderQueue, group=$("queue-export"), bits=$("export-bits");
  const panel=$("render-panel"), bar=$("render-progress"), status=$("render-status");
  const cancel=$("cancel-render"), show=$("show-render"), done=$("dismiss-render");
  const plays=$("export-plays");
  let controller, exportPlan;
  let sourcePlan;
  function update(plan) {
    group.hidden=!api || !plan?.queue;
    if (sourcePlan!==plan) plays.value="1";
    sourcePlan=plan;
    exportPlan=null;
    if (group.hidden) return;
    exportPlan=queueForExport(plan,Number(plays.value),Number($("queue-length").value),Number($("queue-blend").value));
    const seconds=Math.round(exportPlan.duration);
    const time=Math.floor(seconds/60)+":"+String(seconds%60).padStart(2,"0");
    const size=exportPlan.duration*exportRate*Number(bits.value)/4/1024/1024;
    const over=exportPlan.duration>exportLimit;
    $("export-wav").disabled=over;
    $("export-size").textContent=time+" · "+(over ? "Over 60 min. Shorten the queue or reduce plays." :
      exportPlan.events.length+" tracks · 44.1 kHz · "+size.toFixed(1)+" MiB");
  }
  plays.onchange=bits.onchange=()=>update(currentPlan());
  cancel.onclick=()=>{
    controller?.abort();
    cancel.disabled=true;
    status.textContent="Cancelling…";
  };
  done.onclick=()=>{
    panel.hidden=true;
    $("planner-body").inert=false;
    $("export-wav").focus();
  };
  dialog.addEventListener("cancel",event=>{
    if (panel.hidden) return;
    event.preventDefault();
    if (controller) cancel.click();
    else done.click();
  });
  show.onclick=()=>api("show");
  $("export-wav").onclick=async()=>{
    const plan=exportPlan;
    if (!plan?.queue || !api || controller) return;
    controller=new AbortController();
    $("planner-body").inert=true;
    panel.hidden=cancel.hidden=cancel.disabled=false;
    show.hidden=done.hidden=true;
    cancel.focus();
    const progress=(phase,n,final=false)=>{
      if (controller.signal.aborted) return;
      bar.value=n;
      status.textContent=phase+" · "+Math.floor(n)+"%";
      cancel.disabled=final;
    };
    progress("Mixing",0);
    try {
      const filename=await renderQueueWav(plan,Number(bits.value),api,controller.signal,progress);
      bar.value=100;
      status.textContent="Saved to Recordings · "+filename;
      show.hidden=false;
    } catch (err) {
      status.textContent=controller.signal.aborted ? "Export cancelled." : err.message;
    } finally {
      controller=null;
      cancel.hidden=true;
      done.hidden=false;
      done.focus();
    }
  };
  return {update};
}

if (typeof module!=="undefined") module.exports={stereoBlock,windowParam};
