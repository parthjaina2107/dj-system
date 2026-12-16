"use strict";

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
      position:deck.ui.seek.valueAsNumber, cue:deck.cue, hasCue:deck.hasCue, loop:deck.loop,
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
  function render() {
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
      controls:globalControls.map(el => el.value) };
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
    globalControls.forEach((el,i) => change(el,state.controls[i]));
    note.textContent = (state.recovered ? "Recovered previous save. " : "") +
      (missing.size ? "Some tracks are unavailable. Relink them below." : "Opened paused.");
  });
}
