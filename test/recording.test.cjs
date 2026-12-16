"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { createWriter } = require("../recording.cjs");

test("keep complete stereo blocks playable when a partial write fills disk", async t => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "take-"));
  t.after(() => fs.rm(folder, { recursive: true }));
  const writer = await createWriter(folder, 48000);
  await writer.append(Int16Array.of(32767,-32767,12,-12));
  const previous = await fs.readFile(writer.filename);
  const write = writer.file.write.bind(writer.file);
  writer.file.write = async (data, offset, length, at) => {
    if (offset) throw Object.assign(Error("full"), {code:"ENOSPC"});
    return write(data, offset, 2, at);
  };
  await assert.rejects(writer.append(Int16Array.of(1,2)), {code:"ENOSPC"});
  writer.file.write = write;
  const data = await fs.readFile(await writer.finish());
  assert.deepEqual(data, previous);
  assert.equal(data.readUInt32LE(40), 8);
  assert.equal(data.readInt16LE(46), -32767);
});
