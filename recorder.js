"use strict";
function installTakes(decks, getAudio, sampler, busy) {
  const api = window.musicSources.takes;
  const dialog = document.getElementById("takes");
  const el = id => document.getElementById("takes-" + id);
  const note = el("note"), list = el("list"), start = el("start"), end = el("end");
  const buttons = [];
  let take, items, locked = false, clips = false, starred = false;
  let catalog = [];
  const search = el("search"), name = el("name");
  const time = seconds => Math.floor(seconds/60) + ":" + String(Math.floor(seconds%60)).padStart(2,"0");
  const title = item => {
    if (item.created!=null) return item.title || "Clip · " + new Date(item.created).toLocaleString() + " · " + item.name.slice(5,11);
    const iso = item.name.slice(4,-4).replace(/T(\d+)-(\d+)-(\d+)-/, "T$1:$2:$3.");
    return "Mix · " + new Date(iso).toLocaleString();
  };
  const editor = installTakeEditor({el,dialog,api,range,getAudio,
    blocked: () => sampler.active() || busy() || decks.some(d=>d.voice) ||
      document.getElementById("record").getAttribute("aria-pressed")==="true",
    setRange(a,b) {
      start.value = a/take.rate;
      end.value = b/take.rate;
      el("from").value = a===0 ? "0" : "";
      el("to").value = b===take.frames ? String(b) : "";
      update();
    }
  });
  async function run(action) {
    if (locked) return;
    editor.stop();
    locked = dialog.inert = true;
    try { await action(); }
    catch { note.textContent = "Could not open or save the mix. Check the recording and available disk space."; }
    finally { locked = dialog.inert = false; }
  }
  dialog.oncancel = e => { if (locked) e.preventDefault(); };
  el("close").onclick = () => dialog.close();
  function range() {
    const frame = input => Math.round(input.valueAsNumber * take.rate);
    return {name:take.name, start:frame(start), end:frame(end)};
  }
  function update() {
    const selection = range();
    const frames = selection.end - selection.start;
    const valid = selection.start >= 0 && selection.end <= take.frames && frames > 0;
    const size = frames * take.bits / 4;
    editor.update(valid);
    el("save").disabled = !valid;
    el("assign").disabled = !valid || frames > take.rate*10;
    el("info").textContent = !valid ? "Choose an end after the start, within this recording." :
      (frames / take.rate).toFixed(2) + " s · " + (size / 1048576).toFixed(2) + " MiB" +
      (size > take.deckLimit ? " · Select up to 128 MiB to load." : busy() ? " · Finish mixing or processing to load." : "");
    buttons.forEach((button,i) => {
      button.disabled = !valid || size > take.deckLimit || busy() || !!decks[i].voice;
      button.title = decks[i].voice ? "Pause this deck first" :
        decks[i].track ? "Replace " + decks[i].track.title : "Load on empty deck";
    });
  }
  function select() {
    take = items[list.selectedIndex];
    el("details").hidden = !clips;
    el("show").textContent = clips ? "Show clip" : "Show original";
    if (clips) {
      name.value = take.title || "";
      name.disabled = el("rename").disabled = el("star").disabled = !take.editable;
      renderStar();
    }
    note.textContent = take.bits + "-bit WAV · " + take.rate + " Hz · " + take.marks.length + " markers";
    if (clips && !take.editable) note.textContent += " · Clip details unreadable. Editing disabled.";
    for (const [select,input,edge,label] of [[el("from"),start,0,"Start"],[el("to"),end,take.frames,"End"]]) {
      select.replaceChildren(new Option(label,edge));
      take.marks.forEach((frame,i)=>select.add(new Option("Mark " + (i+1) + " · " + time(frame/take.rate),frame)));
      select.add(new Option("Custom",""));
      input.max = take.frames / take.rate;
      input.value = edge / take.rate;
      input.oninput = () => { select.value = ""; update(); };
      select.onchange = () => {
        if (!select.value) return input.focus();
        input.value = Number(select.value) / take.rate;
        update();
      };
    }
    editor.select(take);
    update();
  }
  list.onchange = select;
  const optionText = item => (item.starred ? "★ " : "") + title(item) + " · " + time(item.frames/item.rate);
  function renderStar() {
    el("star").textContent = take.starred ? "★" : "☆";
    el("star").setAttribute("aria-pressed",String(!!take.starred));
  }
  function filter() {
    editor.stop();
    const query = search.value.trim().toLowerCase();
    items = catalog.filter(item => (!starred || item.starred) &&
      [title(item),item.name,item.created!=null ? new Date(item.created).toLocaleDateString() : ""]
        .some(value=>value.toLowerCase().includes(query)));
    list.replaceChildren(...items.map(item=>new Option(optionText(item),item.name)));
    el("editor").hidden = !items.length;
    if (!items.length) {
      note.textContent = catalog.length ? "No matches. Clear search or change the filter." :
        clips ? "Save a clip from a mix to see it here." : "Click Rec, then the timer to save your first mix.";
      return;
    }
    const index = items.indexOf(take);
    list.selectedIndex = Math.max(0,index);
    select();
  }
  search.oninput = filter;
  el("stars").onclick = () => {
    starred = !starred;
    el("stars").setAttribute("aria-pressed",String(starred));
    filter();
  };
  function browse(showClips) {
    clips = showClips;
    starred = false;
    el("stars").hidden = !clips;
    el("stars").setAttribute("aria-pressed","false");
    el("mixes").setAttribute("aria-pressed",String(!clips));
    el("clips").setAttribute("aria-pressed",String(clips));
    search.value = "";
    catalog = [];
    el("editor").hidden = true;
    note.textContent = "Reading recordings…";
    run(async () => {
      const result = await api(clips ? "clips" : "list");
      if (!result) throw Error();
      catalog = result;
      filter();
    });
  }
  el("mixes").onclick = () => browse(false);
  el("clips").onclick = () => browse(true);
  el("open").onclick = () => {
    dialog.showModal();
    browse(false);
  };
  function editClip(toggle) {
    run(async () => {
      const changes = {name:take.name, title:toggle ? take.title : name.value.trim(),
        starred:toggle ? !take.starred : take.starred};
      if (!await api("edit",changes)) throw Error();
      Object.assign(take,changes);
      if (!toggle) name.value = changes.title;
      list.selectedOptions[0].textContent = optionText(take);
      renderStar();
      if ((starred && !take.starred) || search.value.trim()) filter();
      else note.textContent = toggle ? (take.starred ? "Clip starred." : "Star removed.") : "Clip name saved.";
    });
  }
  el("rename").onclick = () => editClip(false);
  name.onkeydown = event => { if (event.key==="Enter") editClip(false); };
  el("star").onclick = () => editClip(true);
  el("assign").onclick = () => run(async () => {
    const index = el("pad").selectedIndex;
    const selection = range();
    if (!await sampler.assign(index,{...selection,label:title(take)})) {
      note.textContent = "Could not load the sample. Check the WAV or select a shorter range.";
      return;
    }
    dialog.close();
  });
  for (const [id,action] of [["save","clip"],["show","reveal"]]) {
    el(id).onclick = () => run(async () => {
      if (!await api(action,range())) throw Error();
      note.textContent = id==="save" ? "Saved a new WAV in Music / DJ System / Clips." : "WAV shown in Explorer.";
    });
  }
  for (const deck of decks) {
    const button = document.createElement("button");
    button.textContent = deck.letter;
    button.onclick = () => run(async () => {
      if (busy() || deck.voice) return update();
      const selection = range();
      note.textContent = "Loading on " + deck.letter + "…";
      const loaded = await deck.importTrack(async () => {
        const ref = await api("load",selection);
        const bytes = ref && await window.musicSources.sets("audio",ref);
        if (!bytes) throw Error();
        const hotCues = take.marks.filter(m=>m>=selection.start && m<selection.end)
          .slice(0,4).map(m=>(m-selection.start)/take.rate);
        const partial = selection.start || selection.end!==take.frames;
        return {bytes,ref,hotCues,title:title(take) + (partial ? " · " + time(selection.start/take.rate) : ""),
          subtitle:"DJ System · " + take.bits + "-bit WAV"};
      });
      if (loaded) dialog.close();
    });
    buttons.push(button);
    el("decks").append(button);
  }
}

function installRecorder(getAudio, status) {
  const button = document.querySelector("#record");
  const show = document.querySelector("#show-take");
  const pause = document.querySelector("#pause-take");
  const mark = document.querySelector("#mark-take");
  const depth = document.querySelector("#depth");
  const exports = [...document.querySelectorAll("#mp3,#flac")];
  let bits = 16;
  depth.onclick = () => {
    bits = bits === 16 ? 24 : 16;
    depth.textContent = bits + "-bit";
    depth.setAttribute("aria-pressed", String(bits === 24));
  };
  const record = window.musicSources?.record;
  if (!record) return;
  let node, moduleReady = false;
  show.onclick = () => record("show");
  for (const exportButton of exports) exportButton.onclick = async () => {
    for (const control of [button,...exports]) control.disabled = true;
    exportButton.textContent = "Encoding…";
    const ok = await record(exportButton.id).catch(() => false);
    for (const control of [button,...exports]) control.disabled = false;
    const format = exportButton.id.toUpperCase();
    exportButton.textContent = format;
    exportButton.disabled = ok;
    status.textContent = ok ? format + " saved beside the WAV." : format + " export failed. Check FFmpeg and available disk space. Your WAV is unchanged.";
  };
  button.onclick = async () => {
    button.disabled = true;
    if (node) {
      pause.disabled = mark.disabled = true;
      node.port.postMessage("stop");
      return;
    }
    depth.disabled = true;
    for (const control of exports) control.disabled = true;
    const { context, analyser } = getAudio();
    let opened = false;
    try {
      await context.resume();
      if (!moduleReady) await context.audioWorklet.addModule("capture-worklet.js");
      moduleReady = true;
      opened = await record("start", {rate:context.sampleRate, bits});
      if (!opened) throw Error();
      node = new AudioWorkletNode(context, "master-capture", { numberOfOutputs: 0, processorOptions: {bits} });
      const tap = node;
      let paused = false;
      pause.onclick = () => {
        paused = !paused;
        tap.port.postMessage(paused ? "pause" : "resume");
        pause.textContent = paused ? "Resume" : "Pause";
        pause.setAttribute("aria-pressed", String(paused));
        pause.title = paused ? "Resume recording" : "Pause recording only";
        mark.disabled = paused;
      };
      mark.onclick = () => {
        mark.disabled = true;
        tap.port.postMessage("mark");
      };
      let frames = 0, closing = false;
      const finish = async reason => {
        if (closing) return;
        closing = true;
        analyser.disconnect(tap);
        tap.port.close();
        pause.hidden = mark.hidden = true;
        pause.onclick = mark.onclick = null;
        const file = await record("stop").catch(() => false);
        depth.hidden = false;
        show.hidden = !show.title;
        for (const control of exports) control.hidden = show.hidden;
        node = null;
        button.textContent = "● Rec";
        button.setAttribute("aria-pressed", "false");
        button.disabled = false;
        depth.disabled = false;
        for (const control of exports) control.disabled = false;
        if (file) {
          show.hidden = false;
          for (const control of exports) control.hidden = false;
          show.title = file;
        }
        status.textContent = !file ? "Recording stopped. Check disk space and the Music / DJ System folder."
          : reason === "stop" ? "Saved " + file : "Recording interrupted. Partial WAV saved to " + file;
      };
      tap.onprocessorerror = () => finish("error");
      tap.port.onmessage = async ({ data }) => {
        if (closing) return;
        if (data === "mark") {
          const count = await record("mark").catch(() => false);
          if (!closing && !button.disabled) {
            mark.textContent = count ? "Mark · " + count : "Mark";
            mark.disabled = paused;
            if (!count) status.textContent = "Could not save marker. Recording continues.";
          }
          return;
        }
        if (typeof data === "string") return finish(data);
        frames += data.byteLength / (bits / 4);
        const seconds = Math.floor(frames / context.sampleRate);
        button.textContent = "■ " + Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
        if (await record("pcm", data).catch(() => false)) tap.port.postMessage("ack");
        else finish("error");
      };
      analyser.connect(node);
      for (const control of [depth,show,...exports]) control.hidden = true;
      pause.hidden = mark.hidden = pause.disabled = mark.disabled = false;
      pause.textContent = "Pause";
      pause.title = "Pause recording only";
      pause.setAttribute("aria-pressed", "false");
      mark.textContent = "Mark";
      button.textContent = "■ 0:00";
      button.setAttribute("aria-pressed", "true");
      button.disabled = false;
    } catch {
      if (opened) await record("stop");
      depth.disabled = false;
      for (const control of exports) control.disabled = false;
      node = null;
      button.disabled = false;
      status.textContent = "Cannot start recording. Check the Music folder and available space.";
    }
  };
}
