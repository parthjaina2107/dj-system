"use strict";

async function localAudio(file, match) {
  return {
    ref: await window.musicSources?.localRef?.(file),
    bytes: await file.arrayBuffer(),
    title: match?.title || file.name.replace(/\.[^.]+$/, "") || file.name,
    subtitle: match ? [match.artist, file.name].filter(Boolean).join(" · ") : "Local track"
  };
}

async function sourceResult(request) {
  const result = await request;
  if (result.error) throw new Error(result.error);
  return result.value;
}

function createMusicPicker(decks,fillDecks) {
  const dialog = document.querySelector("#music-picker");
  const controls = document.querySelector("#picker-controls");
  const destination = document.querySelector("#target-deck");
  const message = document.querySelector("#picker-status");
  const panels = [...dialog.querySelectorAll("[data-panel]")];
  const online = document.querySelector("#online-panel");
  const files = document.querySelector("#files-panel");
  const query = document.querySelector("#music-query");
  const catalog = document.querySelector("#online-catalog");
  const searchAction = document.querySelector("#search-action");
  const results = document.querySelector("#online-results");
  const moreOnline = document.querySelector("#more-online");
  const audioInput = document.querySelector("#audio-file");
  const playlistInput = document.querySelector("#playlist-file");
  const playlistResults = document.querySelector("#playlist-results");
  const playlistFilter = document.querySelector("#playlist-filter");
  const morePlaylist = document.querySelector("#more-playlist");
  const creditDialog = document.querySelector("#track-credits");
  const creditText = document.querySelector("#credit-text");
  const copyStatus = document.querySelector("#copy-status");
  let operation = 0;
  let searchTerm = "";
  let searchPage = 0;
  let playlist = [];
  let visibleEntries = 40;
  let matchingEntry = null;
  const matches = new Map();

  function setMessage(text, error = false) {
    message.textContent = text;
    message.dataset.error = error;
  }

  function selectPanel(name) {
    online.hidden = name !== "online";
    files.hidden = name !== "files";
    for (const button of panels) button.setAttribute("aria-pressed", button.dataset.panel === name);
    setMessage("");
  }

  function open(deck) {
    if (!dialog.open) {
      operation++;
      controls.disabled = false;
    }
    destination.value = deck.letter;
    refreshDeckTargets();
    setMessage("");
    dialog.showModal();
    if (!online.hidden) query.focus();
    else document.querySelector("#choose-audio").focus();
  }

  function showCredits(credits) {
    creditText.value = credits;
    copyStatus.textContent = "";
    creditDialog.showModal();
  }

  async function run(description, work) {
    const version = ++operation;
    const current = () => dialog.open && operation === version;
    controls.disabled = true;
    setMessage(description);
    try {
      await work(current);
    } catch (error) {
      if (current()) setMessage(error.message || "Couldn’t import this music. Try another source.", true);
    } finally {
      if (current()) controls.disabled = false;
    }
  }

  function load(read, onLoaded, { deck = decks.find(item => item.letter === destination.value), keepBrowsing = false } = {}) {
    return run(`Loading audio into Deck ${deck.letter}…`, async current => {
      const loaded = await deck.importTrack(read, current);
      if (!loaded || !current()) return;
      onLoaded?.(deck);
      if (keepBrowsing) {
        refreshDeckTargets();
        setMessage(`Loaded ${deck.track.title} on Deck ${deck.letter}.`);
      } else {
        dialog.close();
      }
    });
  }

  function action(label, click, className = "") {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.textContent = label;
    button.addEventListener("click", click);
    return button;
  }

  function trackRow(title, detail) {
    const row = document.createElement("li");
    const info = document.createElement("div");
    const name = document.createElement("strong");
    const subtitle = document.createElement("span");
    name.textContent = title;
    subtitle.textContent = detail;
    info.title = [title, detail].join(" · ");
    info.append(name, subtitle);
    row.append(info);
    return row;
  }

  function refreshDeckTargets() {
    for (const deck of decks) {
      const contents = deck.track?.title || "Empty";
      destination.querySelector(`option[value="${deck.letter}"]`).textContent = `Deck ${deck.letter} · ${contents}`;
      for (const button of results.querySelectorAll(`[data-load-deck="${deck.letter}"]`)) {
        button.title = `Load onto Deck ${deck.letter} · ${contents}`;
      }
    }
    for (const button of results.querySelectorAll(".play-result")) {
      button.textContent = `Play on ${destination.value}`;
      button.title = `Load and start this song on Deck ${destination.value}`;
    }
  }

  function showOnlineTrack(track) {
    const seconds = Math.floor(track.duration / 1000);
    const duration = seconds ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}` : "";
    const subtitle = `${track.artist} · ${track.license}`;
    const row = trackRow(track.title, [subtitle, duration].filter(Boolean).join(" · "));
    if (track.credits) row.append(action("Credits", () => showCredits(track.credits), "credits"));
    const readTrack = async () => {
      const { bytes } = await sourceResult(window.musicSources.download(track.url));
      return { bytes, url: track.url, title: track.title, subtitle, credits: track.credits };
    };
    const targets = document.createElement("div");
    targets.className = "result-decks";
    targets.setAttribute("role", "group");
    targets.setAttribute("aria-label", `Load ${track.title}`);
    for (const deck of decks) {
      const button = action(deck.letter, () => load(readTrack, null, { deck, keepBrowsing: true }));
      button.dataset.loadDeck = deck.letter;
      button.setAttribute("aria-label", `Load ${track.title} on Deck ${deck.letter}`);
      targets.append(button);
    }
    row.append(targets, action("", () => load(readTrack, deck => deck.ui.play.click()), "primary-action play-result"));
    results.append(row);
  }

  function search(term, page = 1) {
    if (page === 1) {
      results.replaceChildren();
      moreOnline.hidden = true;
    }
    return run(`Searching ${catalog.selectedOptions[0].textContent}…`, async current => {
      const response = await sourceResult(window.musicSources.search(term, page, catalog.value));
      if (!current()) return;
      if (page === 1) {
        results.scrollTop = 0;
      }
      searchPage = page;
      searchTerm = term;
      const oldHeight = results.scrollHeight;
      response.tracks.forEach(showOnlineTrack);
      refreshDeckTargets();
      moreOnline.hidden = !response.more;
      if (page > 1) results.scrollTop = oldHeight;
      setMessage(results.children.length ? "" : "No tracks found. Try a shorter title, another artist or a genre.");
    });
  }

  function isLink(text) {
    return /^(?:[a-z][a-z0-9+.-]*:|open\.spotify\.com\/|spotify\.link\/)/i.test(text.trim());
  }

  function updateSearchAction() {
    searchAction.textContent = isLink(query.value) ? "Load link" : "Search";
  }

  function chooseFile(entry = null) {
    matchingEntry = entry;
    audioInput.multiple = !entry;
    audioInput.click();
  }

  function renderPlaylist() {
    const filter = playlistFilter.value.trim().toLowerCase();
    const filtered = playlist.filter(entry =>
      [entry.title, entry.artist, entry.collection].some(value => value.toLowerCase().includes(filter))
    );
    playlistResults.replaceChildren();
    for (const entry of filtered.slice(0, visibleEntries)) {
      const file = matches.get(entry.id);
      const detail = [entry.artist, entry.collection, file?.name].filter(Boolean).join(" · ");
      const row = trackRow(entry.title, detail);
      row.append(action(file ? "Change file" : "Match file", () => chooseFile(entry)));
      if (file || entry.kind !== "match") {
        row.append(action("Load", () => load(async () => {
          if (file) return localAudio(file, entry);
          const audio = entry.ref ? { ref:entry.ref, bytes:await window.musicSources.sets("audio", entry.ref) }
            : await sourceResult(window.musicSources.entry(entry.id));
          if (!audio.bytes) throw Error("File unavailable. Choose Match file to relink.");
          return { ...audio, title: entry.title, subtitle: entry.artist || audio.subtitle };
        }), "primary-action"));
      }
      playlistResults.append(row);
    }
    morePlaylist.hidden = filtered.length <= visibleEntries;
    playlistFilter.hidden = !playlist.length;
    setMessage(filtered.length ? "" : "No songs match this filter.");
  }

  for (const button of panels) button.addEventListener("click", () => selectPanel(button.dataset.panel));
  document.querySelector("#close-picker").addEventListener("click", () => dialog.close());
  document.querySelector("#close-credits").addEventListener("click", () => creditDialog.close());
  document.querySelector("#copy-credits").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(creditText.value);
      copyStatus.textContent = "Copied.";
    } catch {
      creditText.select();
      copyStatus.textContent = "Press Ctrl+C to copy the selected text.";
    }
  });
  dialog.addEventListener("close", () => {
    // Closing the previous picker queues an event that may arrive after reopening.
    if (dialog.open) return;
    operation++;
    controls.disabled = false;
    window.musicSources.cancel();
  });
  query.addEventListener("input", updateSearchAction);
  destination.addEventListener("change", refreshDeckTargets);
  catalog.addEventListener("change", () => {
    results.replaceChildren();
    moreOnline.hidden = true;
    setMessage("");
    const term = query.value.trim();
    if (term && !isLink(term)) search(term);
  });
  document.querySelector("#music-search").addEventListener("submit", event => {
    event.preventDefault();
    const text = query.value.trim();
    if (!text) return;
    if (isLink(text)) {
      const url = /^(open\.spotify\.com|spotify\.link)\//i.test(text) ? "https://" + text : text;
      load(async () => ({ ...await sourceResult(window.musicSources.download(url)), url }));
    } else {
      search(text);
    }
  });
  for (const button of document.querySelectorAll("#genre-search button")) {
    button.addEventListener("click", () => {
      query.value = button.textContent;
      updateSearchAction();
      search(query.value);
    });
  }
  moreOnline.addEventListener("click", () => search(searchTerm, searchPage + 1));
  document.querySelector("#choose-audio").addEventListener("click", () => chooseFile());
  function batch(deck,selection) {
    if (!dialog.open) openFiles(deck,false);
    if (selection.length>decks.length) return setMessage("Choose up to three audio files. Decks unchanged.",true);
    const first = decks.indexOf(deck);
    const targets = selection.map((_,i)=>decks[(first+i)%decks.length]);
    return run("Preparing audio…",async current=>{
      await fillDecks(targets,selection,current,text=>setMessage(text));
      if (current()) dialog.close();
    });
  }
  audioInput.addEventListener("change", () => {
    const selection = Array.from(audioInput.files);
    const [file] = selection;
    audioInput.value = "";
    const entry = matchingEntry;
    matchingEntry = null;
    if (!file) return;
    if (selection.length>1 && !entry) return batch(decks.find(d=>d.letter===destination.value),selection);
    load(() => localAudio(file, entry), () => {
      if (!entry) return;
      matches.set(entry.id, file);
      renderPlaylist();
    });
  });
  document.querySelector("#choose-playlist").addEventListener("click", () => playlistInput.click());
  playlistInput.addEventListener("change", () => {
    const [file] = playlistInput.files;
    playlistInput.value = "";
    if (!file) return;
    run("Reading playlist…", async current => {
      const entries = await sourceResult(window.musicSources.playlist(file));
      if (!current()) return;
      playlist = entries;
      matches.clear();
      playlistFilter.value = "";
      visibleEntries = 40;
      renderPlaylist();
      playlistResults.scrollTop = 0;
      setMessage(`Imported ${entries.length} ${entries.length === 1 ? "song" : "songs"} from ${file.name}.`);
    });
  });
  playlistFilter.addEventListener("input", () => {
    visibleEntries = 40;
    renderPlaylist();
    playlistResults.scrollTop = 0;
  });
  morePlaylist.addEventListener("click", () => {
    const oldHeight = playlistResults.scrollHeight;
    visibleEntries += 40;
    renderPlaylist();
    playlistResults.scrollTop = oldHeight;
  });

  function browse(deck, term) {
    selectPanel("online");
    query.value = term;
    updateSearchAction();
    open(deck);
    if (!isLink(term)) query.form.requestSubmit();
  }

  function openFiles(deck, spotify) {
    selectPanel("files");
    open(deck);
    if (spotify) {
      setMessage("Choose your exported Spotify playlist or library JSON, then match each song to its audio file.");
      document.querySelector("#choose-playlist").focus();
      playlistInput.click();
    }
  }

  async function snapshot() {
    return Promise.all(playlist.map(async entry => {
      const file = matches.get(entry.id);
      return file ? { ...entry, kind:"file", ref:await window.musicSources.localRef(file) } : entry;
    }));
  }
  function restore(entries) {
    playlist = entries;
    matches.clear();
    playlistFilter.value = "";
    visibleEntries = 40;
    renderPlaylist();
  }
  return { open, showCredits, browse, openFiles, snapshot, restore, batch };
}
