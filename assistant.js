"use strict";

function installAssistant({waveformPeaks,analysisSamples, decks, context, busy, play, stop, drop}) {
  const $ = id => document.getElementById(id);
  const dialog = $("planner"), note = $("plan-note"), request = $("request");
  const inputs = $("plan-inputs"), output = $("plan-output");
  const exporter = installQueueExport(dialog,()=>prepared);
  const tags = new WeakMap();
  const extras = [];
  const history = [];
  let listening = false, activePreview, previewTimer;
  function remember() {
    if (history.length>=30) history.shift();
    history.push(order.slice());
  }
  function showPreview(clip,elapsed) {
    const e=clip.events[clip.focus ?? 0], slider=$("cue-slider"), line=$("cue-playhead");
    const incoming=clip.events[1];
    if (incoming) drawFade(chart,incoming.mix.curve,(elapsed-incoming.start)/incoming.mix.overlap);
    const position=e.offset+(elapsed-e.start)*e.rate;
    const fraction=(position-Number(slider.min))/(Number(slider.max)-Number(slider.min));
    line.hidden=elapsed<e.start || elapsed>=e.end || fraction<0 || fraction>1;
    if (!line.hidden) line.style.left=(100*fraction)+"%";
  }
  function finishListening() {
    if (listening==="cue") {
      clearInterval(previewTimer);
      $("cue-playhead").hidden=true;
      $("draft-status").hidden=true;
      drawFade(chart,curve.value || "power");
      activePreview.textContent=activePreview.dataset.idle;
      activePreview.disabled=false;
      activePreview.setAttribute("aria-pressed","false");
      activePreview=null;
      $("cue-listen").textContent=$("point-end").getAttribute("aria-pressed")==="true" ? "Hear end" : "Hear cue";
      $("cue-listen").disabled=false;
      for (const child of $("timing-form").children) child.inert=false;
      for (const b of document.querySelectorAll(".cue-tools button")) b.inert=false;
    }
    listening = false;
    $("planner-body").inert = false;
    $("listening").hidden = true;
  }
  async function listen(index) {
    if (listening || busy() || loading || !prepared?.queue) return;
    if (decks.some(d=>d.voice)) {
      note.textContent = "Pause the decks before listening to a transition.";
      return;
    }
    const clip = auditionQueue(livePlan,index);
    listening = true;
    $("planner-body").inert = true;
    $("listening").hidden = false;
    $("listen-title").textContent = clip.events.map(e=>e.track.title).join(" → ");
    $("stop-listening").disabled = true;
    try {
      await play(clip);
      $("stop-listening").disabled = false;
      $("stop-listening").focus({preventScroll:true});
    } catch (err) {
      finishListening();
      note.textContent = err.message;
    }
  }
  $("stop-listening").onclick = stop;
  dialog.oncancel = event => {
    if (loading && $("planner-body").inert) event.preventDefault();
    if (listening) { event.preventDefault(); $("stop-listening").click(); }
  };
  $("suggest-order").onclick = () => {
    if (!prepared?.queue) return;
    const result = suggestQueue(prepared,Number($("queue-length").value),Number($("queue-blend").value));
    if (result===prepared) {
      $("queue-score").textContent = "No better order found";
      return;
    }
    remember();
    order = result.events.map(e=>e.track);
    preview();
  };
  $("undo-order").onclick = () => {
    if (!history.length) return;
    order = history.pop();
    preview();
  };
  let queueMode = false, order = [], prepared, livePlan, loading = false;
  const duration = seconds => Math.floor(seconds/60) + ":" + String(Math.floor(seconds%60)).padStart(2,"0");
  function updateLive() {
    if (!prepared?.queue) return;
    const plays = Number($("live-plays").value);
    livePlan = queueForPlays(prepared,plays,Number($("queue-length").value),Number($("queue-blend").value));
    const back = livePlan.events[order.length];
    $("live-options").hidden = false;
    $("listen-return").hidden = !back;
    const detail = $("return-detail");
    detail.textContent = back ? "Return · " + mixLabel(back.mix) : "Stop after the last track";
    detail.title = back ? order.at(-1).title + " → " + order[0].title : "";
    note.textContent = duration(livePlan.duration) + " · " + livePlan.events.length + " tracks · " +
      (plays===1 ? "Play once" : plays + " live plays");
    $("run-plan").textContent = plays===1 ? "Start queue" : "Start queue ×" + plays;
  }
  $("live-plays").onchange = updateLive;
  $("listen-return").onclick = ()=>listen(order.length);
  function invalidate() {
    livePlan = null;
    $("live-plays").value = "1";
    $("live-options").hidden = true;
    exporter.update(null);
    $("save-queue").disabled = true;
    $("queue-message").textContent = "";
    history.length = 0;
    order = [];
    $("listen-help").hidden = $("queue-tools").hidden = true;
    $("run-plan").textContent = "Start performance";
    prepared = null;
    output.replaceChildren();
    $("run-plan").disabled = true;
    note.textContent = "Build a preview before starting.";
  }
  function button(label, title, action) {
    const el = document.createElement("button");
    el.textContent = label;
    el.title = title;
    el.onclick = action;
    return el;
  }
  function sources() {
    return decks.filter(d => d.track).map(d => ({
      audio:d.track, letter:d.letter, bpm:d.bpm, offset:d.beatOrigin, cued:d.hasCue,
      key:d.musicalKey, uncertain:!d.manualBpm && d.track.beat?.uncertain
    })).concat(extras).map(t => ({...t, title:t.audio.title, stems:t.audio.stems,
      duration:t.audio.buffer.duration, ...tags.get(t.audio)}));
  }
  function renderInputs() {
    inputs.replaceChildren();
    for (const t of sources()) {
      const row = document.createElement("div");
      const title = document.createElement("span");
      title.textContent = (t.letter || "+") + " · " + t.title;
      title.title = title.textContent;
      const genre = document.createElement("input");
      genre.placeholder = "Genre";
      genre.setAttribute("aria-label","Genre for " + t.title);
      genre.setAttribute("list","styles");
      genre.value = t.genre || "";
      const bpm = document.createElement("input");
      bpm.type = "number";
      bpm.min = 40;
      bpm.max = 300;
      bpm.placeholder = "BPM";
      bpm.setAttribute("aria-label","BPM for " + t.title);
      bpm.value = t.bpm ? Math.round(t.bpm*10)/10 : "";
      genre.oninput = bpm.oninput = event => {
        tags.set(t.audio,{genre:genre.value, bpm:bpm.valueAsNumber || null,
          uncertain:event.target===bpm ? false : (tags.get(t.audio)?.uncertain ?? t.uncertain)});
        invalidate();
      };
      row.append(title,genre,bpm);
      if (!t.letter) row.append(button("×","Remove queued track",()=>{
        extras.splice(extras.findIndex(e=>e.audio===t.audio),1);
        renderInputs();
      }));
      inputs.append(row);
    }
    invalidate();
  }
  const timing=$("track-timing"), cue=$("timing-cue"), length=$("timing-length");
  const blend=$("timing-blend"), bass=$("timing-bass");
  const curve=$("timing-curve"), chart=$("fade-chart"), liveFade=$("live-fade");
  const curveNames={power:"Equal power",linear:"Linear",smooth:"Smooth"};
  const lastFade=new WeakMap();
  function drawFade(canvas,shape="power",phase=null) {
    if (phase!=null) phase=Math.max(0,Math.min(1,phase));
    const previous=lastFade.get(canvas);
    if (previous?.shape===shape && previous.phase===phase) return;
    lastFade.set(canvas,{shape,phase});
    const ctx=canvas.getContext("2d"), w=canvas.width, h=canvas.height;
    if (canvas.dataset.shape!==shape) {
      canvas.dataset.shape=shape;
      canvas.setAttribute("aria-label",curveNames[shape]+" crossfade, pink outgoing and mint incoming");
    }
    ctx.clearRect(0,0,w,h);
    ctx.fillStyle="#ffffff20";
    for (let n=1;n<4;n++) ctx.fillRect(n*w/4,0,2,h);
    for (const incoming of [false,true]) {
      ctx.beginPath();
      ctx.strokeStyle=incoming ? "#9cffe6" : "#ff92ce";
      ctx.lineWidth=4;
      for(let n=0;n<=32;n++) {
        const level=fadeLevel(incoming ? n/32 : 1-n/32,shape);
        ctx.lineTo(8+(w-16)*n/32, h-8-(h-16)*level);
      }
      ctx.stroke();
    }
    if (phase!=null) {
      ctx.fillStyle="#fff";
      ctx.fillRect(6+(w-16)*phase,0,4,h);
    }
  }
  function mixLabel(mix) {
    return (mix.sync ? "Beat sync" : "Short fade") + " · " + mix.overlap.toFixed(2) + "s" +
      (mix.bassSwap ? " · Bass swap" : "") + " · " + curveNames[mix.curve ?? "power"];
  }
  function timingLabel(e) {
    return "From " + e.offset.toFixed(2) + "s · Play " + e.length.toFixed(2) + "s";
  }
  function editTiming(i) {
    const t=order[i];
    $("timing-title").textContent=t.title;
    $("timing-current").textContent="Song " + t.duration.toFixed(2) + "s · " + timingLabel(prepared.events[i]);
    $("timing-error").textContent="";
    cue.max=t.duration-1;
    cue.value=t.queueCue ?? "";
    length.value=t.queueLength ?? "";
    const end=$("timing-end");
    end.value=t.queueEnd ?? "";
    end.max=t.duration;
    let editingEnd=false, startTime=prepared.events[i].offset, endTime;
    function selectPoint(tail) {
      editingEnd=tail;
      $("point-start").setAttribute("aria-pressed",String(!tail));
      $("point-end").setAttribute("aria-pressed",String(tail));
      hear.textContent=tail ? "Hear end" : "Hear cue";
      slider.setAttribute("aria-label",tail ? "Choose end on waveform" : "Choose start on waveform");
      view=null;
      if (draftPlan) draw(draftPlan.events[i]);
    }
    curve.value=t.queueCurve==="power" ? "" : (t.queueCurve ?? "");
    blend.value=t.queueBlend ?? "";
    bass.value=t.queueBass==null ? "" : t.queueBass ? "on" : "off";
    const wave=$("cue-wave"), ctx=wave.getContext("2d");
    const zoom=$("cue-zoom"), presets=[...$("beat-lengths").querySelectorAll("button")];
    zoom.value="1";
    let view, peaks, maxPeak;
    const slider=$("cue-slider"), snap=$("cue-snap"), hear=$("cue-listen");
    const grid=t.bpm>=40 && t.bpm<=300;
    zoom.onchange=()=>{ view=null; if (draftPlan) draw(draftPlan.events[i]); };
    let draftPlan;
    slider.max=t.duration;
    selectPoint(false);
    $("point-start").onclick=()=>selectPoint(false);
    $("point-end").onclick=()=>selectPoint(true);
    snap.disabled=$("cue-back").disabled=$("cue-next").disabled=!grid;
    snap.setAttribute("aria-pressed","false");
    function draw(e) {
      startTime=e.offset;
      endTime=Math.min(t.duration,e.offset+e.length*e.rate);
      const point=editingEnd ? endTime : startTime;
      if (!view || point<view.start || point>view.start+view.span) {
        view=cueWindow(t,point,Number(zoom.value));
        const until=view.start+view.span;
        peaks=waveformPeaks(t.audio.buffer,view.start,until);
        maxPeak=Math.max(0.001,...peaks);
        slider.min=view.start;
        slider.max=until;
        $("cue-range").textContent=view.start.toFixed(2)+" – "+until.toFixed(2)+" s"+
          (grid ? " · "+Number(t.bpm).toFixed(1)+" BPM" : "");
      }
      const scale=wave.width/view.span;
      const x=(startTime-view.start)*scale;
      const width=(endTime-startTime)*scale;
      ctx.clearRect(0,0,wave.width,wave.height);
      ctx.fillStyle="#49377c";
      ctx.fillRect(x,0,width,wave.height);
      for (let k=0;k<peaks.length;k++) {
        const pos=k*wave.width/peaks.length;
        const h=Math.max(1,peaks[k]/maxPeak*72);
        ctx.fillStyle=pos>=x && pos<x+width ? "#a1ffeb" : "#8378b8";
        ctx.fillRect(pos,80-h,1,2*h);
      }
      for (const tick of view.ticks) {
        ctx.fillStyle=tick.accent ? "#ffffffa0" : "#ffffff45";
        ctx.fillRect((tick.time-view.start)*scale,0,tick.accent ? 3 : 2,160);
      }
      ctx.fillStyle="#ff92ce";
      ctx.fillRect(x,0,4,wave.height);
      ctx.fillStyle="#9cffe6";
      if (x+width<=wave.width+0.001) ctx.fillRect(Math.min(wave.width-4,x+width-2),0,4,wave.height);
      for (const b of presets) {
        const finish=beatSelectionEnd(t,startTime,Number(b.dataset.count));
        b.disabled=finish==null;
        b.title=finish==null ? "Needs BPM and enough audio" : "Set end to "+finish.toFixed(3)+"s";
      }
      slider.value=editingEnd ? endTime : startTime;
      slider.setAttribute("aria-valuetext",Number(slider.value).toFixed(3)+" seconds");
      $("timing-current").textContent="Song " + t.duration.toFixed(2) + "s · " + timingLabel(e) + " · End " + endTime.toFixed(2) + "s";
    }
    function setCue(seconds) {
      const min=editingEnd ? startTime+1 : 0;
      const max=editingEnd ? t.duration : (end.value==="" ? t.duration : end.valueAsNumber)-1;
      if (!(min<=max)) return;
      const value=timingCue(t,seconds,snap.getAttribute("aria-pressed")==="true",min,max);
      if (editingEnd) {
        cue.value=startTime;
        length.value="";
      }
      (editingEnd ? end : cue).value=Math.max(min,Math.min(max,Number(value.toFixed(6))));
    }
    for (const b of presets) b.onclick=()=>{
      const finish=beatSelectionEnd(t,startTime,Number(b.dataset.count));
      if (finish==null) return;
      cue.value=startTime;
      end.value=finish;
      length.value="";
      selectPoint(true);
      draft();
    };
    slider.oninput=()=>setCue(slider.valueAsNumber);
    snap.onclick=()=>{
      const on=snap.getAttribute("aria-pressed")!=="true";
      snap.setAttribute("aria-pressed",String(on));
      if (on) { setCue(editingEnd ? endTime : startTime); draft(); }
    };
    for (const [id,sign] of [["cue-back",-1],["cue-next",1]]) {
      $(id).onclick=()=>{ setCue((editingEnd ? endTime : startTime)+sign*60/t.bpm); draft(); };
    }
    const entryButton=$("draft-in"), exitButton=$("draft-out");
    entryButton.textContent=i===0 ? "Hear return in" : "Hear entry";
    exitButton.textContent=i===order.length-1 ? "Hear return out" : "Hear exit";
    timing.oncancel=e=>{ if (listening==="cue") { e.preventDefault(); activePreview.click(); } };
    async function playDraft(control) {
      if (listening==="cue") { if (control===activePreview) stop(); return; }
      if (busy() || !$("timing-form").reportValidity() || !draft()) return;
      const error=$("timing-error");
      if (decks.some(d=>d.voice)) { error.textContent="Pause the decks before listening."; return; }
      const solo=control===hear;
      const clip=solo ? auditionCue(draftPlan,i,editingEnd) :
        auditionBoundary(draftPlan,i,control===exitButton,Number($("queue-length").value),Number($("queue-blend").value));
      listening="cue";
      activePreview=control;
      control.dataset.idle=control.textContent;
      for (const child of $("timing-form").children) child.inert=!child.contains(control);
      for (const b of document.querySelectorAll(".cue-tools button")) b.inert=b!==control;
      control.disabled=true;
      if (!solo) {
        $("draft-status").hidden=false;
        $("draft-status").textContent=clip.events.map(e=>e.track.title).join(" → ")+" · "+mixLabel(clip.events[1].mix);
      }
      try {
        const origin=await play(clip);
        // Keep preview timing independent of the stage's animation frame rate.
        previewTimer=setInterval(()=>showPreview(clip,context().currentTime-origin),33);
        control.textContent=solo ? (editingEnd ? "Stop end" : "Stop cue") : "Stop blend";
        control.disabled=false;
        control.setAttribute("aria-pressed","true");
        control.focus();
      } catch(err) { finishListening(); error.textContent=err.message; }
    }
    for (const control of [hear,entryButton,exitButton]) control.onclick=()=>playDraft(control);
    function draft() {
      draftPlan=null;
      drawFade(chart,curve.value || "power");
      for (const b of presets) b.disabled=true;
      hear.disabled=entryButton.disabled=exitButton.disabled=true;
      const result=$("timing-result");
      $("timing-error").textContent="";
      result.textContent="";
      bass.disabled=blend.value==="0";
      const list=order.slice();
      list[i]={...t,queueCue:cue.value==="" ? undefined : cue.valueAsNumber,
        queueEnd:end.value==="" ? undefined : end.valueAsNumber,
        queueLength:length.value==="" ? undefined : length.valueAsNumber,
        queueCurve:curve.value || undefined,
        queueBlend:blend.value==="" ? undefined : Number(blend.value),
        queueBass:bass.value==="" ? undefined : bass.value==="on"};
      try {
        if (end.value!=="" && cue.value==="") throw Error("Enter a start or clear the fixed end.");
        const limit=Number($("queue-length").value), beats=Number($("queue-blend").value);
        const plan=planQueue(list,limit,beats);
        draftPlan=plan;
        draw(plan.events[i]);
        hear.disabled=entryButton.disabled=exitButton.disabled=false;
        const entry=i ? plan.events[i] : queueForPlays(plan,2,limit,beats).events[list.length];
        result.textContent=(i ? "Incoming" : "On repeat") + " · " + mixLabel(entry.mix);
        if (blend.value==="0") result.textContent+=" · Original speed";
        else if (bass.value==="on" && !entry.mix.bassSwap) result.textContent+=" · Bass swap needs two synced beats";
        return list;
      } catch(err) { $("timing-error").textContent=err.message; }
    }
    $("timing-form").oninput=e=>{
      if (e.target===end && end.value!=="") {
        if (cue.value==="") cue.value=startTime;
        length.value="";
      }
      if (e.target===length && length.value!=="") end.value="";
      // Keep a pinned end while the user replaces the start value.
      draft();
    };
    for (const field of [cue,end]) {
      field.onfocus=()=>selectPoint(field===end);
      field.onchange=()=>{
        if (Number.isFinite(field.valueAsNumber) && snap.getAttribute("aria-pressed")==="true") {
          setCue(field.valueAsNumber);
          draft();
        }
      };
    }
    draft();
    $("timing-form").onsubmit=event=>{
      event.preventDefault();
      const list=draft();
      if (!list) return;
      remember();
      order=list;
      timing.close();
      preview();
    };
    timing.showModal();
  }
  $("timing-cancel").onclick=()=>timing.close();
  $("timing-reset").onclick=()=>{ cue.value=$("timing-end").value=length.value=blend.value=bass.value=curve.value=""; $("timing-form").requestSubmit(); };
  function preview() {
    livePlan = null;
    $("live-options").hidden = true;
    exporter.update(null);
    $("save-queue").disabled = true;
    $("queue-message").textContent = "";
    prepared = null;
    output.replaceChildren();
    $("run-plan").disabled = true;
    try {
      const command = queueMode ? null : PerformancePlan.parse(request.value);
      if (command?.delay) throw Error("Use the drop control during a performance.");
      const build = list => queueMode
        ? planQueue(list,Number($("queue-length").value),Number($("queue-blend").value))
        : PerformancePlan.timeline(command,list);
      const plan = build(order);
      $("listen-help").hidden = $("queue-tools").hidden = !plan.queue;
      if (plan.queue) {
        const synced = plan.events.filter(e=>e.mix?.sync).length;
        $("queue-score").textContent = synced + "/" + (order.length-1) + " beat synced · " +
          plan.events.filter(e=>e.mix?.clash).length + " key clashes";
        $("undo-order").disabled = !history.length;
      }
      $("run-plan").textContent = queueMode ? "Start queue" : "Start performance";
      for (const [i,t] of order.entries()) {
        const row = document.createElement("div");
        const label = document.createElement("span");
        const e = plan.events[i];
        label.textContent = duration(e.start) + " · " + "ABC"[e.lane] + " · " + t.title +
          (e.part === "full" ? "" : " · " + e.part);
        if (plan.queue && e.mix) label.textContent += " · " + mixLabel(e.mix);
        label.title = label.textContent;
        row.append(label);
        if (plan.queue && i) {
          const audition = button("Listen","Hear the transition into " + t.title + " on master output",()=>listen(i));
          audition.className = "listen";
          audition.setAttribute("aria-label",audition.title);
          row.append(audition);
          audition.title += " · " + mixLabel(e.mix);
        }
        const move = delta => {
          if (plan.queue) remember();
          const j = i+delta;
          [order[i],order[j]] = [order[j],order[i]];
          preview();
        };
        if (i && !plan.layered) row.append(button("↑","Move earlier",()=>move(-1)));
        if (i+1 < order.length && !plan.layered) row.append(button("↓","Move later",()=>move(1)));
        if (!plan.layered && order.length>1) row.append(button("×","Exclude from sequence",()=>{
          const remaining = order.filter(x=>x!==t);
          try { build(remaining); }
          catch (err) { note.textContent = err.message; return; }
          if (plan.queue) remember();
          order = remaining;
          preview();
        }));
        if (plan.queue) {
          label.dataset.timing=timingLabel(e);
          const edit=button("Timing","Edit timing and transition for " + t.title,()=>editTiming(i));
          edit.className=t.queueEnd!=null || t.queueCue!=null || t.queueLength!=null || t.queueBlend!=null || t.queueBass!=null || t.queueCurve!=null ? "timing timing-edited" : "timing";
          edit.setAttribute("aria-label",edit.title);
          row.append(edit);
        }
        output.append(row);
      }
      const loose = order.some(t => !t.bpm || Math.abs(plan.bpm/t.bpm-1)>0.25);
      if (!queueMode) note.textContent = duration(plan.duration) + " · " + plan.bpm + " BPM · " + command.energy +
        (plan.layered ? " · Layered stems" : " · " + plan.events.length + " sections · Order repeats") +
        (loose ? " · Some tracks will run at original speed without beat sync." : "");
      prepared = plan;
      updateLive();
      exporter.update(plan);
      $("save-queue").disabled = !plan.queue;
      $("run-plan").disabled = false;
    } catch (err) { note.textContent = err.message; }
  }
  $("styles").replaceChildren(...PerformancePlan.styles.map(name=>new Option(name,name)));
  $("assistant").onclick = () => {
    if (busy()) {
      $("status").textContent = "Finish the current set or track preparation first.";
      return;
    }
    clearRepair();
    renderInputs();
    dialog.showModal();
  };
  $("close-plan").onclick = () => dialog.close();
  $("queue-preview").onclick = () => {
    if (loading) { note.textContent = "Wait for queued files to finish loading."; return; }
    invalidate();
    queueMode = true;
    order = sources();
    preview();
  };
  $("queue-length").onchange = $("queue-blend").onchange = () => {
    if (prepared?.queue) preview();
  };
  request.oninput = invalidate;
  $("plan-form").onsubmit = event => {
    event.preventDefault();
    invalidate();
    try {
      if (loading) throw Error("Wait for queued files to finish loading.");
      const command = PerformancePlan.parse(request.value);
      if (command.delay) throw Error("Schedule drops in the live set controls.");
      queueMode = false;
      order = PerformancePlan.select(command,sources());
      preview();
    } catch (err) { note.textContent = err.message; }
  };
  async function prepareAudio(bytes,title,ref,loaded) {
    const buffer = await context().decodeAudioData(bytes);
    const used = loaded.reduce((n,t)=>n+t.audio.buffer.length*t.audio.buffer.numberOfChannels*4,0);
    if (used + buffer.length*buffer.numberOfChannels*4 > 512*1024**2) throw Error("Queue exceeds 512 MiB of decoded audio.");
    const analysis = await new Promise(resolve => {
      let worker;
      const done = result => { worker?.terminate(); resolve(result); };
      try {
        worker = new Worker("analysis-worker.js");
        worker.onmessage = e => done(e.data);
        worker.onerror = () => done(null);
        const samples = analysisSamples(buffer);
        worker.postMessage({samples,sampleRate:buffer.sampleRate},[samples.buffer]);
      } catch { done(null); }
    });
    const beat = analysis?.beat ?? estimateBeat(buffer);
    return {audio:{buffer,ref,title,subtitle:"Performance queue",beat,analysis}, uncertain:beat?.uncertain,
      offset:beat?.offset || 0, bpm:beat?.bpm};
  }

  const library = $("queue-library"), message = $("queue-message");
  const api = (...args)=>window.musicSources.sets(...args);
  const slot = ()=>Number($("queue-slot").value);
  library.hidden = !window.musicSources?.sets;
  let repair;
  function clearRepair() {
    repair = null;
    $("queue-repair").hidden = true;
    $("repair-list").replaceChildren();
    message.textContent = "";
  }
  $("queue-slot").onchange = clearRepair;
  $("cancel-repair").onclick = clearRepair;
  // A queued close event can arrive after a quick stop and reopen.
  dialog.addEventListener("close",()=>{ if (!dialog.open) clearRepair(); });
  function showRepair() {
    const {saved,matches} = repair;
    $("queue-repair").hidden = false;
    $("match-batch").hidden = !saved.issues.some(i=>i.expected);
    const list = $("repair-list");
    list.replaceChildren();
    for (const issue of saved.issues) {
      const entries = saved.tracks.filter(t=>t.ref===issue.ref);
      const row = document.createElement("div");
      const label = document.createElement("span");
      const match = matches.get(issue.ref);
      const title = entries[0].title + (entries.length>1 ? " ×" + entries.length : "");
      label.textContent = title + " · " + (match ? (issue.expected ? "Verified " : "Manual ") + match.name :
        issue.changed ? "File changed" : "Missing");
      label.title = label.textContent;
      row.append(label);
      if (match) {
        label.className = "matched";
        row.append(button("Undo","Remove match",()=>{ matches.delete(issue.ref); showRepair(); }));
      } else if (!issue.expected) {
        const picker = document.createElement("input");
        picker.type = "file";
        picker.accept = "audio/*";
        picker.setAttribute("aria-label","Manually match " + title);
        picker.onchange = ()=>matchFiles(picker,issue);
        row.append(picker);
      }
      list.append(row);
    }
    $("apply-repair").disabled = matches.size!==saved.issues.length;
    message.textContent = "Check missing files or changed songs · " + matches.size + "/" + saved.issues.length + " matched" +
      (saved.issues.some(i=>!i.expected) ? " · Older queue. Check manual matches by listening before saving." : "");
  }
  function matchFiles(input,manual) {
    const files = [...input.files];
    input.value = "";
    return accessQueue(async ()=>{
      const {saved,matches} = repair;
      let skipped = 0;
      for (const file of files) {
        message.textContent = "Checking " + file.name;
        const ref = await window.musicSources.localRef(file);
        const digest = await api("fingerprint",ref);
        const targets = manual ? [manual] : saved.issues.filter(i=>i.expected===digest && !matches.has(i.ref));
        if (!digest || !targets.length) { skipped++; continue; }
        for (const t of targets) matches.set(t.ref,{ref,name:file.name,digest});
      }
      showRepair();
      if (skipped) message.textContent += " · " + skipped + " unmatched or unreadable";
    });
  }
  $("match-files").onchange = event=>matchFiles(event.target);
  $("apply-repair").onclick = ()=>accessQueue(async id=>{
    const {saved,matches} = repair;
    if (matches.size!==saved.issues.length) return;
    await loadPreview(id,saved,matches);
  });
  async function accessQueue(action) {
    if (loading || listening || busy()) return;
    loading = true;
    $("planner-body").inert = true;
    message.textContent = "";
    try { await action(slot()); }
    catch (err) { message.textContent = err.message; }
    finally { loading = false; $("planner-body").inert = false; }
  }
  $("save-queue").onclick = ()=>accessQueue(async id=>{
    if (!prepared?.queue) return;
    const tracks = order.map(({audio,title,bpm,offset,cued,uncertain,genre,key,queueCue,queueEnd,queueLength,queueBlend,queueBass,queueCurve})=>
      ({ref:audio.ref,title,bpm,offset:offset || 0,cued,uncertain,genre,key,queueCue,queueEnd,queueLength,queueBlend,queueBass,queueCurve}));
    const available = await api("available",tracks.map(t=>t.ref));
    const missing = tracks.find((_,i)=>!available?.[i]);
    if (missing) throw Error("Save requires local files. Check " + missing.title);
    const size = order.reduce((n,t)=>n+t.audio.buffer.length*t.audio.buffer.numberOfChannels*4,0);
    if (size>512*1024**2) throw Error("Remove tracks to fit the 512 MiB saved queue limit.");
    if (await api("hasQueue",id) && !confirm("Replace saved queue in slot " + id + "?")) return;
    const ok = await api("saveQueue",id,{tracks,limit:Number($("queue-length").value),blend:Number($("queue-blend").value)});
    if (!ok) throw Error("Could not save queue. Check files and disk space.");
    clearRepair();
    message.textContent = "Saved " + tracks.length + " tracks in slot " + id + ". Keep the original files in place.";
  });
  $("open-queue").onclick = ()=>accessQueue(async id=>{
    clearRepair();
    message.textContent = "Checking saved songs…";
    const saved = await api("openQueue",id);
    if (!saved) throw Error("Slot " + id + " is empty or unreadable.");
    if (saved.issues.length) {
      repair = {saved,matches:new Map()};
      showRepair();
      return;
    }
    await loadPreview(id,saved);
  });
  async function loadPreview(id,saved,matches) {
    if ((extras.length || prepared) && !confirm("Replace the current preview and queued files? Decks will stay unchanged.")) return;
    const loaded = [];
    for (const t of saved.tracks) {
      message.textContent = "Opening " + t.title;
      const match = matches?.get(t.ref);
      const ref = match?.ref ?? t.ref;
      const bytes = await api("audio",ref);
      if (!bytes) throw Error("Cannot open " + t.title);
      const expected = match?.digest ?? saved.fingerprints?.[t.ref];
      if (expected) {
        const hash = new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
        if (Array.from(hash,b=>b.toString(16).padStart(2,"0")).join("")!==expected)
          throw Error("File changed. Reopen the slot and check " + t.title);
      }
      const buffer = bytes instanceof ArrayBuffer ? bytes : bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);
      const source = await prepareAudio(buffer,t.title,ref,loaded);
      loaded.push({...source,...t,ref,duration:source.audio.buffer.duration});
    }
    // Validate the entire plan before replacing the current preview or file list.
    planQueue(loaded,saved.limit,saved.blend);
    extras.splice(0,extras.length,...loaded);
    $("queue-length").value = saved.limit;
    $("queue-blend").value = saved.blend;
    renderInputs();
    queueMode = true;
    order = sources().filter(t=>!t.letter);
    preview();
    clearRepair();
    message.textContent = (saved.recovered ? "Recovered backup" : "Opened slot " + id) +
      " · " + loaded.length + " tracks · Paused. " +
      (matches ? "Save preview to keep the new file locations." : "Preview queue resets to all inputs.");
  }
  $("queue-files").onchange = async event => {
    const files = [...event.target.files];
    event.target.value = "";
    loading = true;
    invalidate();
    $("queue-files").disabled = true;
    let failure = "";
    try {
      for (const file of files) {
        note.textContent = "Preparing " + file.name;
        if (file.size > 256*1024**2) throw Error("Select audio files under 256 MiB.");
        const bytes = await file.arrayBuffer();
        const ref = await window.musicSources?.localRef?.(file);
        extras.push(await prepareAudio(bytes,file.name,ref,extras));
      }
    } catch (err) { failure = "Could not add all files. " + err.message; }
    finally {
      loading = false;
      $("queue-files").disabled = false;
      renderInputs();
      if (failure) note.textContent = failure;
    }
  };
  $("run-plan").onclick = async () => {
    if (!prepared || busy() || loading) return;
    const plan = livePlan || prepared;
    $("run-plan").disabled = true;
    try {
      await play(plan);
      dialog.close();
      $("drop-form").hidden = Boolean(plan.queue);
      $("live-plan").hidden = false;
    } catch (err) {
      note.textContent = err.message;
      $("run-plan").disabled = false;
    }
  };
  $("stop-plan").onclick = stop;
  $("drop-form").onsubmit = e => {
    e.preventDefault();
    try { drop(PerformancePlan.parse($("drop-command").value).delay); }
    catch (err) { $("drop-note").textContent = err.message; }
  };
  $("cancel-drop").onclick = () => drop(null);
  return {
    tick(set,now) {
      if (set.performance.audition) return;
      const elapsed = Math.max(0,now-set.origin);
      const {events,duration:total,layered} = set.performance;
      const index = events.findLastIndex(e=>e.start<=elapsed);
      const current = events[index];
      const fading=current.mix && elapsed-current.start<current.mix.overlap;
      if (liveFade.hidden!==!fading) liveFade.hidden=!fading;
      if (fading) drawFade(liveFade,current.mix.curve,(elapsed-current.start)/current.mix.overlap);
      const {plays,tracksPerPlay} = set.performance;
      const pass = plays ? "Pass " + (1+Math.floor(index/tracksPerPlay)) + "/" + plays + " · " : "";
      const label = pass + (layered ? "Stem layers" : (index+1) + "/" + events.length + " · " + current.track.title) +
        " · " + duration(elapsed) + " / " + duration(total) +
        (set.performance.queue && events[index+1] ? " · Next " + events[index+1].track.title : "");
      if ($("plan-clock").textContent !== label) $("plan-clock").textContent = label;
      if (set.drop && now >= set.drop.time) {
        $("drop-note").textContent = "Dropped on beat " + set.drop.index;
        $("cancel-drop").hidden = true;
        set.drop = null;
      }
    },
    end(plan) {
      if (plan.audition) { finishListening(); return; }
      $("drop-form").hidden = false;
      liveFade.hidden=true;
      $("live-plan").hidden = true;
      $("cancel-drop").hidden = true;
      $("drop-note").textContent = "";
      order = [];
      invalidate();
    }
  };
}
