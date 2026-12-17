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

if (typeof module!=="undefined") module.exports = {sampleBank};
