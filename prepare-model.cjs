"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const { createHash } = require("node:crypto");

async function prepare(model, revision, digest) {
  const name = model + ".int8.onnx";
  const url = "https://huggingface.co/audiojs/" + model + "/resolve/" + revision + "/" + name;
  const valid = bytes => createHash("sha256").update(bytes).digest("hex") === digest;
  const folder = path.join(__dirname, "models", model);
  const target = path.join(folder, name);
  const current = await fs.readFile(target).catch(() => null);
  if (current && valid(current)) return;
  console.log("Preparing offline model", model);
  const response = await fetch(url, { signal: AbortSignal.timeout(120000) });
  if (!response.ok) throw new Error("SCNet download failed: " + response.status);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!valid(bytes)) throw new Error("SCNet model checksum mismatch");
  await fs.mkdir(folder, { recursive: true });
  await fs.writeFile(target, bytes);
}

Promise.all([
  prepare("scnet", "e71bcdb42bce1d62b7fae25ba90fcbcf90f73f46", "98228931494151762a1c4ab1ec7899a894b1f81fd4a509921a9d2f9bacc50845"),
  prepare("scnet-large", "95f22d9e68f6cab78aef358f1a0de248d4edf805", "b2dc586a1e0e6c0afe4915e9057ea29111397b7bbf589edc3d85de91de79cd72")
]).catch(error => { console.error(error); process.exitCode = 1; });
