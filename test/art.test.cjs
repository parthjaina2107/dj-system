"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { albumPicture } = require("../turntable.js");

test("read embedded cover bytes and ignore malformed ID3 frames", async () => {
  const frame = Buffer.concat([Buffer.from("APIC"), Buffer.from([0,0,0,18,0,0,0]),
    Buffer.from("image/jpeg"), Buffer.from([0,3,0,255,216,255,217])]);
  for (const version of [3,4]) {
    const data = Uint8Array.from([73,68,51,version,0,0,0,0,0,frame.length,...frame]);
    const cover = albumPicture(data);
    assert.equal(cover.type, "image/jpeg");
    assert.deepEqual([...new Uint8Array(await cover.arrayBuffer())], [255,216,255,217]);
    assert.equal(albumPicture(data.slice(0,-1)), undefined);
    data[17] = 255;
    assert.equal(albumPicture(data), undefined);
  }
});
