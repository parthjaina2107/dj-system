"use strict";

function installAssistant({decks, context, busy, play, stop, drop}) {
  const $ = id => document.getElementById(id);
  const dialog = $("planner"), note = $("plan-note"), request = $("request");
  const inputs = $("plan-inputs"), output = $("plan-output");
  const tags = new WeakMap();
  const extras = [];
  let order = [], prepared, loading = false;
  const duration = seconds => Math.floor(seconds/60) + ":" + String(Math.floor(seconds%60)).padStart(2,"0");
  function invalidate() {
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
      audio:d.track, letter:d.letter, bpm:d.bpm, offset:d.beatOrigin, cued:d.hasCue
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
      genre.oninput = bpm.oninput = () => {
        tags.set(t.audio,{genre:genre.value, bpm:bpm.valueAsNumber || null});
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
      const command = PerformancePlan.parse(request.value);
      if (command.delay) throw Error("Use the drop control during a performance.");
      const plan = PerformancePlan.timeline(command,order);
      for (const [i,t] of order.entries()) {
        const row = document.createElement("div");
        const label = document.createElement("span");
        const e = plan.events[i];
        label.textContent = duration(e.start) + " · " + "ABC"[e.lane] + " · " + t.title +
          (e.part === "full" ? "" : " · " + e.part);
        row.append(label);
        const move = delta => {
          const j = i+delta;
          [order[i],order[j]] = [order[j],order[i]];
          preview();
        };
        if (i && !plan.layered) row.append(button("↑","Move earlier",()=>move(-1)));
        if (i+1 < order.length && !plan.layered) row.append(button("↓","Move later",()=>move(1)));
        if (!plan.layered && order.length>1) row.append(button("×","Exclude from sequence",()=>{
          const remaining = order.filter(x=>x!==t);
          try { PerformancePlan.timeline(command,remaining); }
          catch (err) { note.textContent = err.message; return; }
          order = remaining;
          preview();
        }));
        output.append(row);
      }
      const loose = order.some(t => !t.bpm || Math.abs(plan.bpm/t.bpm-1)>0.25);
      note.textContent = duration(plan.duration) + " · " + plan.bpm + " BPM · " + command.energy +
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
  request.oninput = invalidate;
  $("plan-form").onsubmit = event => {
    event.preventDefault();
    invalidate();
    try {
      if (loading) throw Error("Wait for queued files to finish loading.");
      const command = PerformancePlan.parse(request.value);
      if (command.delay) throw Error("Schedule drops in the live set controls.");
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
        const beat = estimateBeat(buffer);
        extras.push({audio:{buffer,title:file.name,subtitle:"Performance queue",beat},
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
      const elapsed = Math.max(0,now-set.origin);
      const {events,duration:total,layered} = set.performance;
      const index = events.findLastIndex(e=>e.start<=elapsed);
      const current = events[index];
      const label = (layered ? "Stem layers" : (index+1) + "/" + events.length + " · " + current.track.title) +
        " · " + duration(elapsed) + " / " + duration(total);
      if ($("plan-clock").textContent !== label) $("plan-clock").textContent = label;
      if (set.drop && now >= set.drop.time) {
        $("drop-note").textContent = "Dropped on beat " + set.drop.index;
        $("cancel-drop").hidden = true;
        set.drop = null;
      }
    },
    end() {
      $("live-plan").hidden = true;
      $("cancel-drop").hidden = true;
      $("drop-note").textContent = "";
      order = [];
      invalidate();
    }
  };
}
