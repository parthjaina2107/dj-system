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

async function renderQueueWav(plan,bits,send,signal,progress) {
  const rate=44100, frames=Math.round(rate*plan.duration);
  if (!plan.queue || plan.audition || plan.duration>900 || frames<1) throw Error("Choose a queue up to 15 minutes.");
  const offline=new OfflineAudioContext(2,frames,rate);
  const sources=[];
  for (const e of plan.events) {
    const source=offline.createBufferSource(), low=offline.createBiquadFilter(), amp=offline.createGain();
    source.buffer=e.track.audio.buffer;
    source.playbackRate.value=e.rate;
    low.type="lowshelf";
    low.frequency.value=220;
    source.connect(amp).connect(low).connect(offline.destination);
    automateHandoff(amp.gain,low.gain,0,e,e.nextMix,e.start,e.end,0);
    source.start(e.start,e.offset);
    source.stop(e.end);
    sources.push(source);
  }
  const stop=()=>sources.forEach(s=>s.disconnect());
  signal.addEventListener("abort",stop,{once:true});
  const timer=setInterval(()=>progress("Mixing",60*offline.currentTime/plan.duration),100);
  let audio;
  try { audio=await offline.startRendering(); }
  finally { clearInterval(timer); signal.removeEventListener("abort",stop); }
  signal.throwIfAborted();
  const left=audio.getChannelData(0), right=audio.getChannelData(1);
  // Apply one attenuation to the whole mix so loud overlaps cannot clip.
  let peak=0;
  for (let i=0;i<frames;i++) {
    peak=Math.max(peak,Math.abs(left[i]),Math.abs(right[i]));
    if (i%2097152===0) {
      progress("Checking peaks",60+10*i/frames);
      await new Promise(resolve=>setTimeout(resolve,0));
      signal.throwIfAborted();
    }
  }
  if (!Number.isFinite(peak)) throw Error("Invalid audio levels.");
  const gain=Math.min(1,0.97/peak);
  const marks=plan.events.slice(1).map(e=>Math.round(rate*e.start));
  if (!await send("start",{bits,frames,marks})) throw Error("Cannot create WAV in Music/DJ System.");
  try {
    for(let i=0;i<frames;i+=32768) {
      signal.throwIfAborted();
      const block=stereoBlock(left,right,i,Math.min(32768,frames-i),bits,gain);
      if (!await send("pcm",block)) throw Error("Could not write audio. Check free disk space.");
      progress("Writing WAV",70+29*(i+block.byteLength/(bits/4))/frames);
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
  let controller;
  function update(plan) {
    group.hidden=!api || !plan?.queue;
    if (group.hidden) return;
    const size=plan.duration*44100*Number(bits.value)/4/1024/1024;
    $("export-wav").disabled=plan.duration>900;
    $("export-size").textContent=plan.duration>900 ? "Shorten the queue to export" : "44.1 kHz · "+size.toFixed(1)+" MiB";
  }
  bits.onchange=()=>update(currentPlan());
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
    const plan=currentPlan();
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

if (typeof module!=="undefined") module.exports={stereoBlock};
