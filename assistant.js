"use strict";

function installAssistant({analysisSamples, decks, context, busy, play, stop, drop}) {
  const $ = id => document.getElementById(id);
  const dialog = $("planner"), note = $("plan-note"), request = $("request");
  const inputs = $("plan-inputs"), output = $("plan-output");
  const tags = new WeakMap();
  const extras = [];
  const history = [];
  let listening = false;
  function remember() {
    if (history.length>=30) history.shift();
    history.push(order.slice());
  }
  function finishListening() {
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
    const clip = auditionQueue(prepared,index);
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
  let queueMode = false, order = [], prepared, loading = false;
  const duration = seconds => Math.floor(seconds/60) + ":" + String(Math.floor(seconds%60)).padStart(2,"0");
  function invalidate() {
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
  function preview() {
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
        if (plan.queue && e.mix) label.textContent += e.mix.sync ? " · Beat sync" : " · Short fade";
        label.title = label.textContent;
        row.append(label);
        if (plan.queue && i) {
          const audition = button("Listen","Hear the transition into " + t.title + " on master output",()=>listen(i));
          audition.className = "listen";
          audition.setAttribute("aria-label",audition.title);
          row.append(audition);
          label.textContent += " · " + e.mix.overlap.toFixed(1) + "s";
          label.title = label.textContent;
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
        output.append(row);
      }
      const loose = order.some(t => !t.bpm || Math.abs(plan.bpm/t.bpm-1)>0.25);
      note.textContent = queueMode ? duration(plan.duration) + " · " + order.length + " tracks · Play once"
        : duration(plan.duration) + " · " + plan.bpm + " BPM · " + command.energy +
        (plan.layered ? " · Layered stems" : " · " + plan.events.length + " sections · Order repeats") +
        (loose ? " · Some tracks will run at original speed without beat sync." : "");
      prepared = plan;
      $("run-plan").disabled = false;
    } catch (err) { note.textContent = err.message; }
  }
  $("styles").replaceChildren(...PerformancePlan.styles.map(name=>new Option(name,name)));
  $("assistant").onclick = () => {
    if (busy()) {
      $("status").textContent = "Finish the current set or track preparation first.";
      return;
    }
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
        const buffer = await context().decodeAudioData(bytes);
        const used = extras.reduce((n,t)=>n+t.audio.buffer.length*t.audio.buffer.numberOfChannels*4,0);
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
        extras.push({audio:{buffer,title:file.name,subtitle:"Performance queue",beat,analysis}, uncertain:beat?.uncertain,
          offset:beat?.offset || 0, bpm:beat?.bpm});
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
    const plan = prepared;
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
      const label = (layered ? "Stem layers" : (index+1) + "/" + events.length + " · " + current.track.title) +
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
      $("live-plan").hidden = true;
      $("cancel-drop").hidden = true;
      $("drop-note").textContent = "";
      order = [];
      invalidate();
    }
  };
}
