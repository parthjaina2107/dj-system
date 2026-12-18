"use strict";

// Compare the target playback tempo with the candidate's saved tempo.
function nextTrack(reference, candidates, clash) {
  const tempo = item => item.bpm * (1 + Number(item.controls?.[4] || 0) / 100);
  const target = tempo(reference);
  if (!target) return null;
  let best = null;
  for (const item of candidates) {
    const bpm = tempo(item);
    if (!bpm || item.energy === 0) continue;
    const gap = Math.abs(bpm / target - 1);
    if (gap > 0.12) continue;
    const harmony = !reference.key || !item.key ? "Unknown key" :
      clash(reference.key, item.key) ? "Key clash" : "Compatible key";
    const energy = reference.energy == null || item.energy == null ? null :
      (item.energy - reference.energy) / Math.max(reference.energy, item.energy, 0.001);
    const score = gap * 6 + (harmony === "Key clash" ? 0.6 : harmony === "Unknown key" ? 0.2 : 0) +
      (energy == null ? 0.25 : Math.abs(energy) * 0.5);
    if (!best || score < best.score) best = {item, bpm, score, harmony, energy};
  }
  return best;
}

if (typeof module !== "undefined") module.exports = { nextTrack };

function installSets(decks, picker, busy) {
  const $ = id => document.getElementById(id);
  const api = (...args) => window.musicSources.sets(...args);
  const dialog = $("sets-dialog");
  const note = $("sets-note");
  const routes = [...document.querySelectorAll("[data-route]")];
  const settings = ["level","low","mid","high","tempo","key","bpm","stemQuality"];
  const globalControls = ["master-volume","crossfade","set-length","mix-energy"].map($).concat(routes);
  const missing = new Map();
  let favorites = [], locked = false, relink;
  const slot = () => Number($("sets-slot").value);
  const same = (a,b) => a && b && (a.ref && a.ref === b.ref || a.url && a.url === b.url);
  function change(el, value) {
    el.value = value;
    el.dispatchEvent(new Event(el.type === "range" ? "input" : "change", {bubbles:true}));
  }
  function snapshot(deck) {
    const track = deck.track;
    if (!track) return missing.get(deck) || null;
    const { title, subtitle, credits, url, ref } = track;
    const frames = track.analysis?.frames;
    return { title, subtitle, credits, url, ref, bpm:deck.bpm, key:deck.musicalKey,
      energy:frames?.length ? frames.reduce((sum,f) => sum + f.level, 0) / frames.length : null,
      hotCues:track.hotCues, position:deck.ui.seek.valueAsNumber, cue:deck.cue, hasCue:deck.hasCue, loop:deck.loop,
      controls:settings.map(key => deck.ui[key].value) };
  }
  async function load(deck, item, file) {
    if (!item) return;
    const { title, subtitle, credits, url, ref } = item;
    await deck.importTrack(async () => {
      if (file) return { ...await localAudio(file), title, subtitle, credits };
      const bytes = url ? (await sourceResult(window.musicSources.download(url))).bytes : await api("audio", ref);
      if (!bytes) throw Error("Missing track");
      return {title, subtitle, credits, url, ref, bytes};
    });
    deck.cue = Math.min(deck.duration, item.cue);
    deck.hasCue = item.hasCue;
    deck.loop = item.loop;
    deck.track.hotCues = Array.from({length:4}, (_,i) => {
      const cue = item.hotCues?.[i];
      return Number.isFinite(cue) && cue >= 0 && cue < deck.duration ? cue : null;
    });
    deck.pads.display();
    settings.forEach((key,i) => change(deck.ui[key], item.controls[i]));
    deck.seek(item.position);
    deck.renderTransport();
    missing.delete(deck);
  }
  async function run(action) {
    if (locked) return;
    locked = dialog.inert = true;
    try { await action(); }
    catch { note.textContent = "Could not complete the action. Check the source and disk space."; }
    finally { locked = dialog.inert = false; render(); }
  }
  function row(container, text) {
    const div = document.createElement("div");
    const label = document.createElement("span");
    label.textContent = text;
    div.append(label);
    container.append(div);
    return (name, action) => {
      const button = document.createElement("button");
      button.textContent = name;
      button.onclick = () => name === "Relink" ? action() : run(action);
      div.append(button);
    };
  }
  let generation = 0;
  async function recommend() {
    const token = ++generation;
    const box = $("next-pick");
    box.replaceChildren();
    const current = decks.find(d => d.audible) || decks.find(d => d.track);
    if (!current || current.worker) {
      box.textContent = current ? "Analyzing the mix…" : "Load a track for next-song suggestions.";
      return;
    }
    const anchor = snapshot(current);
    const others = decks.filter(d => d !== current && d.track && !d.voice && !d.worker);
    const local = favorites.filter(f => f.ref && !decks.some(d => same(d.track, f)));
    const flags = local.length ? await api("available", local.map(f => f.ref)) : [];
    if (generation !== token) return;
    const paused = others.map(snapshot);
    const pick = nextTrack(anchor, paused.concat(local.filter((f,i) => flags?.[i])), keysClash);
    if (!pick) {
      box.textContent = "No close tempo match on paused decks or in local favorites.";
      return;
    }
    const {item,bpm,harmony,energy} = pick;
    const feel = energy === null ? "Energy unknown" : Math.abs(energy) < 0.15 ? "Similar energy" :
      energy > 0 ? "Higher energy" : "Lower energy";
    const ready = others[paused.indexOf(item)];
    const add = row(box, "Next after " + current.letter + " · " + item.title +
      (ready ? " on " + ready.letter : "") + " · " + Math.round(bpm) + " BPM · " + harmony + " · " + feel);
    const empty = decks.find(d => !d.track && !missing.has(d));
    if (empty && !ready) add("Load " + empty.letter, () => load(empty, item));
  }
  function render() {
    recommend().catch(() => { $("next-pick").textContent = "Suggestions unavailable."; });
    const list = $("sets-decks"), saved = $("sets-favorites");
    list.replaceChildren();
    saved.replaceChildren();
    for (const deck of decks) {
      if (deck.track) missing.delete(deck);
      const item = snapshot(deck);
      const add = row(list, deck.letter + "   " + (item?.title || "Empty"));
      if (missing.has(deck)) add("Relink", () => {
        relink = {deck,item};
        $("sets-relink").click();
      });
      else if (item) {
        const index = favorites.findIndex(f => same(f,item));
        add(index < 0 ? "☆ Favorite" : "★ Remove", () => {
          if (index < 0) favorites.push(item);
          else favorites.splice(index,1);
          note.textContent = "Save set to keep your changes.";
        });
      }
    }
    if (!favorites.length) saved.textContent = "Star a loaded track to reuse it in this set.";
    for (const item of favorites) {
      const add = row(saved, item.title);
      for (const deck of decks) add(deck.letter, async () => {
        if (deck.voice && !confirm("Replace the playing track on Deck " + deck.letter + "?")) return;
        try { await load(deck, item); note.textContent = "Loaded paused on " + deck.letter; }
        catch { note.textContent = "Track unavailable. Relink the favorite."; }
      });
      add("Relink", () => {
        relink = {item};
        $("sets-relink").click();
      });
      add("×", () => { favorites = favorites.filter(f => f !== item); });
    }
  }
  $("sets-relink").onchange = event => {
    const [file] = event.target.files;
    event.target.value = "";
    if (!file) return;
    run(async () => {
      const { deck,item } = relink;
      const ref = await window.musicSources.localRef(file);
      if (!ref) throw Error();
      const linked = { ...item, ref, url:null };
      if (deck) await load(deck, linked);
      favorites = favorites.map(f => same(f,item) ? {...f, ref, url:null} : f);
      note.textContent = "Relinked. Save set to remember the new location.";
    });
  };
  dialog.addEventListener("analysis-ready", () => { if (dialog.open && !locked) render(); });
  $("sets-button").onclick = () => {
    if (busy()) {
      $("status").textContent = "Finish Auto DJ, track loading or stem preparation before opening Sets.";
      return;
    }
    note.textContent = "Saved on this PC. Opening replaces the current decks and favorites.";
    render();
    dialog.showModal();
  };
  dialog.oncancel = e => { if (locked) e.preventDefault(); };
  $("sets-close").onclick = () => dialog.close();
  $("sets-save").onclick = () => run(async () => {
    const state = { decks:decks.map(snapshot), favorites, playlist:await picker.snapshot(),
      controls:globalControls.map(el => el.value),
      timing:{seconds:$("deck-seconds").value,beats:$("blend-beats").value,smart:$("smart-order").checked} };
    if (!await api("save", slot(), state)) throw Error();
    note.textContent = "Saved Set " + slot() + " on this PC.";
  });
  $("sets-open").onclick = () => run(async () => {
    const state = await api("open", slot());
    if (!state) { note.textContent = "No readable set in this slot."; return; }
    if ((favorites.length || decks.some(d => d.track) || missing.size) && !confirm("Replace the current mix with Set " + slot() + "?")) return;
    note.textContent = "Opening tracks…";
    missing.clear();
    decks.forEach(deck => deck.load(null));
    favorites = state.favorites;
    picker.restore(state.playlist);
    for (const [i,deck] of decks.entries()) {
      const item = state.decks[i];
      try { await load(deck,item); }
      catch { missing.set(deck,item); }
    }
    const timing = state.timing;
    $("smart-order").checked = timing?.smart===true;
    change($("deck-seconds"),timing?.seconds ?? "20");
    change($("blend-beats"),["4","8","16","32"].includes(timing?.beats) ? timing.beats : "16");
    globalControls.forEach((el,i) => change(el,state.controls[i]));
    note.textContent = (state.recovered ? "Recovered previous save. " : "") +
      (missing.size ? "Some tracks are unavailable. Relink them below." : "Opened paused.");
  });
}
