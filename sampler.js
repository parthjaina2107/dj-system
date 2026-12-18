"use strict";

// Snapshot the deck grid once so every hit uses the same audio clock.
function samplePlan(now, decks, {grid="now",reference="",hits=1}={}) {
  if (!["now","beat","bar"].includes(grid) || ![1,4,8].includes(hits)) return null;
  if (grid==="now" && hits===1) return {start:now,hits,interval:0};
  const deck = decks.find(d=>(!reference || d.letter===reference) && d.audible &&
    d.startedAt<=now && Number.isFinite(d.bpm*d.rate) && d.bpm*d.rate>0);
  if (!deck) return null;
  const beat = 60/(deck.bpm*deck.rate);
  const period = grid==="bar" ? 4*beat : beat;
  const elapsed = (deck.positionAt(now)-deck.beatOrigin)/deck.rate;
  if (!Number.isFinite(elapsed)) return null;
  // Leave enough lead time to schedule the attack before its render block.
  const delay = Math.ceil((elapsed+0.012)/period)*period-elapsed;
  return {start:grid==="now" ? now : now+delay,hits,interval:4*beat/hits,
    deck,clock:deck.voice,bpm:deck.bpm*deck.rate,origin:deck.beatOrigin};
}

// One row per pad, one sixteenth note per column.
function patternRows(rows,bars) {
  if (![1,2,4].includes(bars) || !Array.isArray(rows) || rows.length!==4) return null;
  const result = [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length!==16 || !Array.from(row).every(x=>typeof x==="boolean")) return null;
    const steps = [];
    for (let step=0;step<bars*16;step++) if (row[step%16]) steps.push(step);
    result.push(steps);
  }
  return result;
}

// Swing shifts only the second sixteenth of each pair, preserving every eighth and bar.
function sampleStepTime(plan,step) {
  const swing = plan.chain?.[Math.floor(step/16)]?.swing ?? plan.swing ?? 50;
  const delay = step%2 ? (swing-50)/50 : 0;
  return plan.start+(step+delay)*plan.interval;
}

function sampleStepAt(plan,time) {
  if (time<plan.start) return -1;
  const step = Math.min(plan.hits-1,Math.floor((time-plan.start)/plan.interval));
  return time<sampleStepTime(plan,step) ? step-1 : step;
}

// Each trigger owns its envelope. A retiring source cannot clear a newer voice.
function sampleBank(getAudio, render, decks=[]) {
  const pads = Array.from({length:4},()=>({version:0}));
  let bus, volume = 0.5, generation = 0;
  function level(value) {
    if (!Number.isFinite(value) || value<0 || value>1) return;
    volume = value;
    if (bus) bus.gain.setTargetAtTime(volume,bus.context.currentTime,0.01);
  }
  function release(pad) {
    const old = pad.voice;
    if (!old) return;
    pad.voice = null;
    const t = old.gate.context.currentTime;
    old.gate.gain.setValueAtTime(1,t);
    old.gate.gain.linearRampToValueAtTime(0,t+0.008);
    for (const [source,start] of old.sources) source.stop(start>t ? t : t+0.009);
  }
  function stop(index) {
    const pad = pads[index];
    pad.version++;
    release(pad);
    render(index,pad);
  }
  function assign(index,buffer,label) {
    if (buffer && (!(buffer.duration>0) || buffer.duration>10.001)) throw Error("Select up to ten seconds");
    const pad = pads[index];
    pad.version++;
    release(pad);
    pad.buffer = buffer;
    pad.label = label;
    render(index,pad);
  }
  async function trigger(index,options) {
    const pad = pads[index];
    if (!pad.buffer) return false;
    const version = ++pad.version;
    const {context} = getAudio();
    if (context.state==="suspended" && !context.startRendering) await context.resume();
    if (version!==pad.version) return false;
    const plan = samplePlan(context.currentTime,decks,options);
    if (!plan) return false;
    schedule(index,plan,Array.from({length:plan.hits},(_,i)=>i));
    return true;
  }
  async function sequence(rows,{bars=1,reference="",grid="bar",swing=50,accents}={}) {
    if (!Number.isInteger(swing) || swing<50 || swing>75 ||
        (accents!==undefined && !patternRows(accents,1))) return null;
    const steps = patternRows(rows,bars);
    return launch(steps,{bars,swing,accents},reference,grid);
  }
  function chain(patterns,{reference="",grid="bar"}={}) {
    if (!Array.isArray(patterns) || !patterns.length || patterns.length>8) return null;
    const steps = [[],[],[],[]];
    for (const [bar,item] of patterns.entries()) {
      const hits = patternRows(item?.rows,1);
      const swing = item?.swing ?? 50;
      if (!hits || !hits.some(row=>row.length) || !Number.isInteger(swing) || swing<50 || swing>75 ||
          (item.accents!==undefined && !patternRows(item.accents,1))) return null;
      hits.forEach((row,i)=>steps[i].push(...row.map(step=>step+16*bar)));
    }
    return launch(steps,{bars:patterns.length,chain:patterns},reference,grid);
  }
  async function launch(steps,settings,reference,grid) {
    if (!steps || !steps.some(row=>row.length) ||
        steps.some((row,i)=>row.length && !pads[i].buffer)) return null;
    const token = ++generation;
    const versions = pads.map(p=>p.version);
    const {context} = getAudio();
    if (context.state==="suspended" && !context.startRendering) await context.resume();
    if (token!==generation || pads.some((p,i)=>steps[i].length && p.version!==versions[i])) return null;
    const clock = samplePlan(context.currentTime,decks,{grid,reference,hits:4});
    if (!clock) return null;
    const plan = {...clock,interval:clock.interval/4,hits:settings.bars*16,pattern:token,...settings};
    if (grid==="now") plan.start += 0.025;
    stopPattern();
    for (const [i,row] of steps.entries()) {
      if (!row.length) continue;
      pads[i].version++;
      schedule(i,plan,row);
    }
    return plan;
  }
  function stopPattern() {
    generation++;
    pads.forEach((pad,i)=>{ if (pad.voice?.pattern) stop(i); });
  }
  function schedule(index,plan,steps) {
    const pad = pads[index];
    const {context,mixBus} = getAudio();
    if (!bus) {
      bus = context.createGain();
      bus.gain.value = volume;
      bus.connect(mixBus);
    }
    release(pad);
    const gate = context.createGain();
    gate.connect(bus);
    const voice = pad.voice = {...plan,gate,sources:new Map()};
    for (const [i,step] of steps.entries()) {
      const t = sampleStepTime(plan,step);
      const bar = Math.floor(step/16);
      const limit = plan.chain ? (bar+1)*16 : plan.hits;
      const available = sampleStepTime(plan,Math.min(steps[i+1] ?? limit,limit))-t;
      const accents = plan.chain ? plan.chain[bar].accents : plan.accents;
      const strength = accents?.[index][step%16] ? 1.25 : 1;
      const duration = plan.hits===1 ? pad.buffer.duration : Math.min(available,pad.buffer.duration);
      const fade = Math.min(0.008,duration/3);
      const source = context.createBufferSource();
      const envelope = context.createGain();
      const gain = envelope.gain;
      source.buffer = pad.buffer;
      source.connect(envelope).connect(gate);
      gain.setValueAtTime(0,t);
      gain.linearRampToValueAtTime(strength,t+fade);
      gain.setValueAtTime(strength,t+duration-fade);
      gain.linearRampToValueAtTime(0,t+duration);
      voice.sources.set(source,t);
      source.onended = () => {
        source.disconnect();
        envelope.disconnect();
        voice.sources.delete(source);
        if (voice.sources.size) return;
        gate.disconnect();
        if (pad.voice===voice) {
          pad.voice = null;
          render(index,pad);
        }
      };
      source.start(t,0,duration);
    }
    render(index,pad);
  }
  function stopFor(deck) {
    pads.forEach((p,i)=>{ if (p.voice?.deck===deck) stop(i); });
  }
  function refresh() {
    pads.forEach((p,i)=>{
      const v = p.voice, d = v?.deck;
      if (!d) return;
      if (!d.audible || d.voice!==v.clock || d.bpm*d.rate!==v.bpm || d.beatOrigin!==v.origin) stop(i);
      else {
        const step = sampleStepAt(v,v.gate.context.currentTime)+1;
        if (step!==v.step) { v.step=step; render(i,p); }
      }
    });
  }
  return {assign,trigger,stop,level,stopFor,refresh,sequence,chain,stopPattern,
    playing:token=>pads.some(p=>p.voice?.pattern===token && token!=null),
    stopAll:()=>{ generation++; pads.forEach((_,i)=>stop(i)); },
    active:()=>pads.some(p=>p.voice)};
}

function installSampler(getAudio,decks) {
  const panel = document.getElementById("sampler");
  const level = document.getElementById("sample-level");
  const info = document.getElementById("sample-info");
  const api = window.musicSources?.takes;
  panel.hidden = !api;
  const slots = [];
  const grid = document.getElementById("sample-grid");
  const hits = document.getElementById("sample-hits");
  const clock = document.getElementById("sample-clock");
  const tempo = document.getElementById("sample-tempo");
  const options = () => ({grid:grid.value,hits:Number(hits.value),reference:clock.value});
  const tip = info.textContent;
  function refresh() {
    if (!panel.open) return;
    const free = grid.value==="now" && hits.value==="1";
    if (clock.disabled!==free) clock.disabled=free;
    const plan = free || !decks.some(d=>d.audible) ? null :
      samplePlan(getAudio().context.currentTime,decks,options());
    const text = free ? "Free play" : plan ? "Deck "+plan.deck.letter+" · "+plan.bpm.toFixed(1)+" BPM" :
      "Play a deck with BPM";
    if (tempo.textContent!==text) tempo.textContent=text;
  }
  for (const control of [grid,hits,clock]) control.onchange = ()=>{
    info.textContent = hits.value==="1" ? tip : "One bar · Each hit restarts the sample. Tap a running roll to stop.";
    refresh();
  };
  let pulse;
  const bank = sampleBank(getAudio,(i,pad)=>{
    const {play,clear} = slots[i];
    const voice = pad.voice;
    // Hidden windows may slow animation frames. Audio still runs on the Web Audio clock.
    if (voice?.deck && !pulse) pulse = setInterval(()=>{
      bank.refresh();
      if (!bank.active()) { clearInterval(pulse); pulse = null; }
    },32);
    const queued = !!voice && voice.start > voice.gate.context.currentTime;
    const rolling = voice?.hits>1;
    play.dataset.queued = String(queued);
    play.dataset.live = String(!!voice && !queued);
    play.dataset.clock = voice?.deck?.letter || "";
    slots[i].toggle = queued || rolling;
    const label = queued ? "Queued" : rolling ? (voice.step || 1)+"/"+voice.hits : pad.label;
    play.textContent = (i+1)+" · "+(label || "Empty");
    play.title = pad.buffer ? pad.label+" · "+pad.buffer.duration.toFixed(2)+" s · Shift + "+(i+1) : "Assign in Recordings";
    play.disabled = !pad.buffer;
    clear.hidden = !pad.buffer && !slots[i].saved;
  },decks);
  function save(i) {
    try {
      const key = "dj.sample."+i;
      if (slots[i].saved) localStorage.setItem(key,JSON.stringify(slots[i].saved));
      else localStorage.removeItem(key);
    } catch { info.textContent = "Sampler changes could not be saved on this PC."; }
  }
  async function load(i,item) {
    const slot = slots[i], token = ++slot.token;
    try {
      const data = await api("preview",{name:item.name,start:item.start,end:item.end});
      if (!data || token!==slot.token) return false;
      const buffer = await getAudio().context.decodeAudioData(
        data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength));
      if (token!==slot.token) return false;
      bank.assign(i,buffer,item.label);
      slot.saved = item;
      return true;
    } catch { return false; }
  }
  for(let i=0;i<4;i++) {
    const row = document.createElement("div");
    const play = document.createElement("button"), clear = document.createElement("button");
    clear.textContent = "×";
    clear.title = "Clear pad "+(i+1);
    clear.setAttribute("aria-label",clear.title);
    const slot = {play,clear,token:0};
    slots.push(slot);
    play.onclick = async () => {
      if (slot.toggle) return bank.stop(i);
      try {
        const started = await bank.trigger(i,options());
        if (!started) info.textContent = "Play the selected deck and set its BPM, or choose Instant and One shot.";
        else info.textContent = slot.toggle ? "Tap again to cancel. Stop samples silences all pads." : tip;
      } catch { info.textContent = "Audio unavailable."; }
    };
    clear.onclick = () => {
      slot.token++;
      slot.saved = null;
      bank.assign(i,null);
      save(i);
    };
    row.append(play,clear);
    document.getElementById("sample-pads").append(row);
    bank.assign(i,null);
    try {
      const item = JSON.parse(localStorage.getItem("dj.sample."+i));
      if (item && typeof item.label==="string") slot.saved = item;
    } catch {}
  }
  panel.addEventListener("toggle",async()=>{
    if (!panel.open) return;
    for (const [i,slot] of slots.entries()) {
      if (!slot.saved || !slot.play.disabled || slot.token) continue;
      slot.play.textContent = "Loading…";
      slot.clear.hidden = false;
      if (!await load(i,slot.saved) && slot.token===1) {
        slot.play.textContent = (i+1)+" · Missing";
        slot.play.title = "Restore the original WAV or assign another sample";
      }
    }
  });
  installSequencer(bank,slots,getAudio,info);
  level.oninput = () => bank.level(level.valueAsNumber/100);
  document.getElementById("sample-stop").onclick = bank.stopAll;
  document.addEventListener("keydown",event=>{
    if (!panel.open || event.repeat || !event.shiftKey || event.ctrlKey || event.altKey || event.metaKey ||
        document.querySelector("dialog[open]") || event.target.closest?.("input,select,textarea,[contenteditable]")) return;
    const match = /^Digit([1-4])$/.exec(event.code);
    if (match) {
      event.preventDefault();
      slots[Number(match[1])-1].play.click();
    }
  });
  return {
    active:bank.active, stopAll:bank.stopAll, stopFor:bank.stopFor, refresh,
    async assign(i,item) {
      if (!await load(i,item)) return false;
      save(i);
      panel.open = true;
      return true;
    }
  };
}

if (typeof module!=="undefined") module.exports = {sampleBank,samplePlan,patternRows,sampleStepAt,sampleStepTime};
