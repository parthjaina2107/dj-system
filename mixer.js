(() => {
  "use strict";

  const deckTemplate = document.querySelector("#deck-template");
  const deckRack = document.querySelector("#decks");
  const status = document.querySelector("#status");
  const playMix = document.querySelector("#play-mix");
  const autoButton = document.querySelector("#auto-dj");
  const sequenceMode = () => ["30","60","0","timed"].includes(setLength.value);
  const deckSeconds = document.querySelector("#deck-seconds");
  const blendBeats = document.querySelector("#blend-beats");
  const smartOrder = document.querySelector("#smart-order");
  const blendPanel = document.querySelector("#blend-monitor");
  const blendPlan = document.querySelector("#blend-plan");
  const blendProgress = document.querySelector("#blend-progress");
  const setLength = document.querySelector("#set-length");
  const usesPhrases = () => ["smart", "stems", "relay", "remix"].includes(setLength.value);
  const energy = document.querySelector("#mix-energy");
  const relayMonitor = document.querySelector("#relay-monitor");
  const relayMessage = document.querySelector("#relay-message");
  const relayLive = document.querySelector("#relay-live");
  const relayBar = document.querySelector("#relay-bar");
  const relayEvent = document.querySelector("#relay-event");
  const relayBadges = ["vocals", "drums", "bass"].map(key => document.querySelector("#relay-" + key));
  let autoSet = null;
  let startingSet = null;
  let stemJob = null;
  let studioProgress;
  const stemMode = ui => ui.stemQuality.value === "studio" ? "studio" : ui.stemQuality.value === "detail";
  window.musicSources?.onStemPhase?.(phase => studioProgress?.(phase));

  async function inferStems(channels, sampleRate, quality, signal, report) {
    signal.throwIfAborted();
    if (quality === "studio") studioProgress = report;
    try {
      const result = await window.musicSources.separate(channels, sampleRate, quality);
      signal.throwIfAborted();
      if (!result) throw Error("Stem separation failed");
      return result;
    } finally {
      if (studioProgress === report) studioProgress = null;
    }
  }
  const stemCache = createStemCache();
  let rememberStems = false;
  try { rememberStems = localStorage.getItem("rememberStems") === "true"; } catch {}
  let clearingCache = false;

  async function refreshCache() {
    const size = await stemCache.size().catch(() => null);
    for (const deck of decks) {
      deck.ui.clearCache.hidden = !size;
      deck.ui.clearCache.textContent = `Clear cache · ${Math.ceil(size / 1024 ** 2)} MiB`;
    }
  }
  const playMixLabel = document.querySelector("#play-mix-label");
  const crossfade = document.querySelector("#crossfade");
  const masterVolume = document.querySelector("#master-volume");
  const volumeValue = document.querySelector("#volume-value");
  const meterFill = document.querySelector("#meter-fill");
  const meterValue = document.querySelector("#meter-value");
  const stageElement = document.querySelector(".stage");
  const stageStatusLabel = document.querySelector("#stage-status-label");
  const stageBpm = document.querySelector("#stage-bpm");
  const bpmLabel = document.querySelector("#bpm-label");
  const beatLights = [...document.querySelectorAll("#beat-lights i")];
  const stage = new MixStage(document.querySelector("#stage-canvas"), document.querySelector("#room-glow"));
  const eqBands = ["low", "mid", "high"];
  const scheduleAhead = 0.025;
  let audio;
  let meterPeak = 0;
  let shownBeat = -1;

  function clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
  }

  function formatTime(seconds) {
    const tenths = Math.floor(seconds * 10);
    const minutes = Math.floor(tenths / 600);
    const time = String(Math.floor(tenths / 10) % 60).padStart(2, "0");
    return `${minutes}:${time}.${tenths % 10}`;
  }

  function setRangeFill(input) {
    const span = Number(input.max) - Number(input.min);
    const fraction = (input.valueAsNumber - Number(input.min)) / span;
    input.style.setProperty("--range-progress", `${fraction * 100}%`);
  }

  function waveformPeaks(buffer) {
    const count = Math.min(1000, buffer.length);
    const channels = Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, index) => buffer.getChannelData(index));
    const peaks = new Float32Array(count);
    for (let bin = 0; bin < count; bin++) {
      const start = Math.floor(bin * buffer.length / count);
      const end = Math.floor((bin + 1) * buffer.length / count);
      const stride = Math.max(1, Math.floor((end - start) / 128));
      for (const channel of channels) {
        for (let sample = start; sample < end; sample += stride) {
          peaks[bin] = Math.max(peaks[bin], Math.abs(channel[sample]));
        }
      }
    }
    return peaks;
  }

  async function decodeTrack(bytes) {
    let data = bytes;
    if (ArrayBuffer.isView(bytes)) {
      data = bytes.byteLength === bytes.buffer.byteLength
        ? bytes.buffer
        : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    }
    const picture = albumPicture(data);
    let buffer;
    try {
      buffer = await getAudio().context.decodeAudioData(data);
    } catch {
      throw new Error("Couldn’t decode this audio. Try another track, MP3 or WAV file.");
    }
    return {buffer,picture};
  }

  async function fillDecks(targets,files,current,progress) {
    const versions = targets.map(d=>d.loadVersion);
    const valid = () => current() && !autoSet && !startingSet && !stemJob &&
      targets.every((d,i)=>!d.voice && !d.loading && d.loadVersion===versions[i]);
    const prepared = [];
    for (const [i,file] of files.entries()) {
      if (!valid()) throw Error("Stop Auto DJ and pause the destination decks before loading.");
      progress("Preparing "+(i+1)+" of "+files.length+" · "+file.name);
      try {
        const {bytes,...metadata} = await localAudio(file);
        if (!current()) return;
        const {buffer,picture} = await decodeTrack(bytes);
        prepared.push({...metadata,buffer,picture});
      } catch {
        throw Error("Could not open "+file.name+". Decks unchanged.");
      }
    }
    if (!valid()) throw Error("Decks changed while preparing. Select the files again.");
    // Commit together only after all files decode and the destinations are still paused.
    prepared.forEach(({picture,...track},i)=>{
      targets[i].load({...track,art:picture && URL.createObjectURL(picture)});
    });
    status.textContent = "Loaded "+targets.map(d=>d.letter+" · "+d.track.title).join(" / ")+". Ready to mix.";
  }

  class Deck {
    constructor(letter, initialLevel) {
      this.letter = letter;
      this.position = 0;
      this.cue = 0;
      this.rate = 1;
      this.loop = false;
      this.loadVersion = 0;
      this.loading = false;
      this.previewPosition = null;

      this.root = deckTemplate.content.firstElementChild.cloneNode(true);
      this.root.dataset.deck = letter;
      this.root.setAttribute("aria-label", `Deck ${letter}`);
      this.ui = Object.fromEntries(Array.from(this.root.querySelectorAll("[data-part]"), element => [element.dataset.part, element]));
      this.ui.letter.textContent = letter;
      this.ui.key.setAttribute("aria-label", `Musical key for Deck ${letter}`);
      for (const minor of [false, true]) {
        noteNames.forEach((_, root) => {
          this.ui.key.add(new Option(keyName({ root, minor }), String(root + (minor ? 12 : 0))));
        });
      }
      this.ui.key.addEventListener("change", refreshPhrases);
      this.ui.load.setAttribute("aria-label", `Load track for Deck ${letter}`);
      this.ui.unload.setAttribute("aria-label", `Unload Deck ${letter}`);
      this.ui.emptyAction.setAttribute("aria-label", `Choose music for Deck ${letter}`);
      this.ui.seek.setAttribute("aria-label", `Seek Deck ${letter}`);
      this.ui.level.value = initialLevel;
      this.ui.sync.hidden = letter === "A";
      deckRack.append(this.root);
      this.disc = createTurntable(this);
      this.effects = createEffects(this);
      this.pads = createPads(this, () => audio?.context.currentTime ?? 0, formatTime);
      this.stemControls = createStemControls(this, () => this.updateStems());
      this.ui.stemQuality.addEventListener("change", () => {
        if (!this.track || this.track.stems) return;
        this.ui.stemStatus.textContent = stemMode(this.ui)==="studio"
          ? "Two local passes for cleaner vocals. Allow extra time or prepare before your set."
          : "Process the full track locally for manual mixing.";
      });
      this.ui.separate.addEventListener("click", () => this.prepareStems());
      this.ui.resetStems.addEventListener("click", () => this.resetStems());
      this.ui.remember.checked = rememberStems;
      this.ui.remember.addEventListener("change", () => {
        rememberStems = this.ui.remember.checked;
        for (const deck of decks) deck.ui.remember.checked = rememberStems;
        try { localStorage.setItem("rememberStems", String(rememberStems)); } catch {}
      });
      this.ui.clearCache.addEventListener("click", async () => {
        if (stemJob || clearingCache || !confirm("Clear saved stems for all decks? Loaded tracks and original files will stay available.")) return;
        clearingCache = true;
        updateMixButton();
        try {
          await stemCache.clear();
          await refreshCache();
          this.ui.stemStatus.textContent = "Saved stems cleared. Loaded audio is unchanged.";
        } catch {
          this.ui.stemStatus.textContent = "Couldn’t clear saved stems.";
        } finally {
          clearingCache = false;
          updateMixButton();
        }
      });

      this.ui.load.addEventListener("click", () => picker.open(this));
      this.ui.emptyAction.addEventListener("click", () => picker.open(this));
      this.ui.unload.addEventListener("click", () => {
        this.load(null);
        status.textContent = `Unloaded Deck ${letter}.`;
      });
      this.ui.credits.addEventListener("click", () => picker.showCredits(this.track.credits));
      this.root.addEventListener("dragover", event => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        this.root.classList.add("dragging");
      });
      this.root.addEventListener("dragleave", event => {
        if (!this.root.contains(event.relatedTarget)) this.root.classList.remove("dragging");
      });
      this.root.addEventListener("drop", async event => {
        event.preventDefault();
        this.root.classList.remove("dragging");
        if (event.dataTransfer.files.length>1) {
          picker.batch(this,Array.from(event.dataTransfer.files));
          return;
        }
        const [file] = event.dataTransfer.files;
        if (!file) return;
        try {
          await this.importTrack(() => localAudio(file));
        } catch (error) {
          status.textContent = error.message;
        }
      });
      this.ui.play.addEventListener("click", async () => {
        if (this.voice) {
          this.pause(audio.context.currentTime);
          updateMixButton();
        } else {
          await withAudio(when => this.play(when));
        }
      });
      this.ui.cue.addEventListener("click", () => {
        this.pause(audio?.context.currentTime);
        this.seek(this.cue);
        updateMixButton();
      });
      this.ui.loop.addEventListener("click", () => this.toggleLoop());
      this.ui.sync.addEventListener("click", () => this.syncTo(decks[0]));
      this.ui.beat.addEventListener("click", () => {
        sampler.stopFor(this);
        this.pads.exit();
        this.cue = this.positionAt(audio?.context.currentTime);
        this.hasCue = true;
        refreshPhrases();
        this.alignOnPlay = false;
        this.drawWaveform();
        status.textContent = `Deck ${letter} cue and first beat set to ${formatTime(this.cue)}.`;
      });
      this.ui.bpm.addEventListener("change", () => {
        sampler.stopFor(this);
        this.pads.exit();
        const value = this.ui.bpm.valueAsNumber;
        this.manualBpm = Number.isFinite(value) ? clamp(value, 40, 300) : null;
        this.ui.bpm.value = this.manualBpm ?? "";
        this.choosePhrases();
        this.alignOnPlay = false;
        this.drawWaveform();
        if (this.letter === "A") updateStageBpm();
      });
      this.ui.seek.addEventListener("input", () => {
        this.previewPosition = this.ui.seek.valueAsNumber;
        this.renderPosition();
      });
      this.ui.seek.addEventListener("change", () => this.seek(this.ui.seek.valueAsNumber));
      this.ui.seek.addEventListener("pointercancel", () => {
        this.previewPosition = null;
        this.renderPosition();
      });
      this.ui.tempo.addEventListener("input", () => {
        this.alignOnPlay = false;
        this.setRate(1 + this.ui.tempo.valueAsNumber / 100);
      });
      for (const control of ["level", ...eqBands]) {
        this.ui[control].addEventListener("input", () => this.updateChannel());
      }
      this.waveformObserver = new ResizeObserver(() => this.drawWaveform());
      this.waveformObserver.observe(this.ui.waveform);
      this.updateChannel();
    }

    get duration() {
      return this.track?.buffer.duration ?? 0;
    }

    // All parts get the same audio-clock timestamp. Retarget a moving fader
    // from its instantaneous value, even if another input arrives mid-ramp.
    updateStems(immediate = false) {
      const voice = this.voice;
      if (!voice?.stemGains) return;
      const soloing = Object.values(this.stemControls).some(control => control.solo);
      const when = Math.max(voice.stemStart, audio.context.currentTime + 0.004);
      const end = when + 0.032;
      const fade = (gain, target) => {
        const previous = voice.stemTargets.get(gain);
        voice.stemTargets.set(gain, target);
        if (immediate) {
          gain.value = target;
          return;
        }
        if (when < voice.stemFadeEnd) {
          gain.cancelAndHoldAtTime(when);
        } else {
          // Without an anchor, a Web Audio ramp can begin at the previous
          // event (or time zero), jumping ahead on the first rendered frame.
          gain.setValueAtTime(previous, when);
        }
        gain.linearRampToValueAtTime(target, end);
      };
      const original = !this.track?.stems || Object.values(this.stemControls)
        .every(control => stemGain(control, soloing) === 1);
      fade(voice.dry.gain, original ? 1 : 0);
      for (const [key, gain] of Object.entries(voice.stemGains)) {
        fade(gain.gain, original ? 0 : stemGain(this.stemControls[key], soloing));
      }
      voice.stemFadeEnd = immediate ? 0 : end;
      return end;
    }

    attachStems(when, offset) {
      const voice = this.voice;
      if (!voice?.dry || voice.stemGains || offset >= this.duration) return;
      voice.stemStart = when;
      voice.stemGains = {};
      voice.stemTargets = new Map();
      for (const [key, buffer] of Object.entries(this.track.stems)) {
        const node = audio.context.createBufferSource();
        node.buffer = buffer;
        this.pads.configure(node);
        node.playbackRate.value = this.rate;
        const gain = voice.stemGains[key] = audio.context.createGain();
        gain.gain.value = 0;
        node.connect(gain).connect(voice.envelope);
        voice.sources.push(node);
        node.start(when, offset);
      }
      this.updateStems(true);
    }

    resetStems() {
      for (const control of Object.values(this.stemControls)) {
        Object.assign(control, { level: 100, muted: false, solo: false });
        control.render();
      }
      return this.updateStems();
    }

    renderStems() {
      const ready = Boolean(this.track?.stems);
      const running = stemJob?.deck === this;
      const ui = this.ui;
      ui.stemBadge.textContent = running ? "Preparing" : ready ? "Ready" : "AI";
      ui.separate.disabled = clearingCache || !this.track || Boolean(stemJob && !running && !ready);
      ui.clearCache.disabled = ui.remember.disabled = Boolean(stemJob) || clearingCache;
      ui.separate.textContent = running ? "Cancel" : ready ? "Remove stems" : "Separate track";
      ui.stemControls.hidden = ui.resetStems.hidden = !ready;
      ui.stemProgress.hidden = !running;
      ui.qualityLabel.hidden = ready;
      ui.stemQuality.disabled = running;
    }

    async prepareStems() {
      if (stemJob?.deck === this) return stemJob.controller.abort();
      const { track, ui } = this;
      if (!track || startingSet || autoSet) return;
      if (track.stems) {
        delete track.stems;
        track.prepared = null;
        const end = this.resetStems();
        if (this.voice?.stemGains) {
          // The original source never stops. Release only the muted layers.
          for (const node of this.voice.sources.splice(1)) {
            node.onended = () => node.disconnect();
            node.stop(end + 0.005);
          }
          delete this.voice.stemGains;
          delete this.voice.stemTargets;
        }
        ui.stemStatus.textContent = "Original audio restored.";
        this.renderStems();
        return;
      }
      if (stemJob) return;
      const { buffer } = track;
      const { sampleRate, length, numberOfChannels } = buffer;
      if (numberOfChannels > 2 || length * numberOfChannels * 16 > 512 * 1024 ** 2) {
        ui.stemStatus.textContent = "Choose a shorter mono or stereo track. Stems can use up to 512 MB per deck.";
        return;
      }
      const controller = new AbortController();
      const { signal } = controller;
      signal.addEventListener("abort", () => window.musicSources.cancelStems(), { once: true });
      stemJob = { controller, deck: this };
      updateMixButton();
      let cacheFailed = false, restored = 0;
      try {
        const quality = stemMode(ui);
        const windows = stemWindows(length, sampleRate, quality);
        const stems = {};
        for (const key of Object.keys(stemNames)) {
          stems[key] = audio.context.createBuffer(numberOfChannels, length, sampleRate);
        }
        ui.stemProgress.max = windows.length;
        for (const [i, chunk] of windows.entries()) {
          ui.stemProgress.value = i;
          ui.stemStatus.textContent = `Separating locally · Part ${i + 1} of ${windows.length}`;
          const channels = Array.from({ length: numberOfChannels }, (_, channel) =>
            buffer.getChannelData(channel).slice(chunk.start, chunk.end));
          let id, result;
          if (rememberStems && !cacheFailed) {
            try {
              id = await stemCache.key(channels, sampleRate, quality);
              result = await stemCache.get(id);
              if (result) restored++;
            } catch { cacheFailed = true; }
          }
          signal.throwIfAborted();
          if (!result) {
            result = await inferStems(channels,sampleRate,quality,signal,phase => {
              if (signal.aborted) return;
              ui.stemStatus.textContent = "Studio · Part " + (i+1) + "/" + windows.length + " · " + phase;
              ui.stemProgress.value = i + (phase.startsWith("Pass 2") ? 0.5 : phase==="Cleaning vocals" ? 0.95 : 0);
            });
            signal.throwIfAborted();
            if (result && id && !cacheFailed) {
              try { await stemCache.put(id, result); } catch { cacheFailed = true; }
            }
          }
          signal.throwIfAborted();
          if (!result) throw new Error("Stem separation failed");
          writeStemWindow(buffer, stems, result, chunk);
        }
        track.stems = stems;
        track.prepared = null;
        if (this.voice) {
          const when = Math.max(this.startedAt, audio.context.currentTime + scheduleAhead);
          this.attachStems(when, this.positionAt(when));
        }
        const info = cacheFailed ? "Disk cache unavailable. Ready in memory." :
          restored ? `Reused ${restored} of ${windows.length} parts.` : "Other includes remaining instruments";
        ui.stemStatus.textContent = (quality==="studio" ? "Studio · " : "") + "M mute · S solo · " + info;
      } catch {
        if (this.track === track) ui.stemStatus.textContent = signal.aborted
          ? "Cancelled. Original audio is ready."
          : "Couldn’t separate this track. Retry or use the original audio.";
      } finally {
        stemJob = null;
        if (rememberStems) refreshCache();
        updateMixButton();
      }
    }

    get bpm() {
      return this.manualBpm ?? this.track?.beat?.bpm;
    }

    get musicalKey() {
      if (!this.ui.key.value) return this.track?.analysis?.key;
      const value = Number(this.ui.key.value);
      return { root: value % 12, minor: value >= 12 };
    }

    get beatOrigin() {
      return this.hasCue ? this.cue : this.track?.beat?.offset || 0;
    }

    async importTrack(read, current = () => true) {
      if (autoSet?.performance) throw Error("Stop the performance before replacing a deck.");
      const version = ++this.loadVersion;
      const valid = () => version === this.loadVersion && current();
      this.ui.loadLabel.textContent = "Loading…";
      this.loading = true;
      updateMixButton();
      try {
        const { bytes, ...metadata } = await read();
        if (!valid()) return false;
        const {buffer,picture} = await decodeTrack(bytes);
        if (!valid()) return false;
        this.load({ ...metadata, buffer, art: picture && URL.createObjectURL(picture) });
        status.textContent = `Loaded ${metadata.title} on Deck ${this.letter}.`;
        return true;
      } catch (error) {
        if (!valid()) return false;
        throw error;
      } finally {
        if (version === this.loadVersion) {
          this.loading = false;
          this.ui.loadLabel.textContent = "Load track";
          updateMixButton();
        }
      }
    }

    analyze(track) {
      const { buffer } = track;
      const finish = analysis => {
        if (this.track !== track) return;
        this.worker?.terminate();
        this.worker = null;
        track.analysis = analysis;
        this.ui.key.options[0].text = analysis?.key ? `Auto · ${keyName(analysis.key)}` : "Auto · Unknown";
        track.beat = analysis?.beat ?? null;
        document.getElementById("sets-dialog").dispatchEvent(new Event("analysis-ready"));
        this.choosePhrases();
        this.drawWaveform();
        updateStageBpm();
        updateMixButton();
      };
      try {
        this.worker = new Worker("analysis-worker.js");
        this.worker.onmessage = event => finish(event.data);
        this.worker.onerror = () => finish(null);
        const samples = analysisSamples(buffer);
        this.worker.postMessage({ samples, sampleRate: buffer.sampleRate }, [samples.buffer]);
      } catch {
        finish(null);
      }
    }

    choosePhrases() {
      const track = this.track;
      track.picks = pickPhrases(track.analysis, this.bpm, this.duration);
      this.ui.bpm.placeholder = track.beat ? track.beat.bpm.toFixed(1) : "—";
      refreshPhrases();
    }

    load(track) {
      monitor.stop(this);
      if (stemJob?.deck === this) stemJob.controller.abort();
      startingSet?.abort();
      if (autoSet) finishSet(false);
      this.worker?.terminate();
      this.worker = null;
      this.loadVersion++;
      this.loading = false;
      this.pause(audio?.context.currentTime);
      if (this.track?.art) URL.revokeObjectURL(this.track.art);
      setCover(this.ui.vinyl.firstElementChild, track);
      this.track = track;
      this.pads.reset();
      this.resetStems();
      this.ui.stemStatus.textContent = track ? "Process the full track locally for manual mixing." : "Load a track to isolate its parts.";
      this.disc.reset();
      this.manualBpm = null;
      this.loop = false;
      this.position = 0;
      this.cue = 0;
      this.hasCue = false;
      this.previewPosition = null;
      this.alignOnPlay = false;
      this.peaks = track ? waveformPeaks(track.buffer) : null;
      this.root.dataset.loaded = Boolean(track);
      this.ui.emptyAction.hidden = Boolean(track);
      this.ui.unload.hidden = !track;
      this.ui.credits.hidden = !track?.credits;
      for (const control of ["play", "cue", "loop", "sync", "beat", "bpm", "tempo", "seek"]) {
        this.ui[control].disabled = !track;
      }
      this.ui.title.textContent = track?.title || "No track loaded";
      this.ui.title.title = track?.title || "";
      this.ui.subtitle.textContent = track?.subtitle || "Drop a file or select the record";
      this.ui.subtitle.title = track?.subtitle || "";
      this.ui.bpm.value = "";
      this.ui.key.value = "";
      this.ui.key.disabled = !track;
      this.ui.key.options[0].text = track ? "Analyzing…" : "Auto";
      this.ui.bpm.placeholder = "—";
      if (track) this.analyze(track);
      refreshPhrases();
      this.ui.seek.max = this.duration || 1;
      this.ui.loadLabel.textContent = "Load track";
      this.ui.duration.textContent = formatTime(this.duration);
      this.setRate(1);
      this.drawWaveform();
      this.renderTransport();
      this.renderPosition();
      updateMixButton();
    }

    connect(context, mixBus) {
      const low = context.createBiquadFilter();
      low.type = "lowshelf";
      low.frequency.value = 220;
      const mid = context.createBiquadFilter();
      mid.type = "peaking";
      mid.frequency.value = 1100;
      mid.Q.value = 0.85;
      const high = context.createBiquadFilter();
      high.type = "highshelf";
      high.frequency.value = 3800;
      const level = context.createGain();
      const fader = context.createGain();
      low.connect(mid).connect(high);
      this.effects.connect(context, high, level);
      level.connect(fader).connect(mixBus);
      this.channel = { low, mid, high, level, fader };
      this.updateChannel();
    }

    updateChannel() {
      const level = this.ui.level.valueAsNumber;
      this.ui.levelValue.textContent = `${level}%`;
      this.ui.level.setAttribute("aria-valuetext", `${level}%`);
      setRangeFill(this.ui.level);
      this.setChannelGain("level", level / 100);
      for (const band of eqBands) {
        const value = this.ui[band].valueAsNumber;
        this.ui[`${band}Value`].textContent = `${value > 0 ? "+" : ""}${value}`;
        this.ui[band].setAttribute("aria-valuetext", `${value} dB`);
        setRangeFill(this.ui[band]);
        this.setChannelGain(band, value);
      }
    }

    setChannelGain(control, gain) {
      if (this.channel) this.channel[control].gain.setTargetAtTime(gain, audio.context.currentTime, 0.008);
    }

    positionAt(when = 0) {
      if (!this.voice) return this.position;
      const position = this.pads.position(this.position + Math.max(0, when - this.startedAt) * this.rate);
      if (this.voice.phrases) {
        return phrasePosition(this.voice.phrases, when - this.voice.origin, this.rate);
      }
      return this.loop ? position % this.duration : Math.min(position, this.duration);
    }

    get audible() {
      return Boolean(this.voice && (!autoSet || audio.context.currentTime >= this.startedAt));
    }

    play(when) {
      if (this.voice || !this.track) return;
      let offset = this.position >= this.duration ? 0 : this.position;
      const reference = decks[0];
      if (this.alignOnPlay && reference.voice && this.bpm && reference.bpm) {
        if (Math.abs(this.bpm * this.rate - reference.bpm * reference.rate) < 0.001) {
          offset = this.alignedPosition(reference, when, offset);
        }
      }
      this.alignOnPlay = false;
      this.startVoice(when, offset);
    }

    startVoice(when, position, endPosition = this.duration, phrase = null, stopTime = null, leadIn = 0, fadeOut = 0.006) {
      monitor.stop(this);
      const context = audio.context;
      const source = context.createBufferSource();
      const manual = !phrase && !autoSet;
      source.buffer = phrase?.performanceBuffer ?? phrase?.rendered ?? this.track.buffer;
      source.loop = this.loop;
      if (phrase) {
        source.loop = true;
        source.loopStart = phrase.rendered ? 0 : phrase.offset;
        source.loopEnd = phrase.rendered ? phrase.rendered.duration : phrase.offset + phrase.length;
      }
      source.playbackRate.value = phrase?.rendered ? 1 : this.rate;
      const begin = when - leadIn;
      const envelope = context.createGain();
      envelope.gain.setValueAtTime(0, begin);
      envelope.gain.linearRampToValueAtTime(1, leadIn ? when : when + 0.006);
      envelope.connect(this.channel.low);
      const sources = [source];
      const voice = { source, sources, envelope, start: begin };
      if (manual) {
        voice.dry = context.createGain();
        source.connect(voice.dry).connect(envelope);
      } else if (phrase?.curves) {
        const origin = when - phrase.start;
        voice.layerLevels = {};
        for (const [key, points] of Object.entries(phrase.curves)) {
          const node = key === "vocals" ? source : context.createBufferSource();
          if (node !== source) {
            node.buffer = phrase.layers[key];
            node.loop = true;
            sources.push(node);
          }
          const level = context.createGain();
          voice.layerLevels[key] = level.gain;
          level.gain.value = 0;
          points.forEach(([time, value], i) => {
            if (i % 2) level.gain.linearRampToValueAtTime(value, origin + time);
            else level.gain.setValueAtTime(value, origin + time);
          });
          node.connect(level).connect(envelope);
        }
      } else source.connect(envelope);
      source.onended = () => {
        for (const node of sources) node.disconnect();
        envelope.disconnect();
        if (this.voice !== voice) return;
        sampler.stopFor(this);
        this.position = voice.phrases ? this.positionAt(stopTime) : endPosition;
        this.voice = null;
        this.renderPosition();
        this.renderTransport();
        if (autoSet?.performance) autoSet.advance(this);
        if (autoSet && autoSet.every(item => !item.deck.voice)) {
          finishSet(true);
          return;
        }
        updateMixButton();
      };

      const lastSample = this.duration - 1 / source.buffer.sampleRate;
      this.position = clamp(position, 0, lastSample);
      this.startedAt = when;
      this.voice = voice;
      for (const node of sources) {
        let offset = phrase?.rendered ? (phrase.phase ?? 0) / this.rate % source.buffer.duration : this.position;
        if (leadIn) {
          // Roll the incoming loop back by the fade length. Its intended sample
          // reaches the downbeat exactly as the outgoing voice reaches zero.
          const span = source.loopEnd-source.loopStart;
          const phase = offset-source.loopStart-leadIn*source.playbackRate.value;
          offset = source.loopStart + ((phase % span) + span) % span;
        }
        node.start(begin,offset);
      }
      if (manual && this.track.stems) this.attachStems(when, this.position);
      if (phrase) {
        envelope.gain.setValueAtTime(1, stopTime - fadeOut);
        envelope.gain.linearRampToValueAtTime(0, stopTime);
        for (const node of sources) node.stop(stopTime);
      } else if (endPosition < this.duration) source.stop(when + (endPosition - this.position) / this.rate);
      this.renderTransport();
    }

    releaseVoice(when) {
      sampler.stopFor(this);
      const voices = this.voice.segments || [this.voice];
      this.voice = null;
      for (const { source, sources = [source], envelope, start } of voices) {
        envelope.gain.cancelAndHoldAtTime(when);
        if (start >= when) {
          envelope.gain.setValueAtTime(0, when);
          for (const node of sources) node.stop(when);
          continue;
        }
        envelope.gain.setTargetAtTime(0, when, 0.003);
        for (const node of sources) node.stop(when + 0.015);
      }
    }

    pause(when) {
      this.disc.cancel();
      this.pads.exit();
      if (!this.voice) return;
      this.position = this.positionAt(when);
      this.releaseVoice(when);
      this.renderTransport();
      this.renderPosition();
    }

    seek(position) {
      this.disc.cancel();
      this.pads.exit();
      this.previewPosition = null;
      this.alignOnPlay = false;
      if (this.voice) {
        const when = audio.context.currentTime + scheduleAhead;
        this.releaseVoice(when);
        this.startVoice(when, position);
      } else {
        this.position = clamp(position, 0, this.duration);
      }
      this.renderPosition();
    }

    toggleLoop() {
      this.pads.exit();
      if (this.voice) {
        const now = audio.context.currentTime;
        this.position = this.positionAt(now);
        this.startedAt = Math.max(this.startedAt, now);
        for (const node of this.voice.sources) node.loop = !this.loop;
      }
      this.loop = !this.loop;
      this.renderTransport();
    }

    setRate(rate) {
      this.pads.rebase(audio?.context.currentTime ?? 0);
      if (this.voice) {
        const now = audio.context.currentTime;
        this.position = this.positionAt(now);
        this.startedAt = Math.max(this.startedAt, now);
        for (const node of this.voice.sources) node.playbackRate.setValueAtTime(rate, now);
      }
      if (this.voice && this.rate!==rate) sampler.stopFor(this);
      this.rate = rate;
      const percentage = (rate - 1) * 100;
      const display = `${percentage > 0.05 ? "+" : ""}${percentage.toFixed(1)}%`;
      this.ui.tempo.value = percentage.toFixed(1);
      this.ui.tempoValue.textContent = display;
      this.ui.tempo.setAttribute("aria-valuetext", display);
      setRangeFill(this.ui.tempo);
      if (this.letter === "A") updateStageBpm();
    }

    alignedPosition(reference, when, position) {
      const referenceBeat = (reference.positionAt(when) - reference.beatOrigin) * reference.bpm / 60;
      const phase = referenceBeat - Math.floor(referenceBeat);
      const beatLength = 60 / this.bpm;
      const nearestBeat = Math.round((position - this.beatOrigin) / beatLength - phase);
      let aligned = this.beatOrigin + (nearestBeat + phase) * beatLength;
      if (aligned < 0) aligned += beatLength;
      if (aligned >= this.duration) aligned -= beatLength;
      return clamp(aligned, 0, this.duration);
    }

    syncTo(reference) {
      this.pads.exit();
      if (!reference.track) {
        status.textContent = "Load a track on Deck A to use it as the sync reference.";
        return;
      }
      if (!this.bpm || !reference.bpm) {
        status.textContent = `Enter the track BPM on Decks A and ${this.letter} to sync them.`;
        return;
      }
      const target = reference.bpm * reference.rate;
      const rate = target / this.bpm;
      if (rate < 0.5 || rate > 1.5) {
        status.textContent = `Matching Deck A’s ${target.toFixed(1)} BPM is outside Deck ${this.letter}’s tempo range.`;
        return;
      }

      if (this.voice && reference.voice) {
        const when = audio.context.currentTime + scheduleAhead;
        const offset = this.alignedPosition(reference, when, this.positionAt(when));
        this.releaseVoice(when);
        this.setRate(rate);
        this.startVoice(when, offset);
      } else {
        this.setRate(rate);
      }
      this.alignOnPlay = !this.voice;
      status.textContent = `Deck ${this.letter} matched Deck A at ${target.toFixed(1)} BPM.`;
    }

    renderTransport() {
      if (!this.voice) this.effects.reset();
      else this.effects.render();
      const playing = this.audible;
      this.root.dataset.playing = playing;
      this.ui.play.setAttribute("aria-label", `${playing ? "Pause" : "Play"} Deck ${this.letter}`);
      this.ui.playLabel.textContent = playing ? "Pause" : "Play";
      this.ui.loop.setAttribute("aria-pressed", this.loop);
    }

    renderPosition() {
      this.effects.tick();
      const position = this.previewPosition ?? this.positionAt(audio?.context.currentTime);
      this.disc.render(position);
      if (!document.fullscreenElement) this.drawDetail(position);
      this.ui.waveform.style.setProperty("--position", `${this.duration ? position * 100 / this.duration : 0}%`);
      if (this.previewPosition === null) this.ui.seek.value = position;
      const display = formatTime(position);
      if (this.ui.time.textContent !== display) {
        this.ui.time.textContent = display;
        this.ui.seek.setAttribute("aria-valuetext", display);
      }
    }

    drawDetail(position) {
      const { detail } = this.ui;
      const analysis = this.track?.analysis;
      const visible = !!analysis?.frames.length && !stage.motion.matches;
      if (detail.hidden === visible) detail.hidden = !visible;
      if (!visible) return;
      const { frames, frameTime } = analysis;
      const ctx = detail.getContext("2d");
      const w = detail.width, h = detail.height;
      const span = this.bpm ? 16 * 60 / this.bpm : 8;
      const start = position - span / 2;
      const x = t => (t - start) * w / span;
      ctx.clearRect(0, 0, w, h);
      const step = frameTime * w / span;
      for (let i = Math.max(0, Math.floor(start / frameTime)); i < Math.min(frames.length, (start + span) / frameTime); i++) {
        const { bass, body, highs, level } = frames[i];
        const a = Math.min(16, Math.sqrt(level) * 23);
        ctx.fillStyle = highs > Math.max(bass, body) ? "#ffd38b" : bass > body ? "#ffa2d7" : "#78e7ff";
        ctx.fillRect(x(i * frameTime), h / 2 - a, Math.max(1, step - 0.65), a * 2);
      }
      if (this.bpm) {
        const beat = 60 / this.bpm;
        const phase = this.beatOrigin;
        for (let n = Math.ceil((start - phase) / beat); n * beat + phase < start + span; n++) {
          ctx.fillStyle = n % 4 ? "#ffffff55" : "#ffffffbb";
          ctx.fillRect(x(n * beat + phase), 0, 1, n % 4 ? 4 : 9);
        }
      }
      const mark = (time, label, color) => {
        if (!(time >= start && time <= start + span)) return;
        ctx.fillStyle = color;
        ctx.fillRect(x(time), 0, 1, h);
        ctx.fillRect(x(time), 0, 31, 12);
        ctx.fillStyle = "#16132d";
        ctx.font = "bold 9px sans-serif";
        ctx.fillText(label, x(time) + 2, 9);
      };
      mark(this.track.picks?.[0]?.drop?.offset, "DROP", "#ffbd82");
      if (this.hasCue) mark(this.cue, "CUE", "#86ffdf");
      ctx.fillStyle = "white";
      ctx.fillRect(w / 2 - 1, 0, 2, h);
    }

    drawWaveform() {
      this.drawDetail(this.previewPosition ?? this.positionAt(audio?.context.currentTime));
      const width = this.ui.canvas.clientWidth;
      const height = this.ui.canvas.clientHeight;
      if (!width || !height || !this.peaks) return;
      const scale = Math.min(window.devicePixelRatio || 1, 2);
      this.ui.canvas.width = Math.round(width * scale);
      this.ui.canvas.height = Math.round(height * scale);
      const context = this.ui.canvas.getContext("2d");
      const color = getComputedStyle(this.root).getPropertyValue(`--deck-${this.letter.toLowerCase()}`).trim();
      context.scale(scale, scale);

      const center = height / 2;
      const barSpacing = this.bpm ? (240 / this.bpm) * width / this.duration : 32;
      const spacing = barSpacing * Math.max(1, Math.ceil(23 / barSpacing));
      const marker = this.beatOrigin * width / this.duration;
      this.ui.waveform.style.setProperty("--cue-position", `${this.cue * 100 / this.duration}%`);
      context.fillStyle = "#ffffff16";
      context.fillRect(0, center, width, 1);
      for (let x = marker % spacing; x < width; x += spacing) context.fillRect(x, 0, 1, height);

      const fill = context.createLinearGradient(0, 0, 0, height);
      fill.addColorStop(0, `${color}56`);
      fill.addColorStop(0.5, color);
      fill.addColorStop(1, `${color}56`);
      context.fillStyle = fill;
      const counts = Math.max(1, Math.floor(width / 3));
      const maximum = Math.max(...this.peaks, 0.05);
      for (let bar = 0; bar < counts; bar++) {
        const start = Math.floor(bar * this.peaks.length / counts);
        const end = Math.floor((bar + 1) * this.peaks.length / counts);
        const peak = Math.max(...this.peaks.subarray(start, Math.max(start + 1, end)));
        const amplitude = Math.max(1.2, (peak / maximum) ** 0.76 * (center - 7));
        context.fillRect(bar * width / counts, center - amplitude, 2, amplitude * 2);
      }
    }
  }

  const decks = [new Deck("A", 90), new Deck("B", 82), new Deck("C", 65)];
  installMidi(decks);
  const monitor = installMonitor(decks, () => audio?.context.currentTime ?? 0);
  refreshCache();
  const picker = createMusicPicker(decks,fillDecks);
  const library = createLibrary(decks, picker);

  function refreshPhrases() {
    energy.hidden = !usesPhrases();
    const loaded = decks.filter(deck => deck.track);
    for (const deck of decks) {
      const { phrase, waveform } = deck.ui;
      phrase.textContent = "";
      phrase.title = "";
      waveform.style.removeProperty("--drop-position");
      waveform.style.removeProperty("--phrase-length");
      if (!deck.track || !usesPhrases()) continue;
      if (deck.worker) {
        phrase.textContent = "Analyzing…";
        continue;
      }
      const role = loaded.indexOf(deck);
      const pick = deck.track.picks?.[role];
      const bpm = deck.bpm;
      const label = deck.hasCue ? "Cue" : ["Groove", "Break", "Hook"][role];
      if (!deck.hasCue && !pick) {
        phrase.textContent = bpm ? `${Math.round(bpm)} BPM` : "Set BPM";
        continue;
      }
      const offset = deck.hasCue ? deck.cue : pick.offset;
      const duration = Math.min(deck.duration - offset, (pick?.bars || 8) * 240 / (bpm || 120));
      waveform.style.setProperty("--phrase-start", `${offset * 100 / deck.duration}%`);
      waveform.style.setProperty("--phrase-length", `${duration * 100 / deck.duration}%`);
      if (!deck.hasCue && pick.drop) {
        waveform.style.setProperty("--drop-position", `${pick.drop.offset * 100 / deck.duration}%`);
        phrase.title = `Bass drop at ${formatTime(pick.drop.offset)} · plays in the final section`;
      }
      const uncertain = !deck.manualBpm && deck.track.beat?.uncertain;
      const tempo = bpm ? (uncertain ? "≈" : "") + Math.round(bpm) + " BPM" : "";
      const key = deck.musicalKey;
      phrase.textContent = [label + " " + formatTime(offset), tempo, key && keyName(key)].filter(Boolean).join(" · ");
      if (uncertain) phrase.title += " Check the estimated tempo in EQ & tempo. Only one section supported it.";
    }
  }

  function getAudio() {
    if (audio) return audio;
    const context = new AudioContext();
    const mixBus = context.createGain();
    const master = context.createGain();
    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -8;
    compressor.ratio.value = 12;
    const analyser = context.createAnalyser();
    analyser.fftSize = 2048;
    analyser.minDecibels = -82;
    analyser.maxDecibels = -14;
    analyser.smoothingTimeConstant = 0.33;
    const dropGain = context.createGain();
    mixBus.connect(dropGain).connect(master).connect(compressor).connect(analyser).connect(context.destination);
    audio = {
      context, mixBus, master, analyser, dropGain,
      meterSamples: new Float32Array(analyser.fftSize),
      spectrum: new Uint8Array(analyser.frequencyBinCount),
      hzPerBin: context.sampleRate / analyser.fftSize
    };
    for (const deck of decks) deck.connect(context, mixBus);
    updateCrossfade();
    updateMasterVolume();
    return audio;
  }

  async function withAudio(action) {
    try {
      const { context } = getAudio();
      if (context.state !== "running") await context.resume();
      await action(context.currentTime + scheduleAhead);
      updateMixButton();
    } catch {
      status.textContent = "Audio playback couldn’t start. Try Play again.";
    }
  }

  function updateBeatLights() {
    const reference = decks[0];
    let beat = -1;
    if (autoSet?.mashup) {
      let elapsed = audio.context.currentTime - autoSet.origin;
      if (autoSet.performance?.queue && elapsed>=0) {
        const event = autoSet.performance.events.findLast(e=>e.start<=elapsed);
        if (autoSet.tempo!==event.bpm) {
          autoSet.tempo=event.bpm;
          updateStageBpm();
        }
        elapsed -= event.start + ((event.track.offset || 0)-event.offset)/event.rate;
      }
      if (elapsed >= 0 && autoSet.tempo) beat = Math.floor(elapsed * autoSet.tempo / 60) % beatLights.length;
    } else if (reference.voice && reference.bpm) {
      const position = reference.positionAt(audio.context.currentTime) - reference.beatOrigin;
      if (position >= 0) beat = Math.floor(position * reference.bpm / 60) % beatLights.length;
    }
    if (shownBeat === beat) return;
    shownBeat = beat;
    beatLights.forEach((light, index) => { light.dataset.hit = index === beat; });
  }

  function updateStageBpm() {
    const reference = decks[0];
    const mixing = autoSet?.mashup;
    bpmLabel.textContent = mixing ? "Mix BPM" : "Deck A BPM";
    const tempo = mixing ? autoSet.tempo : reference.bpm * reference.rate;
    stageBpm.textContent = tempo ? tempo.toFixed(1) : "—";
  }

  function renderOutput() {
    for (const deck of decks) {
      if (deck.voice) deck.renderPosition();
    }
    updateBeatLights();
    audio.analyser.getFloatTimeDomainData(audio.meterSamples);
    let peak = 0;
    for (const sample of audio.meterSamples) peak = Math.max(peak, Math.abs(sample));
    meterPeak = Math.max(peak, meterPeak * 0.94);
    const decibels = 20 * Math.log10(meterPeak);
    meterFill.style.setProperty("--meter", `${clamp((decibels + 60) * 100 / 60, 0, 100)}%`);
    const display = decibels > -60 ? `${Math.round(decibels)} dB` : "−∞ dB";
    if (meterValue.textContent !== display) meterValue.textContent = display;
    return peak;
  }

  const remix = document.querySelector("#remix");
  const usesRelay = () => ["relay", "remix"].includes(setLength.value);
  const routes = () => Object.fromEntries(Array.from(remix.querySelectorAll("select"),
    select => [select.dataset.route, Number(select.value)]));

  function planRemix(plan) {
    plan.routes = routes();
    for (const [i, part] of plan.parts.entries()) {
      const phrase = part.phrases[0];
      part.start = phrase.start = phrase.phase = 0;
      part.changes = [{ time: 0, gain: 0.88, bass: 0, mid: 0 }];
      phrase.curves = Object.fromEntries(Object.entries(plan.routes).map(([key, owner]) =>
        [key, [[0, 0], [0.015, Number(owner === i)]]]));
    }
  }

  remix.addEventListener("change", () => {
    if (!autoSet?.plan?.routes) return;
    const { origin, plan } = autoSet;
    const now = audio.context.currentTime;
    const bars = Math.max(1, Math.ceil((now + scheduleAhead - origin) / plan.bar));
    const when = origin + bars * plan.bar;
    if (when >= origin + plan.end) {
      plan.nextSet = true;
      return;
    }
    // Every layer is already looping. Replace pending edits without restarting audio.
    plan.routes = routes();
    plan.switchAt = when;
    for (const [i, item] of autoSet.entries()) {
      for (const [key, owner] of Object.entries(plan.routes)) {
        const level = item.deck.voice.layerLevels[key];
        level.cancelScheduledValues(when);
        level.setTargetAtTime(Number(owner === i), when, 0.006);
      }
    }
  });

  function drawRemix(plan, elapsed, left) {
    const wait = plan.switchAt - audio.context.currentTime;
    const event = plan.nextSet ? "Changes saved for next set" : wait > 0 ? "Switch in " + Math.ceil(4 * wait / plan.bar) + " beats"
      : Object.values(plan.routes).every(i => i < 0) ? "All parts off" : "Live";
    const summary = "Custom remix · " + event + " · Bar " + Math.min(24, 1 + Math.floor(elapsed / plan.bar)) + " / 24 · " + left + "s";
    if (relayMessage.textContent !== summary) relayMessage.textContent = summary;
    return summary;
  }

  function showRelayMessage(message) {
    remix.hidden = setLength.value !== "remix";
    relayMonitor.hidden = !usesRelay();
    relayLive.hidden = true;
    relayMessage.hidden = false;
    relayMessage.textContent = message;
  }

  function drawRelay(plan, section, elapsed, left) {
    const until = (plan.boundaries[section + 1] ?? Infinity) - elapsed;
    const owner = (key, index = section) => autoSet[plan.relay[key][index]]?.deck.letter ?? "—";
    const blending = until <= plan.bar && owner("drums") !== owner("drums", section + 1);
    const drop = until <= plan.bar / 4;
    const roles = [owner("vocals"), blending ? owner("drums") + " → " + owner("drums", section + 1) : owner("drums"), drop ? "↓" : owner("bass")];
    const event = !Number.isFinite(until) ? `Final phrase · ${left}s`
      : drop ? "Bass drop" : blending ? "Drum transition" : `Next phrase in ${Math.ceil(until)}s`;
    if (relayLive.hidden) {
      relayLive.style.setProperty("--return", plan.boundaries[2] * 100 / plan.end + "%");
      relayMessage.hidden = true;
      relayLive.hidden = false;
    }
    relayBadges.forEach((badge, i) => {
      if (badge.textContent === roles[i]) return;
      badge.textContent = badge.dataset.deck = roles[i];
    });
    const bar = `Bar ${Math.min(24, Math.floor(elapsed / plan.bar) + 1)} / 24`;
    if (relayBar.textContent !== bar) relayBar.textContent = bar;
    if (relayEvent.textContent !== event) relayEvent.textContent = event;
    relayLive.style.setProperty("--played", Math.min(1, elapsed / plan.end));
    return `Vocals ${roles[0]} · Drums ${roles[1]} · Bass ${roles[2]} · ${event}`;
  }

  function renderFrame(timestamp) {
    sampler.refresh();
    if (autoSet) {
      if (autoSet.performance) assistant.tick(autoSet, audio.context.currentTime);
      const active = autoSet.filter(item => item.deck.audible).map(item => item.deck.letter).join(" + ");
      if (active !== autoSet.active) {
        autoSet.active = active;
        for (const { deck } of autoSet) deck.renderTransport();
        updateMixButton();
        if (active) status.textContent = "Auto DJ · " + active;
      }
      if (autoSet) {
        const next = autoSet.filter(item => item.start > audio.context.currentTime).sort((a,b) => a.start-b.start)[0];
        const remaining = next && Math.ceil(next.start - audio.context.currentTime);
        const label = next ? `Next · Deck ${next.deck.letter} in ${remaining}s`
          : autoSet.performance?.queue ? "Auto DJ queue · "+active
          : autoSet.mashup ? `Mashup · ${active} · ${Math.round(autoSet.tempo)} BPM`
          : `Closing deck · ${autoSet.at(-1).deck.letter}`;
        if (stageStatusLabel.textContent !== label) stageStatusLabel.textContent = label;
        if (autoSet.sequence) showHandoff(autoSet,audio.context.currentTime);
        if (autoSet.plan) {
          const { plan, origin } = autoSet;
          const elapsed = Math.max(0, audio.context.currentTime - origin);
          const section = plan.boundaries.findLastIndex(time => time <= elapsed);
          const lead = autoSet[plan.leads[section]].deck.letter;
          const nextLead = plan.leads[section + 1];
          const seconds = Math.ceil((plan.boundaries[section + 1] ?? plan.end) - elapsed);
          const change = nextLead == null ? "Final phrase" : `Bass to ${autoSet[nextLead].deck.letter} in ${seconds}s`;
          const left = Math.max(0, Math.ceil(plan.end - elapsed));
          const softened = autoSet.filter((item, i) => item.deck.audible && plan.parts[i].changes[section]?.clash)
            .map(item => item.deck.letter);
          const harmony = softened.length ? ` · Key clash reduced on ${softened.join(" + ")}` : "";
          const mode = plan.echoes ? "AI vocal mix" : "Auto DJ";
          let summary = `${mode} · Lead ${lead} · ${change} · ${left}s left${harmony}`;
          if (plan.routes) summary = drawRemix(plan, elapsed, left);
          else if (plan.relay) summary = drawRelay(plan, section, elapsed, left);
          if (status.textContent !== summary) status.textContent = summary;
        }
      }
    }
    const peak = audio ? renderOutput() : 0;
    if (document.fullscreenElement) refreshLineup();
    if (audio && stage.clockOffset === undefined) stage.clockOffset = timestamp - audio.context.currentTime * 1000;
    const clock = audio ? stage.clockOffset + audio.context.currentTime * 1000 : timestamp;
    if (peak > 0.003) {
      audio.analyser.getByteFrequencyData(audio.spectrum);
      stage.draw(clock, audio.spectrum, audio.hzPerBin, peak);
    } else {
      stage.draw(clock, null, 0, 0);
    }
    requestAnimationFrame(renderFrame);
  }

  function allLoadedDecksPlaying() {
    return decks.some(deck => deck.track) && decks.every(deck => !deck.track || deck.voice);
  }

  function updateMixButton() {
    monitor.render();
    for (const deck of decks) deck.renderStems();
    const playing = allLoadedDecksPlaying();
    const live = decks.some(deck => deck.voice);
    const analyzing = (usesPhrases() || sequenceMode()) && decks.some(deck => deck.worker);
    const sequenceError = previewSequence(analyzing);
    autoButton.disabled = !startingSet && !autoSet &&
      (Boolean(stemJob) || sequenceError || analyzing || decks.some(deck => deck.loading) || decks.filter(deck => deck.track).length < (setLength.value === "remix" ? 3 : 2));
    playMix.disabled = Boolean(autoSet || startingSet) || !decks.some(deck => deck.track);
    playMix.dataset.playing = playing;
    playMixLabel.textContent = playing ? "Pause mix" : "Play mix";
    stageElement.dataset.live = live;
    stageStatusLabel.textContent = live ? "Playing" : "Standby";
    library.refresh();
  }

  function updateCrossfade() {
    const angle = crossfade.valueAsNumber * Math.PI / 200;
    decks[0].setChannelGain("fader", Math.cos(angle));
    decks[1].setChannelGain("fader", Math.sin(angle));
    const percentage = crossfade.valueAsNumber;
    crossfade.setAttribute("aria-valuetext", percentage === 50 ? "Centered" : `${100 - percentage}% toward A, ${percentage}% toward B`);
  }

  function updateMasterVolume() {
    const level = masterVolume.valueAsNumber;
    volumeValue.textContent = `${level}%`;
    masterVolume.setAttribute("aria-valuetext", `${level}%`);
    setRangeFill(masterVolume);
    if (audio) audio.master.gain.setTargetAtTime(level / 100, audio.context.currentTime, 0.008);
  }

  function lockMixControls(locked) {
    if (locked) monitor.stop();
    if (locked) for (const deck of decks) {
      deck.disc.cancel();
      deck.pads.exit();
      deck.effects.reset();
    }
    crossfade.disabled = locked;
    setLength.disabled = locked;
    smartOrder.disabled = deckSeconds.disabled = blendBeats.disabled = locked;
    energy.disabled = locked;
    deckRack.inert = locked;
    document.querySelector("#session-tracks").inert = locked;
  }

  function finishSet(completed) {
    sampler.stopAll();
    const set = autoSet;
    autoSet = null;
    for (const disconnect of set.effects ?? []) disconnect();
    const now = audio.context.currentTime;
    for (const { deck, originalRate } of set) {
      deck.pause(now);
      if (set.performance) set.restore(deck);
      // Hold the automated level while the sources fade out. Jumping to
      // unity here would briefly amplify the last samples of every deck.
      deck.channel.fader.gain.cancelAndHoldAtTime(now);
      if (deck === decks[2]) deck.setChannelGain("fader", 1);
      if (set.mashup || set.sequence) {
        for (const band of ["low", "mid"]) {
          deck.channel[band].gain.cancelAndHoldAtTime(now);
          deck.setChannelGain(band, deck.ui[band].valueAsNumber);
        }
        deck.renderPosition();
      }
      deck.setRate(originalRate);
      deck.renderTransport();
    }
    updateCrossfade();
    updateStageBpm();
    lockMixControls(false);
    autoButton.textContent = "Auto DJ";
    autoButton.setAttribute("aria-pressed", "false");
    autoButton.title = "Start the selected Auto DJ mode";
    status.textContent = completed ? "Auto DJ finished the set." : "Auto DJ stopped. Manual controls are ready.";
    if (set.performance) {
      audio.dropGain.gain.cancelAndHoldAtTime(now);
      audio.dropGain.gain.setTargetAtTime(1, now, 0.006);
      assistant.end(set.performance);
      refreshPhrases();
    }
    if (set.plan?.relay || set.plan?.routes) showRelayMessage(status.textContent);
    updateMixButton();
  }

  function planLoadedDecks(loaded) {
    const smart = usesPhrases();
    return planMashup(loaded.map(deck => ({
      bpm: deck.bpm,
      rate: deck.rate,
      duration: deck.duration,
      sampleRate: deck.track.buffer.sampleRate,
      hasCue: deck.hasCue,
      picks: deck.track.picks,
      key: deck.musicalKey,
      offset: deck.beatOrigin
    })), smart, energy.value);
  }

  async function relayChannels(track, start, length, signal, quality, vocalsOnly = false) {
    const { buffer } = track;
    const { numberOfChannels, sampleRate } = buffer;
    const slice = (source, from, to) => Array.from({ length: numberOfChannels }, (_, i) =>
      source.getChannelData(i).slice(from, to));
    const keys = Object.keys(stemNames);
    if (track.stems) return keys.flatMap(key => slice(track.stems[key], start, start + length));
    const input = audio.context.createBuffer(numberOfChannels, length, sampleRate);
    slice(buffer, start, start + length).forEach((samples, i) => input.copyToChannel(samples, i));
    const layers = {};
    for (const key of keys) layers[key] = audio.context.createBuffer(numberOfChannels, length, sampleRate);
    const chunks = stemWindows(length,sampleRate,quality);
    const prefix = status.textContent;
    for (const [index,chunk] of chunks.entries()) {
      const result = await inferStems(slice(input,chunk.start,chunk.end),sampleRate,quality,signal,phase => {
        if (signal.aborted) return;
        status.textContent = prefix + " · Part " + (index+1) + "/" + chunks.length + " · " + phase;
        if (!vocalsOnly) showRelayMessage(status.textContent);
      });
      signal.throwIfAborted();
      if (!result) throw new Error("Stem separation failed");
      writeStemWindow(input, layers, result, chunk);
    }
    if (vocalsOnly) return slice(layers.vocals,0,length);
    return keys.flatMap(key => slice(layers[key], 0, length));
  }

  async function preparePhrases(plan, loaded, signal, relay = false) {
    let worker;
    const cancelStems = () => window.musicSources.cancelStems();
    const total = plan.parts.reduce((count, part) => count + part.phrases.filter(p => p.backing).length, 0);
    let current = 0;
    if (total || relay) signal.addEventListener("abort", cancelStems, { once: true });
    try {
      for (const [index, part] of plan.parts.entries()) {
        const track = loaded[index].track;
        const buffer = track.buffer;
        const { sampleRate, numberOfChannels } = buffer;
        const quality = stemMode(loaded[index].ui);
        const prepared = new Map();
        let backingLoop;
        for (const phrase of part.phrases) {
          signal.throwIfAborted();
          if (!relay && part.rate === 1 && !phrase.backing) continue;
          if (phrase.backing) current++;
          const start = Math.min(buffer.length - 1, Math.round(phrase.offset * sampleRate));
          const length = Math.min(buffer.length - start, Math.max(1, Math.round(phrase.length * sampleRate)));
          const key = `${quality}/${start}/${length}/${part.rate}/${relay ? "relay" : phrase.backing ? "backing" : "full"}`;
          const cached = track.prepared?.get(key);
          if (cached) prepared.set(key, cached);
          if (!prepared.has(key)) {
            if (relay) {
              status.textContent = `${setLength.value === "remix" ? "Custom remix" : "Stem relay"} · Preparing Deck ${loaded[index].letter} · ${index + 1} of ${loaded.length}`;
              showRelayMessage(status.textContent);
            }
            let channels = relay ? await relayChannels(track, start, length, signal, quality) : Array.from({ length: numberOfChannels }, (_, channel) =>
              buffer.getChannelData(channel).slice(start, start + length));
            signal.throwIfAborted();
            if (phrase.backing && track.stems) {
              channels.forEach((samples, i) => {
                const vocals = track.stems.vocals.getChannelData(i);
                for (let j = 0; j < samples.length; j++) samples[j] -= 0.9 * vocals[start + j];
              });
            } else if (phrase.backing && backingLoop?.start === start && backingLoop.length >= length) {
              channels = backingLoop.channels.map(samples => samples.slice(0, length));
            } else if (phrase.backing) {
              status.textContent = `AI vocal mix · Deck ${loaded[index].letter} · Separating loop ${current} of ${total} locally…`;
              if (quality) {
                const voice = await relayChannels(track,start,length,signal,quality,true);
                channels.forEach((samples,c)=>{
                  for (let i=0;i<samples.length;i++) samples[i]-=0.9*voice[c][i];
                });
              } else channels = await window.musicSources.backing(channels, sampleRate);
              signal.throwIfAborted();
              if (!channels) throw new Error("Stem separation failed");
              // A shortened hook can use the beginning of this same estimate.
              backingLoop = { start, length, channels: channels.map(samples => samples.slice()) };
            }
            const output = part.rate === 1 ? channels : await new Promise((resolve, reject) => {
              worker ??= new Worker("stretch-worker.js");
              const cancel = () => reject(signal.reason);
              signal.addEventListener("abort", cancel, { once: true });
              worker.onmessage = event => {
                signal.removeEventListener("abort", cancel);
                resolve(event.data);
              };
              worker.onerror = () => reject(new Error("Pitch processing failed"));
              worker.postMessage({ channels, sampleRate, rate: part.rate }, channels.map(channel => channel.buffer));
            });
            signal.throwIfAborted();
            // Fade the loop edges together across all four parts without
            // shortening the loop or moving its downbeat.
            if (relay) {
              const fade = Math.min(Math.round(sampleRate * 0.002), Math.floor(output[0].length / 2));
              for (const samples of output) {
                for (let i = 0; i < fade; i++) {
                  const gain = 0.5 - 0.5 * Math.cos(Math.PI * i / fade);
                  samples[i] *= gain;
                  samples[samples.length - 1 - i] *= gain;
                }
              }
            }
            const render = offset => {
              const rendered = audio.context.createBuffer(numberOfChannels, output[0].length, sampleRate);
              for (let i = 0; i < numberOfChannels; i++) rendered.copyToChannel(output[offset + i], i);
              return rendered;
            };
            prepared.set(key, relay ? Object.fromEntries(Object.keys(stemNames).map((name, i) =>
              [name, render(i * numberOfChannels)])) : render(0));
          }
          if (relay) {
            phrase.layers = prepared.get(key);
            phrase.rendered = phrase.layers.vocals;
          } else phrase.rendered = prepared.get(key);
        }
        // Reuse the most recent set only. Replacing a track releases its loops.
        track.prepared = prepared;
      }
    } finally {
      signal.removeEventListener("abort", cancelStems);
      worker?.terminate();
    }
  }

  function echoOut(deck, swap, delayTime) {
    // Send only the outgoing half-beat to a single filtered repeat. The
    // return goes through the common master level, compressor and meters.
    const input = deck.channel.fader;
    const send = audio.context.createGain();
    const filter = audio.context.createBiquadFilter();
    filter.type = "highpass";
    filter.frequency.value = 450;
    const delay = audio.context.createDelay(2);
    delay.delayTime.value = delayTime;
    send.gain.value = 0;
    send.gain.setValueAtTime(0, swap - delayTime);
    send.gain.linearRampToValueAtTime(0.16, swap - delayTime * 0.75);
    send.gain.linearRampToValueAtTime(0, swap);
    input.connect(send).connect(filter).connect(delay).connect(audio.mixBus);
    return () => {
      input.disconnect(send);
      delay.disconnect();
    };
  }

  function scheduleMashup(set, loaded, when, plan) {
    set.mashup = true;
    set.tempo = plan.tempo;
    set.origin = when;
    set.plan = plan;
    set.effects = [];
    for (const echo of plan.echoes ?? []) {
      set.effects.push(echoOut(loaded[echo.deck], when + echo.time, echo.delay));
    }
    updateStageBpm();
    const now = audio.context.currentTime;
    for (const [index, deck] of loaded.entries()) {
      const { start, rate, phrases, changes } = plan.parts[index];
      deck.pause(now);
      set.push({ deck, start: when + start, originalRate: deck.rate });
      deck.setRate(rate);
      // Each phrase has its own source. The last source owns completion.
      const segments = [];
      for (const [i, phrase] of phrases.entries()) {
        const stop = phrases[i + 1]?.start ?? plan.end;
        const overlap = 0.018;
        deck.startVoice(when + phrase.start, phrase.offset + (phrase.phase ?? 0), deck.duration,
          phrase, when + stop, i ? overlap : 0, phrases[i+1] ? overlap : 0.006);
        const { source, envelope, start: startedAt } = deck.voice;
        segments.push({ source, sources: deck.voice.sources, envelope, start: startedAt });
        deck.voice.segments = segments;
      }
      deck.startedAt = when + start;
      deck.voice.phrases = phrases;
      deck.voice.origin = when;

      const gain = deck.channel.fader.gain;
      const bands = [["low", "bass"], ["mid", "mid"]].map(([band, key]) => ({
        param: deck.channel[band].gain, setting: deck.ui[band].valueAsNumber, key
      }));
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(0, now);
      for (const { param, setting, key } of bands) {
        param.cancelScheduledValues(now);
        param.setValueAtTime(setting + changes[0][key], now);
      }
      for (const [i, change] of changes.entries()) {
        const time = when + change.time;
        const previous = changes[i - 1];
        const ramp = plan.rampBeats * plan.bar / (i === 0 ? 8 : 4);
        gain.setValueAtTime(previous?.gain ?? 0, time);
        gain.linearRampToValueAtTime(change.gain, time + ramp);
        for (const { param, setting, key } of bands) {
          param.setValueAtTime(setting + (previous ?? change)[key], time);
          param.linearRampToValueAtTime(setting + change[key], time + ramp);
        }
      }
      gain.setValueAtTime(changes.at(-1).gain, when + plan.end - plan.bar);
      gain.linearRampToValueAtTime(0, when + plan.end);
    }
  }

  function sequenceFor(loaded) {
    return planSequence(loaded.map(d => ({
      letter:d.letter, bpm:d.bpm, rate:d.rate, key:d.musicalKey, duration:d.duration,
      beatOrigin:d.beatOrigin, cue:d.cue, hasCue:d.hasCue, analysis:d.track.analysis,
      uncertain:!d.manualBpm && !!d.track.beat?.uncertain
    })),setLength.value==="timed" ? deckSeconds.valueAsNumber : Number(setLength.value),smartOrder.checked,Number(blendBeats.value));
  }

  function blendLabel(mix) {
    return (mix.bassSwap ? "Bass swap" : mix.sync ? "Beat blend" : "Short fade") +
      " · " + mix.overlap.toFixed(1) + "s" + (mix.clash ? " · Key clash" : "");
  }

  function previewSequence(analyzing) {
    document.querySelector("#deck-window").hidden = setLength.value!=="timed";
    document.querySelector("#deck-time").textContent = deckSeconds.value+"s";
    blendPanel.hidden = !sequenceMode() || !!autoSet?.performance;
    if (blendPanel.hidden || autoSet) return false;
    blendProgress.hidden = true;
    const loaded = decks.filter(d=>d.track);
    if (analyzing || loaded.length<2) {
      blendPlan.textContent = analyzing ? "Analyzing transitions…" : "Load at least two decks.";
      return false;
    }
    try {
      const items = sequenceFor(loaded);
      blendPlan.textContent = items.map(t=>loaded[t.index].letter + " " + formatTime(t.offset)).join(" → ") +
        " · " + items.slice(1).map(t=>blendLabel(t.mix)).join(" / ") +
        " · Total " + formatTime(items.at(-1).end);
      return false;
    } catch (err) {
      blendPlan.textContent = err.message;
      return true;
    }
  }

  function showHandoff(set,now) {
    const i = set.findIndex((t,n)=>n>0 && now<set[n-1].end);
    const next = set[i];
    const live = next && now>=next.start;
    const text = !next ? "Closing deck " + set.at(-1).deck.letter :
      set[i-1].deck.letter + " → " + next.deck.letter + " · " + blendLabel(next.mix) +
      (live ? "" : " · starts in " + Math.ceil(next.start-now) + "s");
    if (blendPlan.textContent!==text) blendPlan.textContent=text;
    blendProgress.hidden = !live;
    if (live) blendProgress.value=(now-next.start)/next.mix.overlap;
  }

  function scheduleSequence(set,loaded,items,when) {
    set.sequence=true;
    const now=audio.context.currentTime;
    for (const [i,step] of items.entries()) {
      const deck=loaded[step.index];
      const {mix}=step;
      const start=when+step.start, end=when+step.end;
      deck.pause(now);
      set.push({deck,start,end,mix,originalRate:deck.rate});
      scheduleHandoff(deck,step,items[i+1]?.mix,start,end,now);
    }
  }

  function scheduleHandoff(deck,step,next,start,end,now) {
    const {offset,rate,length,trim,mix}=step;
    deck.setRate(rate);
    const fader=deck.channel.fader.gain;
    fader.cancelScheduledValues(now);
    fader.setValueAtTime(1,now);
    deck.startVoice(start,offset,Math.min(deck.duration,offset+length*rate));
    deck.voice.source.loop=false;
    // Schedule on each voice so restoring manual faders cannot unmute a pending entry.
    const gain=deck.voice.envelope.gain;
    gain.cancelScheduledValues(start);
    gain.setValueAtTime(0,start);
    if (mix) crossfadeVoice(gain,start,mix.overlap,trim,true);
    else gain.linearRampToValueAtTime(trim,start+Math.min(0.04,length/4));
    if (next) crossfadeVoice(gain,end-next.overlap,next.overlap,trim,false);
    else {
      gain.setValueAtTime(trim,end-Math.min(1.2,length/4));
      gain.linearRampToValueAtTime(0,end);
    }
    const low=deck.channel.low.gain;
    const base=deck.ui.low.valueAsNumber;
    low.cancelScheduledValues(now);
    low.setValueAtTime(base,now);
    if (mix?.bassSwap) {
      low.setValueAtTime(base-9,start);
      low.setValueAtTime(base-9,start+mix.overlap*0.25);
      low.linearRampToValueAtTime(base,start+mix.overlap*0.5);
    }
    if (next?.bassSwap) {
      low.setValueAtTime(base,end-next.overlap*0.5);
      low.linearRampToValueAtTime(base-9,end-next.overlap*0.25);
    }
  }

  function crossfadeVoice(param,start,duration,trim,incoming) {
    // Linear segments support cancelling at any instant, including mid-fade.
    param.setValueAtTime(incoming ? 0 : trim,start);
    for (let n=1;n<=32;n++) {
      const phase = incoming ? n/32 : (32-n)/32;
      param.linearRampToValueAtTime(trim*Math.sin(phase*Math.PI/2),start+duration*n/32);
    }
  }

  async function startSet(when) {
    const { signal } = startingSet;
    if (signal.aborted) return;
    const loaded = decks.filter(deck => deck.track);
    if (loaded.length < (setLength.value === "remix" ? 3 : 2)) return;
    let sequence;
    if (sequenceMode()) {
      try { sequence=sequenceFor(loaded); }
      catch (err) { status.textContent=err.message; return; }
      when=audio.context.currentTime+scheduleAhead;
    }
    let plan;
    if (setLength.value === "mashup" || usesPhrases()) {
      const late = loaded.find(deck => deck.hasCue && deck.duration - deck.cue < 0.1);
      if (late) {
        status.textContent = `Deck ${late.letter} has less than 0.1 s left after its cue. Set the beat earlier or choose another track.`;
        return;
      }
      plan = planLoadedDecks(loaded);
      if (!plan) {
        const tempos = loaded.filter(deck => deck.bpm).map(deck => `${deck.letter} ${Math.round(deck.bpm)}`);
        status.textContent = `BPM too far apart (${tempos.join(", ")}). Check EQ & tempo or choose Quick set.`;
        return;
      }
      const stems = setLength.value === "stems";
      const relay = usesRelay();
      if (relay) for (const part of plan.parts) part.phrases.length = 1;
      if (stems) planVocals(plan);
      if (relay || stems || (usesPhrases() && plan.parts.some(part => part.rate !== 1))) {
        status.textContent = "Matching tempos while preserving pitch…";
        try {
          await preparePhrases(plan, loaded, signal, relay);
          if (setLength.value === "remix") planRemix(plan);
          else if (relay) {
            const levels = plan.parts.map(part => Object.fromEntries(Object.entries(part.phrases[0].layers).map(([key, layer]) => {
              let sum = 0, count = 0;
              for (let c = 0; c < layer.numberOfChannels; c++) {
                const samples = layer.getChannelData(c);
                for (let i = 0; i < samples.length; i += 8) {
                  sum += samples[i] ** 2;
                  count++;
                }
              }
              return [key, Math.sqrt(sum / count)];
            })));
            planRelay(plan, levels, loaded.map(deck => deck.musicalKey));
          }
        } catch {
          if (!signal.aborted) status.textContent = relay || stems
            ? "Couldn’t separate the audio. Try a stereo track or choose Phrase mashup."
            : "Couldn’t preserve pitch. Retry or choose Mashup · layers.";
          return;
        }
        if (signal.aborted) return;
        when = audio.context.currentTime + scheduleAhead;
      }
    }
    const now = audio.context.currentTime;
    const set = [];
    autoSet = set;
    try {
      if (plan) {
        scheduleMashup(set, loaded, when, plan);
      } else scheduleSequence(set,loaded,sequence,when);
      autoButton.textContent = "Stop Auto DJ";
      autoButton.title = "Stop the set and return to manual mixing";
      autoButton.setAttribute("aria-pressed", "true");
      status.textContent = "Auto DJ · " + set.map(item => item.deck.letter).join(" → ");
    } catch (error) {
      finishSet(false);
      throw error;
    }
  }

  smartOrder.addEventListener("change",updateMixButton);
  deckSeconds.addEventListener("input",updateMixButton);
  blendBeats.addEventListener("change",updateMixButton);
  for (const deck of decks) {
    for (const control of ["key","bpm"]) deck.ui[control].addEventListener("change",updateMixButton);
    deck.ui.beat.addEventListener("click",updateMixButton);
    deck.ui.tempo.addEventListener("change",updateMixButton);
  }
  setLength.addEventListener("change", () => {
    showRelayMessage("Load two or three tracks. Click Auto DJ to prepare a 24-bar set on this computer.");
    if (setLength.value === "remix") {
      status.textContent = "Load all three decks and click Auto DJ. Change sources live on the next bar.";
      showRelayMessage(status.textContent);
    } else if (setLength.value === "relay") {
      status.textContent = "Stem relay · Auto DJ trades vocals, blends drums and drops the bass. Local processing may take a minute.";
    } else if (setLength.value === "stems") {
      status.textContent = "AI vocal mix · Local processing may take a minute. Click Auto DJ to start.";
    } else if (status.textContent.startsWith("Load all three decks") || status.textContent.startsWith("AI vocal mix · Local") || status.textContent.startsWith("Stem relay ·")) {
      status.textContent = "Choose a set and click Auto DJ to start.";
    }
    refreshPhrases();
    updateMixButton();
  });
  autoButton.addEventListener("click", async () => {
    if (autoSet) return finishSet(false);
    if (startingSet) {
      startingSet.abort();
      status.textContent = "Auto DJ cancelled.";
      return;
    }
    startingSet = new AbortController();
    autoButton.textContent = "Cancel";
    autoButton.title = "Cancel Auto DJ preparation";
    lockMixControls(true);
    updateMixButton();
    try { await withAudio(startSet); }
    finally {
      startingSet = null;
      if (!autoSet) {
        if (usesRelay()) showRelayMessage(status.textContent);
        lockMixControls(false);
        autoButton.textContent = "Auto DJ";
        autoButton.title = "Start the selected Auto DJ mode";
      }
      updateMixButton();
    }
  });

  const assistant = installAssistant({analysisSamples,
    decks, context: () => getAudio().context,
    busy: () => Boolean(autoSet || startingSet || stemJob || decks.some(d => d.loading || d.worker)),
    play: startPerformance, stop: () => { if (autoSet?.performance) finishSet(false); },
    drop: scheduleDrop
  });

  function scheduleDrop(delay) {
    const set = autoSet;
    if (!set?.performance) return;
    const now = audio.context.currentTime;
    if (delay !== null && !delay) throw Error("Try Drop in 10 seconds.");
    const drop = delay && PerformancePlan.dropTime(now,set.origin,set.tempo,delay);
    if (drop && drop.time >= set.origin + set.performance.duration)
      throw Error("Drop is beyond the end of the set.");
    const gain = audio.dropGain.gain;
    gain.cancelAndHoldAtTime(now);
    gain.setTargetAtTime(1,now,0.006);
    if (drop) {
      const start = Math.max(now + 0.04, drop.time - drop.beat * 2);
      gain.setValueAtTime(1,start);
      gain.linearRampToValueAtTime(0.08,drop.time - 0.03);
      gain.linearRampToValueAtTime(1,drop.time);
    }
    set.drop = drop;
    document.querySelector("#cancel-drop").hidden = !drop;
    document.querySelector("#drop-note").textContent = drop
      ? "Beat " + drop.index + " · " + (drop.time - set.origin).toFixed(2) + "s" : "Drop cancelled";
  }

  // Swap only the performance view. Manual cues, separation and rates survive the set.
  function showSource(deck, state) {
    const {ui} = deck;
    Object.assign(deck,state);
    const t = deck.track;
    setCover(ui.vinyl.firstElementChild,t);
    deck.root.dataset.loaded = Boolean(t);
    ui.emptyAction.hidden = Boolean(t);
    ui.title.title = t?.title || "";
    ui.subtitle.title = t?.subtitle || "";
    ui.phrase.textContent = "";
    ui.waveform.style.removeProperty("--drop-position");
    ui.waveform.style.removeProperty("--phrase-length");
    ui.title.textContent = t?.title || "No track loaded";
    ui.subtitle.textContent = t?.subtitle || "Drop a file or select the record";
    ui.credits.hidden = !t?.credits;
    ui.seek.max = deck.duration || 1;
    ui.duration.textContent = formatTime(deck.duration);
    ui.bpm.value = deck.manualBpm ?? "";
    ui.bpm.placeholder = t?.beat ? t.beat.bpm.toFixed(1) : "—";
    deck.drawWaveform();
    deck.renderPosition();
  }

  function analysisSamples(buffer) {
    // Prefer the stronger channel when a stereo recording is panned hard.
    let strongest = 0;
    let channel = 0;
    const stride = Math.max(1, Math.floor(buffer.length / 16384));
    for (let i = 0; i < Math.min(2, buffer.numberOfChannels); i++) {
      const data = buffer.getChannelData(i);
      let power = 0;
      for (let frame = 0; frame < data.length; frame += stride) power += data[frame] ** 2;
      if (power > strongest) {
        channel = i;
        strongest = power;
      }
    }
    return buffer.getChannelData(channel).slice();
  }

  async function startPerformance(plan) {
    const { context } = getAudio();
    await context.resume();
    if (autoSet || startingSet || stemJob || decks.some(d => d.loading || d.worker)) throw Error("Wait for the decks to be ready.");
    const saved = new Map();
    const set = decks.map(deck => {
      deck.pause(context.currentTime);
      const {track,peaks,cue,hasCue,manualBpm,position,loop} = deck;
      saved.set(deck,{track,peaks,cue,hasCue,manualBpm,position,loop});
      return {deck,originalRate:deck.rate,start:-1};
    });
    set.performance = plan;
    set.mashup = true;
    set.tempo = plan.bpm;
    set.restore = deck => showSource(deck,saved.get(deck));
    const queues = decks.map((_,i) => plan.events.filter(e=>e.lane===i));
    const peaks = new Map(set.map(({deck})=>[deck.track,deck.peaks]));
    set.advance = deck => {
      const lane = decks.indexOf(deck);
      const step = queues[lane].shift();
      if (!step) { set[lane].start = -1; return; }
      const t = step.track;
      const start = set.origin + step.start;
      const end = set.origin + step.end;
      if (start < context.currentTime) {
        if (step.start === 0) throw Error("Start missed. Please try again.");
        finishSet(false);
        status.textContent = "Performance stopped. Missed the next cue.";
        return;
      }
      if (!peaks.has(t.audio)) peaks.set(t.audio,waveformPeaks(t.audio.buffer));
      showSource(deck,{track:t.audio,peaks:peaks.get(t.audio),cue:t.offset,hasCue:t.cued,
        manualBpm:t.bpm,position:step.offset,loop:false});
      set[lane].start = start;
      if (plan.queue) {
        scheduleHandoff(deck,step,step.nextMix,start,end,context.currentTime);
        return;
      }
      deck.setRate(step.rate);
      const phrase = {start:0,offset:step.offset,length:step.length,
        performanceBuffer:step.part === "full" ? t.audio.buffer : t.stems[step.part]};
      deck.startVoice(start,step.offset,t.duration,phrase,end);
      deck.voice.phrases = [phrase];
      deck.voice.origin = start;
      const gain = deck.channel.fader.gain;
      gain.cancelScheduledValues(context.currentTime);
      gain.setValueAtTime(0,start);
      gain.linearRampToValueAtTime(1,start+step.fadeIn);
      gain.setValueAtTime(1,end-step.fadeOut);
      gain.linearRampToValueAtTime(0,end);
    };
    autoSet = set;
    lockMixControls(true);
    try {
      set.origin = context.currentTime + 0.25;
      for (const deck of decks) set.advance(deck);
      autoButton.textContent = "Stop set";
      autoButton.setAttribute("aria-pressed","true");
      autoButton.title = "Stop performance";
      updateStageBpm();
      updateMixButton();
    } catch (err) { finishSet(false); throw err; }
  }

  const sampler = installSampler(getAudio,decks);
  if (window.musicSources?.takes) installTakes(decks, getAudio, sampler, () => Boolean(startingSet || autoSet || stemJob || decks.some(d => d.loading)));
  installRecorder(getAudio, status);
  installSets(decks, picker, () => Boolean(startingSet || autoSet || stemJob || decks.some(d => d.loading)));
  const theme = document.querySelector("#theme");
  const expand = document.querySelector("#expand-stage");
  const lineup = document.querySelector("#stage-lineup");
  const rows = decks.map(deck => {
    const button = document.createElement("button");
    button.innerHTML = '<i class="cover"></i><strong></strong><span></span><small></small>';
    button.firstChild.classList.add(({ A: "portrait", B: "night", C: "sunset" })[deck.letter]);
    button.querySelector("strong").textContent = deck.letter;
    button.addEventListener("click", () => deck.ui.play.click());
    lineup.append(button);
    return { button, title: button.querySelector("span"), time: button.querySelector("small") };
  });
  function refreshLineup() {
    decks.forEach((deck, i) => {
      const row = rows[i];
      const { button, title, time } = row;
      if (row.track !== deck.track) {
        row.track = deck.track;
        setCover(button.firstChild, deck.track);
        title.textContent = deck.track?.title || "No track loaded";
      }
      const disabled = !deck.track || !!autoSet || !!startingSet;
      if (button.disabled !== disabled) button.disabled = disabled;
      const label = deck.track ? (deck.audible ? "Playing · " : "Paused · ") + deck.ui.time.textContent : "";
      if (time.textContent !== label) time.textContent = label;
      if (button.dataset.live !== String(deck.audible)) button.dataset.live = deck.audible;
    });
  }
  try {
    const saved = localStorage.getItem("theme");
    if (Array.from(theme.options).some(o => o.value === saved)) theme.value = saved;
  } catch {}
  document.documentElement.dataset.theme = theme.value;
  theme.addEventListener("change", () => {
    document.documentElement.dataset.theme = theme.value;
    try { localStorage.setItem("theme", theme.value); } catch {}
  });
  expand.addEventListener("click", async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await stageElement.requestFullscreen();
    } catch { status.textContent = "Fullscreen unavailable. Try again from the mixer."; }
  });
  document.addEventListener("fullscreenchange", () => {
    expand.textContent = document.fullscreenElement ? "↙ Exit stage" : "⛶ Stage";
    stage.resize();
    if (document.fullscreenElement) refreshLineup();
    else rows.forEach(row => { row.track = undefined; });
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && document.fullscreenElement) document.exitFullscreen();
  });

  crossfade.addEventListener("input", updateCrossfade);
  masterVolume.addEventListener("input", updateMasterVolume);
  for (const choice of document.querySelectorAll(".scene-switch input")) {
    choice.addEventListener("change", () => { if (choice.checked) stage.setScene(choice.value); });
  }
  document.querySelector("#add-music").addEventListener("click", () => {
    picker.open(decks.find(deck => !deck.track) || decks[0]);
  });
  playMix.addEventListener("click", async () => {
    if (allLoadedDecksPlaying()) {
      sampler.stopAll();
      const now = audio.context.currentTime;
      for (const deck of decks) deck.pause(now);
      updateMixButton();
    } else {
      await withAudio(when => {
        for (const deck of decks) deck.play(when);
      });
    }
  });

  updateCrossfade();
  updateMasterVolume();
  for (const deck of decks) deck.load(null);
  requestAnimationFrame(renderFrame);
})();
