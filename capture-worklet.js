"use strict";
class MasterCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.block = new Int16Array(32768);
    this.used = this.pending = 0;
    this.port.onmessage = ({ data }) => {
      if (data === "ack") this.pending--;
      else if (!this.done) this.stop(data);
    };
  }
  flush() {
    if (!this.used) return;
    const pcm = this.block.subarray(0, this.used);
    this.port.postMessage(pcm, [pcm.buffer]);
    this.pending++;
    this.used = 0;
    this.block = new Int16Array(32768);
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
      this.block[this.used++] = Math.round(Math.max(-1, Math.min(1, left[i])) * 32767);
      this.block[this.used++] = Math.round(Math.max(-1, Math.min(1, right[i])) * 32767);
      if (this.used === this.block.length) {
        this.flush();
        if (this.pending >= 12) { this.stop("slow"); return false; }
      }
    }
    return true;
  }
}
registerProcessor("master-capture", MasterCapture);
