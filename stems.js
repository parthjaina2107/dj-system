"use strict";

const stemNames = { vocals: "Vocals", drums: "Drums", bass: "Bass", other: "Other" };

// Spread full windows evenly so the final prediction always has context.
function stemWindows(length, sampleRate, quality = false) {
  const windows = [];
  const size = Math.min(length, sampleRate * 11);
  const steps = Math.ceil((length - size) / (sampleRate * (quality ? 8 : 10)));
  for (let i = 0; i <= steps; i++) {
    const start = Math.round(i * (length - size) / (steps || 1));
    windows.push({ start, end: start + size, overlap: i ? windows[i - 1].end - start : 0 });
  }
  return windows;
}

function writeStemWindow(input, output, result, { start, end, overlap }) {
  const fade = new Float32Array(overlap);
  for (let i = 0; i < overlap; i++) fade[i] = 0.5 - 0.5 * Math.cos(Math.PI * i / overlap);
  for (let channel = 0; channel < input.numberOfChannels; channel++) {
    for (const key of ["vocals", "drums", "bass"]) {
      const target = output[key].getChannelData(channel);
      const chunk = result[key][channel];
      if (chunk.length !== end - start) throw new Error("Incorrect stem length");
      for (let i = 0; i < overlap; i++) {
        target[start + i] += (chunk[i] - target[start + i]) * fade[i];
      }
      target.set(chunk.subarray(overlap), start + overlap);
    }
    // Assign the residual to Other so unity faders reproduce the input.
    const raw = input.getChannelData(channel);
    const vocals = output.vocals.getChannelData(channel);
    const drums = output.drums.getChannelData(channel);
    const bass = output.bass.getChannelData(channel);
    const other = output.other.getChannelData(channel);
    for (let i = start; i < end; i++) other[i] = raw[i] - vocals[i] - drums[i] - bass[i];
  }
}

function stemGain(control, soloing) {
  return control.muted || (soloing && !control.solo) ? 0 : control.level / 100;
}

function createStemControls(deck, onChange) {
  const controls = {};
  for (const [key, label] of Object.entries(stemNames)) {
    const row = document.createElement("div");
    row.className = "stem-row";
    row.dataset.stem = key;
    const name = document.createElement("span");
    name.textContent = label;
    const slider = document.createElement("input");
    slider.type = "range";
    slider.setAttribute("aria-label", label + " level on Deck " + deck.letter);
    const value = document.createElement("span");
    const buttons = {};
    function render() {
      const control = controls[key];
      slider.value = control.level;
      slider.style.setProperty("--range-progress", control.level + "%");
      value.textContent = control.level + "%";
      slider.setAttribute("aria-valuetext", value.textContent);
      for (const prop of ["muted", "solo"]) buttons[prop].setAttribute("aria-pressed", control[prop]);
    }
    controls[key] = { level: 100, muted: false, solo: false, render };
    slider.addEventListener("input", () => {
      controls[key].level = slider.valueAsNumber;
      render();
      onChange();
    });
    row.append(name, slider, value);
    for (const [prop, action] of [["muted", "Mute"], ["solo", "Solo"]]) {
      const button = document.createElement("button");
      button.type = "button";
      button.title = action + " " + label + " on Deck " + deck.letter;
      button.setAttribute("aria-label", button.title);
      button.textContent = action[0];
      button.addEventListener("click", () => {
        controls[key][prop] = !controls[key][prop];
        render();
        onChange();
      });
      buttons[prop] = button;
      row.append(button);
    }
    deck.ui.stemControls.append(row);
    render();
  }
  return controls;
}

if (typeof module !== "undefined") module.exports = { stemWindows, writeStemWindow, stemGain };
