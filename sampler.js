"use strict";

// Each trigger owns its envelope. A retiring source cannot clear a newer voice.
function sampleBank(getAudio, render) {
  const pads = Array.from({length:4},()=>({version:0}));
  let bus, volume = 0.5;
  function level(value) {
    if (!Number.isFinite(value) || value<0 || value>1) return;
    volume = value;
    if (bus) bus.gain.setTargetAtTime(volume,bus.context.currentTime,0.01);
  }
  function release(pad) {
    const old = pad.voice;
    if (!old) return;
    pad.voice = null;
    const t = old.source.context.currentTime;
    old.gain.setValueAtTime(1,t);
    old.gain.linearRampToValueAtTime(0,t+0.008);
    old.source.stop(t+0.009);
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
  async function trigger(index) {
    const pad = pads[index];
    if (!pad.buffer) return false;
    const version = ++pad.version;
    const {context,mixBus} = getAudio();
    if (context.state==="suspended" && !context.startRendering) await context.resume();
    if (version!==pad.version) return false;
    if (!bus) {
      bus = context.createGain();
      bus.gain.value = volume;
      bus.connect(mixBus);
    }
    const source = context.createBufferSource();
    const envelope = context.createGain();
    const gain = envelope.gain;
    source.buffer = pad.buffer;
    const gate = context.createGain();
    source.connect(envelope).connect(gate);
    gate.connect(bus);
    release(pad);
    const t = context.currentTime, duration = pad.buffer.duration;
    const fade = Math.min(0.008,duration/3);
    gain.setValueAtTime(0,t);
    gain.linearRampToValueAtTime(1,t+fade);
    gain.setValueAtTime(1,t+duration-fade);
    gain.linearRampToValueAtTime(0,t+duration);
    source.onended = () => {
      source.disconnect();
      envelope.disconnect();
      gate.disconnect();
      if (pad.voice?.source===source) {
        pad.voice = null;
        render(index,pad);
      }
    };
    source.start(t);
    pad.voice = {source,gain:gate.gain};
    render(index,pad);
    return true;
  }
  return {assign,trigger,stop,level,stopAll:()=>pads.forEach((_,i)=>stop(i)),
    active:()=>pads.some(p=>p.voice)};
}

function installSampler(getAudio) {
  const panel = document.getElementById("sampler");
  const level = document.getElementById("sample-level");
  const info = document.getElementById("sample-info");
  const api = window.musicSources?.takes;
  panel.hidden = !api;
  const slots = [];
  const bank = sampleBank(getAudio,(i,pad)=>{
    const {play,clear} = slots[i];
    play.dataset.live = String(!!pad.voice);
    play.textContent = (i+1)+" · "+(pad.label || "Empty");
    play.title = pad.buffer ? pad.label+" · "+pad.buffer.duration.toFixed(2)+" s · Shift + "+(i+1) : "Assign in Recordings";
    play.disabled = !pad.buffer;
    clear.hidden = !pad.buffer && !slots[i].saved;
  });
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
    play.onclick = () => bank.trigger(i).catch(()=>{ info.textContent = "Audio unavailable."; });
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
    active:bank.active, stopAll:bank.stopAll,
    async assign(i,item) {
      if (!await load(i,item)) return false;
      save(i);
      panel.open = true;
      return true;
    }
  };
}

if (typeof module!=="undefined") module.exports = {sampleBank};
