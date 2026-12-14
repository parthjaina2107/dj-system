"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const { createHash } = require("node:crypto");

const name = "scnet.int8.onnx";
const url = "https://huggingface.co/audiojs/scnet/resolve/e71bcdb42bce1d62b7fae25ba90fcbcf90f73f46/" + name;
const digest = "98228931494151762a1c4ab1ec7899a894b1f81fd4a509921a9d2f9bacc50845";
const valid = bytes => createHash("sha256").update(bytes).digest("hex") === digest;

async function prepare() {
  const folder = path.join(__dirname, "models", "scnet");
  const target = path.join(folder, name);
  const current = await fs.readFile(target).catch(() => null);
  if (current && valid(current)) return;
  console.log("Preparing the offline SCNet model (13 MB)…");
  const response = await fetch(url, { signal: AbortSignal.timeout(120000) });
  if (!response.ok) throw new Error("SCNet download failed: " + response.status);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!valid(bytes)) throw new Error("SCNet model checksum mismatch");
  await fs.mkdir(folder, { recursive: true });
  await fs.writeFile(target, bytes);
}

prepare().catch(error => { console.error(error); process.exitCode = 1; });
