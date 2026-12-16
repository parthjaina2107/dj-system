"use strict";

const fullTurn = 2 * Math.PI;

function bandEnergy(spectrum, hzPerBin, fromHz, toHz) {
  const start = Math.max(1, Math.ceil(fromHz / hzPerBin));
  const end = Math.min(spectrum.length, Math.ceil(toHz / hzPerBin));
  let power = 0;
  for (let index = start; index < end; index++) {
    power += (spectrum[index] / 255) ** 2;
  }
  return Math.sqrt(power / Math.max(1, end - start));
}

class MixStage {
  constructor(canvas, roomGlow) {
    this.canvas = canvas;
    this.roomGlow = roomGlow;
    this.context = canvas.getContext("2d", { alpha: false });
    this.motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    this.scene = "aurora";
    this.width = 0;
    this.height = 0;
    this.bass = 0;
    this.mids = 0;
    this.highs = 0;
    this.bassFloor = 0;
    this.previousBass = 0;
    this.previousLevel = 0;
    this.pulse = 0;
    this.lastHit = -1;
    this.ripples = [];
    this.particleCount = 92;
    this.budget = 0;
    this.pointer = { x: 0, y: 0, targetX: 0, targetY: 0 };
    this.dirty = true;
    this.stars = Array.from({ length: 92 }, (_, index) => {
      const scatter = Math.sin((index + 1) * 391.77) * 8143.37;
      const x = scatter - Math.floor(scatter);
      const y = ((index * 31) % 101) / 101;
      return { x, y, size: 0.5 + (index % 7) * 0.14, phase: index * 1.58 };
    });

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.motion.addEventListener("change", () => {
      this.dirty = true;
      this.lastFrame = undefined;
    });
    const stage = canvas.parentElement;
    stage.addEventListener("pointermove", event => {
      const box = stage.getBoundingClientRect();
      this.pointer.targetX = (event.clientX - box.left) / box.width - 0.5;
      this.pointer.targetY = (event.clientY - box.top) / box.height - 0.5;
    });
    stage.addEventListener("pointerleave", () => {
      this.pointer.targetX = 0;
      this.pointer.targetY = 0;
    });
  }

  resize() {
    this.width = this.canvas.clientWidth;
    this.height = this.canvas.clientHeight;
    const scale = Math.min(1.75, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(this.width * scale);
    this.canvas.height = Math.round(this.height * scale);
    this.context?.setTransform(scale, 0, 0, scale, 0, 0);
    this.dirty = true;
  }

  setScene(scene) {
    this.scene = scene;
    this.dirty = true;
  }

  updateMotion(time, elapsed, spectrum, hzPerBin, peak) {
    const level = Math.min(1, Math.sqrt(peak));
    const bass = spectrum ? bandEnergy(spectrum, hzPerBin, 26, 165) : 0;
    const mids = spectrum ? bandEnergy(spectrum, hzPerBin, 165, 1150) : 0;
    const highs = spectrum ? bandEnergy(spectrum, hzPerBin, 1150, 7600) : 0;
    const response = 1 - Math.exp(-elapsed * 12);
    this.bass += (bass - this.bass) * response;
    this.mids += (mids - this.mids) * response;
    this.highs += (highs - this.highs) * response;

    const bassAttack = bass - this.previousBass;
    const levelAttack = level - this.previousLevel;
    const kick = bass > this.bassFloor + 0.07 && bassAttack > 0.055;
    const transient = levelAttack > 0.14 && bass > 0.27;
    if (peak > 0.016 && time - this.lastHit > 0.18 && (kick || transient)) {
      const strength = Math.min(1, 0.45 + bassAttack * 1.5 + level * 0.4);
      this.pulse = strength;
      this.lastHit = time;
      this.ripples.push({ start: time, strength });
    }
    this.pulse *= Math.exp(-elapsed * 4.5);
    this.bassFloor += (bass - this.bassFloor) * (1 - Math.exp(-elapsed * 2.2));
    this.previousBass = bass;
    this.previousLevel = level;
    this.pointer.x += (this.pointer.targetX - this.pointer.x) * response;
    this.pointer.y += (this.pointer.targetY - this.pointer.y) * response;
    this.ripples = this.ripples.filter(ripple => time - ripple.start < 0.76);
  }

  draw(timestamp, spectrum, hzPerBin, peak) {
    if (!this.context || !this.width || !this.height) return;
    const still = this.motion.matches;
    if (still && !this.dirty) return;
    const time = still ? 2.5 : timestamp / 1000;
    // Shed decorative work before affecting waveforms or transport updates.
    if (this.lastFrame !== undefined && !still) {
      const delta = time - this.lastFrame;
      this.budget = delta > 0.026 ? Math.min(0, this.budget) - 1 : Math.max(0, this.budget) + 1;
      if (this.budget <= -6 || this.budget >= 90) {
        this.particleCount = Math.max(12, Math.min(92, this.particleCount + (this.budget < 0 ? -20 : 8)));
        this.budget = 0;
      }
    }
    const elapsed = this.lastFrame === undefined ? 1 / 60 : Math.min(0.1, Math.max(0, time - this.lastFrame));
    this.lastFrame = time;
    this.dirty = false;

    if (still) {
      this.bass = this.mids = this.highs = this.pulse = 0;
      this.ripples.length = 0;
      this.pointer.x = this.pointer.y = 0;
    } else {
      this.updateMotion(time, elapsed, spectrum, hzPerBin, peak);
    }
    this.roomGlow.style.opacity = (0.35 + this.pulse * 0.45).toFixed(2);
    this.drawSky(time);
    if (this.scene === "orbit") this.drawOrbit(time);
    else this.drawAurora(time);
    this.drawRipples(time);
    const ctx = this.context;
    ctx.save();
    ctx.translate(this.width * (this.scene === "orbit" ? 0.68 : 0.75), this.height * 0.48);
    ctx.globalCompositeOperation = "lighter";
    for (const hit of this.ripples) {
      const age = (time - hit.start) / 0.76;
      ctx.globalAlpha = hit.strength * (1 - age) ** 2;
      for (let i = 0; i < this.particleCount / 2; i++) {
        const star = this.stars[i];
        const angle = i * 2.4 + hit.start;
        const radius = (0.06 + Math.sqrt(age) * (0.3 + star.x)) * Math.min(this.height, this.width * 0.55);
        const size = star.size * (2.5 - age);
        ctx.fillStyle = i % 2 ? "#7affef" : "#ff9ada";
        ctx.fillRect(Math.cos(angle) * radius, Math.sin(angle) * radius * 0.62, size, size);
      }
    }
    ctx.restore();
  }

  glow(x, y, radius, rgb, opacity) {
    const ctx = this.context;
    const color = ctx.createRadialGradient(x, y, 0, x, y, radius);
    color.addColorStop(0, `rgba(${rgb}, ${opacity})`);
    color.addColorStop(0.42, `rgba(${rgb}, ${opacity * 0.36})`);
    color.addColorStop(1, `rgba(${rgb}, 0)`);
    ctx.fillStyle = color;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }

  drawSky(time) {
    const { context: ctx, width: w, height: h, pulse, highs } = this;
    ctx.fillStyle = "#100d1d";
    ctx.fillRect(0, 0, w, h);
    this.glow(w * 0.61, h * 0.68, Math.max(w * 0.44, h), "118, 67, 218", 0.42 + pulse * 0.17);
    this.glow(w * 0.87, h * 0.24, Math.max(w * 0.27, h), "47, 155, 165", 0.29 + this.bass * 0.22);
    this.glow(w * 0.53, h * 0.15, h * 1.25, "189, 90, 235", 0.14 + this.mids * 0.23);

    ctx.fillStyle = "#cdbbff";
    for (let index = 0; index < this.particleCount; index++) {
      const star = this.stars[index];
      const drift = Math.sin(time * 0.37 + star.phase) * 10 + this.pointer.x * 15;
      const x = w * (0.22 + star.x * 0.79) + drift;
      const y = h * star.y + Math.cos(time * 0.29 + star.phase) * 6;
      ctx.globalAlpha = 0.16 + (0.4 + highs * 0.43) * (0.5 + 0.5 * Math.sin(time * 1.7 + star.phase));
      const size = star.size * (1 + pulse * 0.32);
      ctx.fillRect(x, y, size, size);
    }
    ctx.globalAlpha = 1;
  }

  drawAurora(time) {
    const { context: ctx, width: w, height: h, pulse } = this;
    const stroke = ctx.createLinearGradient(w * 0.2, h * 0.8, w, h * 0.22);
    stroke.addColorStop(0, "#8060e000");
    stroke.addColorStop(0.23, "#9671fe86");
    stroke.addColorStop(0.49, "#d281ffbb");
    stroke.addColorStop(0.68, "#8f96ffca");
    stroke.addColorStop(0.85, "#83fdebcf");
    stroke.addColorStop(1, "#589dda12");

    ctx.save();
    ctx.globalCompositeOperation = "screen";
    ctx.strokeStyle = stroke;
    const strands = 25;
    for (let lane = 0; lane < strands; lane++) {
      const offset = (lane / (strands - 1)) * 2 - 1;
      ctx.beginPath();
      for (let point = 0; point <= 104; point++) {
        const f = point / 104;
        const x = w * (0.08 + f * 0.96);
        const sway = Math.sin(f * 8.6 - time * 0.66 + offset * 0.67);
        const roll = Math.cos(f * 15.2 + time * 0.53 + offset * 1.62);
        const fold = Math.sin(Math.PI * f) ** 1.4;
        const center = 0.69 - f * 0.41 + sway * (0.14 + this.mids * 0.11 + pulse * 0.07);
        const spread = fold * (0.16 + this.bass * 0.09 + pulse * 0.06);
        const y = h * (center + offset * spread + roll * (0.045 + fold * 0.075)) + this.pointer.y * 15;
        if (point === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.globalAlpha = 0.045 + pulse * 0.085;
      ctx.lineWidth = 8 + 8 * pulse;
      ctx.stroke();
      ctx.globalAlpha = 0.31 + pulse * 0.22 + this.highs * 0.14;
      ctx.lineWidth = lane % 7 === 0 ? 1.7 : 0.75;
      ctx.stroke();
    }
    ctx.restore();
  }

  drawOrbit(time) {
    const { context: ctx, width: w, height: h, pulse } = this;
    const x = w * 0.68 + this.pointer.x * 23;
    const y = h * 0.49 + this.pointer.y * 19;
    const radius = Math.min(w * 0.31, h * 1.65);
    this.glow(x, y, h * 0.94, "151, 102, 249", 0.27 + pulse * 0.26);
    const stroke = ctx.createLinearGradient(-radius, h * 0.45, radius, -h * 0.38);
    stroke.addColorStop(0, "#578ac65e");
    stroke.addColorStop(0.3, "#b482fbd9");
    stroke.addColorStop(0.59, "#f6beffd9");
    stroke.addColorStop(0.87, "#71fce3e8");
    stroke.addColorStop(1, "#4fa2c531");

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.19 + Math.sin(time * 0.32) * 0.045);
    ctx.globalCompositeOperation = "screen";
    ctx.strokeStyle = stroke;
    for (let ring = 0; ring < 15; ring++) {
      const scale = 0.24 + ring * 0.05;
      const stretch = 1 + 0.12 * pulse + 0.06 * this.bass;
      ctx.beginPath();
      for (let point = 0; point <= 90; point++) {
        const angle = (point / 90) * fullTurn;
        const warp = Math.sin(3 * angle + time * 0.95 + ring * 0.35) * (0.06 + 0.07 * this.mids);
        const px = Math.cos(angle) * radius * (scale + warp) * stretch;
        const py = Math.sin(angle) * h * 0.35 * (scale + warp) * stretch + Math.cos(2 * angle + ring * 0.29 - time * 0.7) * h * 0.05;
        if (point === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.globalAlpha = 0.21 + ring * 0.016 + pulse * 0.19;
      ctx.lineWidth = ring % 5 === 0 ? 1.8 : 0.82;
      ctx.stroke();
    }
    for (let satellite = 0; satellite < 7; satellite++) {
      const angle = time * (0.38 + satellite * 0.035) + satellite * 1.8;
      const distance = 0.28 + satellite * 0.095;
      this.glow(Math.cos(angle) * radius * distance, Math.sin(angle) * h * 0.35 * distance, 4 + pulse * 5, "193, 166, 255", 0.85);
    }
    ctx.restore();
  }

  drawRipples(time) {
    const { context: ctx, width: w, height: h } = this;
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    for (const { start, strength } of this.ripples) {
      const progress = (time - start) / 0.76;
      const spread = 1 - (1 - progress) ** 2;
      const center = this.scene === "orbit" ? 0.68 : 0.75;
      ctx.beginPath();
      ctx.ellipse(w * center, h * 0.48, h * (0.15 + spread * 1.24), h * (0.055 + spread * 0.37), -0.21, 0, fullTurn);
      ctx.strokeStyle = `rgba(178, 222, 255, ${(1 - progress) ** 2 * strength * 0.65})`;
      ctx.lineWidth = 1.7 - progress;
      ctx.stroke();
    }
    ctx.restore();
  }
}
