"use strict";

const { app, BrowserWindow } = require("electron");
const assert = require("node:assert/strict");
const path = require("node:path");
const os = require("node:os");
const fs = require("node:fs");

// Never run an eviction test against the user's actual cache.
app.setPath("userData", fs.mkdtempSync(path.join(os.tmpdir(), "dj-cache-test-")));
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false });
  await win.loadFile(path.join(__dirname, "..", "index.html"));
  const evaluate = fn => win.webContents.executeJavaScript("(" + fn.toString() + ")()");
  const ids = await evaluate(async () => {
    const store = createStemCache(48);
    const input = [new Float32Array([0.25, -0.5])];
    const keys = await Promise.all([
      store.key(input, 44100, false), store.key(input, 48000, false),
      store.key(input, 44100, "studio"), store.key(input, 44100, true), store.key([new Float32Array(2)], 44100, false)
    ]);
    const result = { bass: input, drums: input, vocals: input };
    await store.put(keys[0], result);
    await store.put(keys[0], result);
    return [keys, await store.size()];
  });
  assert.equal(new Set(ids[0]).size, 5);
  assert.equal(ids[1], 24);
  await win.loadFile(path.join(__dirname, "..", "index.html"));
  const result = await evaluate(async () => {
    const store = createStemCache(48);
    const id = await store.key([new Float32Array([0.25, -0.5])], 44100, false);
    const saved = await store.get(id);
    await store.put("second", saved);
    await store.put("third", saved);
    const full = await store.size();
    const evicted = !await store.get(id);
    await store.clear();
    return [saved.vocals[0][1], full, evicted, await store.size()];
  });
  assert.deepEqual(result, [-0.5, 48, true, 0]);
  console.log("Cache keys, overwrite, reload, eviction and cleanup passed");
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
