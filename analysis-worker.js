"use strict";

importScripts("mashup.js");

self.onmessage = ({ data: { samples, sampleRate } }) => {
  self.postMessage(analyzeTrack(samples, sampleRate));
};
