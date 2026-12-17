"use strict";

// Each deck has a permanent dry path. Retire a wet path only after it reaches zero.
function createEffects(deck) {
  const {ui} = deck;
  const buttons = [...ui.fxPanel.querySelectorAll("[data-effect]")];
  let ctx, input, dry, output, bass, active, impulse;
  let bassUntil = 0;
  function connect(context, high, level) {
    ctx = context;
    input = high;
    dry = ctx.createGain();
    output = ctx.createBiquadFilter();
    output.type = "lowshelf";
    output.frequency.value = 240;
    bass = output.gain;
    bass.value = 0;
    input.connect(dry).connect(output).connect(level);
  }
  function smooth(param, value, time, length=0.025) {
    param.cancelAndHoldAtTime(time);
    param.linearRampToValueAtTime(value,time+length);
  }
  function render() {
    for (const b of buttons) b.setAttribute("aria-pressed",b.dataset.effect===active?.name);
    ui.bassCut.setAttribute("aria-pressed",bassUntil>0);
    ui.fxBadge.textContent = [active?.name,bassUntil ? "Bass cut" : ""].filter(Boolean).join(" + ") || "Off";
    ui.fxControls.disabled = !deck.audible;
  }
  function balance() {
    const amount = ui.fxAmount.valueAsNumber/100;
    ui.fxReadout.textContent = ui.fxAmount.value + "%";
    if (!active) return;
    const now = ctx.currentTime;
    smooth(dry.gain,1-amount*0.5,now);
    smooth(active.wet.gain,amount*0.5,now);
  }
  function retire() {
    if (!active) return;
    const old = active;
    active = null;
    const now = ctx.currentTime;
    smooth(old.wet.gain,0,now);
    smooth(dry.gain,1,now);
    if (old.osc) old.osc.stop(now+0.035);
    if (old.feedback) smooth(old.feedback.gain,0,now);
    const detach = () => {
      if (ctx.state==="running" && ctx.currentTime < now+0.03) return setTimeout(detach,40);
      input.disconnect(old.node);
      old.node.disconnect();
      old.feedback?.disconnect();
      old.wet.disconnect();
    };
    setTimeout(detach,70);
  }
  function choose(name) {
    if (!deck.audible) return;
    const same = active?.name===name;
    retire();
    if (!same) {
      const wet = ctx.createGain();
      wet.gain.value = 0;
      const node = name==="Reverb" ? ctx.createConvolver() : ctx.createDelay(2);
      const fx = {name,node,wet};
      if (name==="Reverb") {
        if (!impulse) {
          impulse = ctx.createBuffer(2,Math.floor(ctx.sampleRate*1.4),ctx.sampleRate);
          for (let c=0;c<2;c++) {
            const samples = impulse.getChannelData(c);
            for (let i=0;i<samples.length;i++) samples[i]=(Math.random()*2-1)*(1-i/samples.length)**3;
          }
        }
        node.buffer = impulse;
      } else if (name==="Flanger") {
        node.delayTime.value = 0.003;
        fx.osc = ctx.createOscillator();
        fx.osc.frequency.value = 0.24;
        const depth = ctx.createGain();
        depth.gain.value = 0.002;
        fx.osc.connect(depth).connect(node.delayTime);
        fx.osc.start();
      } else {
        const beat = 60/((deck.bpm || 120)*deck.rate);
        node.delayTime.value = Math.min(1.98,beat*(name==="Echo" ? 1 : 0.5));
        if (name==="Echo") {
          fx.feedback = ctx.createGain();
          fx.feedback.gain.value = 0.35;
          node.connect(fx.feedback).connect(node);
        }
      }
      input.connect(node).connect(wet).connect(output);
      active = fx;
      balance();
    }
    render();
  }
  function cut() {
    if (!deck.audible) return;
    const now = ctx.currentTime;
    if (bassUntil>now) {
      smooth(bass,0,now);
      bassUntil = 0;
    } else {
      const beat = 60/((deck.bpm || 120)*deck.rate);
      const phase = (deck.positionAt(now)-deck.beatOrigin)/deck.rate;
      const next = now+Math.ceil((phase+0.01)/beat)*beat-phase;
      bassUntil = next+4*beat;
      smooth(bass,0,now,0.008);
      bass.setValueAtTime(0,next);
      bass.linearRampToValueAtTime(-24,next+0.025);
      bass.setValueAtTime(-24,bassUntil-0.025);
      bass.linearRampToValueAtTime(0,bassUntil);
    }
    render();
  }
  function reset() {
    retire();
    if (bassUntil) smooth(bass,0,ctx.currentTime);
    bassUntil = 0;
    render();
  }
  for (const button of buttons) button.onclick = () => choose(button.dataset.effect);
  ui.bassCut.onclick = cut;
  ui.fxAmount.oninput = balance;
  ui.fxReset.onclick = reset;
  return {connect,reset,render,tick() {
    if (bassUntil && ctx.currentTime>=bassUntil) {
      bassUntil = 0;
      render();
    }
  }};
}
