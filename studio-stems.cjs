"use strict";
// Keep the first drum estimate to avoid softening attacks. Other is reconstructed by subtraction.
const parts = ["vocals","bass"];

// Shift the model's analysis grid and swap ears. Keep the input size fixed so
// an eleven-second window still costs one inference per pass.
function secondView(channels, rate) {
  const length = channels[0].length;
  const shift = Math.min(Math.round(0.217*rate),Math.floor(length/5));
  const data = channels.slice().reverse().map(channel => {
    const output = new Float32Array(length);
    for (let i=0;i<shift;i++) output[i]=channel[shift-i];
    output.set(channel.subarray(0,length-shift),shift);
    return output;
  });
  return {data,shift};
}

function combineViews(first, second, count, shift) {
  const length = first.vocals[0].length;
  const shared = length-shift;
  const fade = Math.min(shift, Math.floor(shared/2));
  const blend = new Float32Array(shared);
  for (let i=0;i<shared;i++) {
    const x = fade ? Math.min(1,(shared-1-i)/fade) : 1;
    blend[i] = 0.25 - 0.25*Math.cos(Math.PI*x);
  }
  for (const part of parts) {
    for (let c=0;c<count;c++) {
      const dest=first[part][c], src=second[part][count-1-c];
      if (dest.length!==length || src.length!==length) throw Error("Mismatched inference windows");
      for (let i=0;i<shared;i++) dest[i]+=(src[i+shift]-dest[i])*blend[i];
    }
  }
  return first;
}

module.exports = {secondView,combineViews};
