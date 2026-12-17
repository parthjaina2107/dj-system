"use strict";
class MasterCapture extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.high = options?.processorOptions?.bits === 24;
    this.allocate();
    this.ramp = Math.round(sampleRate * 0.005);
    this.level = this.ramp;
    this.paused = false;
    this.used = this.pending = 0;
    this.port.onmessage = ({ data }) => {
      if (data === "ack") this.pending--;
      else if (!this.done) {
        if (data === "pause" || data === "resume") this.paused = data === "pause";
        else if (data === "mark") {
          this.flush();
          this.port.postMessage("mark");
        } else this.stop(data);
      }
    };
  }
  allocate() {
    this.block = this.high ? new Uint8Array(32768 * 3) : new Int16Array(32768);
  }
  sample(value) {
    const x = Math.max(-1, Math.min(1, value));
    if (!this.high) {
      this.block[this.used++] = Math.round(x * 32767);
      return;
    }
    const n = Math.round(x * 8388607);
    this.block[this.used++] = n;
    this.block[this.used++] = n >> 8;
    this.block[this.used++] = n >> 16;
  }
  flush() {
    if (!this.used) return;
    const pcm = this.block.subarray(0, this.used);
    this.port.postMessage(pcm, [pcm.buffer]);
    this.pending++;
    this.used = 0;
    this.allocate();
  }
  stop(reason) {
    this.done = true;
    this.flush();
    this.port.postMessage(reason);
  }
  process([input]) {
    if (this.done) return false;
    const [left, right = left] = input;
    if (!left) return true;
    for (let i = 0; i < left.length; i++) {
      if (this.paused && !this.level) break;
      if (this.paused) this.level--;
      else if (this.level < this.ramp) this.level++;
      const gain = this.level / this.ramp;
      this.sample(left[i] * gain);
      this.sample(right[i] * gain);
      if (this.used === this.block.length || !this.level) {
        this.flush();
        if (this.pending >= 12) { this.stop("slow"); return false; }
      }
    }
    return true;
  }
}
registerProcessor("master-capture", MasterCapture);
