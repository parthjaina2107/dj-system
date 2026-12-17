"use strict";

// Each entry is a complete SCNet input window. Names, URLs and file paths
// are deliberately excluded. Changing the model or audio invalidates a hit.
function createStemCache(limit = 1024 ** 3) {
  let connection;
  function database() {
    if (!connection) connection = new Promise((resolve, reject) => {
      const request = indexedDB.open("dj-stem-cache", 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore("windows");
        request.result.createObjectStore("sizes");
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return connection;
  }

  async function key(channels, rate, detail) {
    const hashes = await Promise.all(channels.map(async samples => {
      const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", samples));
      return Array.from(bytes, x => x.toString(16).padStart(2, "0")).join("");
    }));
    return ["scnet-v1", detail === "studio" ? "studio-v1" : detail ? "large" : "base", rate, ...hashes].join("/");
  }

  async function transaction(mode, run) {
    const db = await database();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(["windows", "sizes"], mode);
      tx.onabort = () => reject(tx.error ?? new Error("Cache transaction failed"));
      const value = run(tx.objectStore("windows"), tx.objectStore("sizes"));
      tx.oncomplete = () => resolve(value?.result);
    });
  }

  async function put(id, result) {
    const bytes = Object.values(result).flat().reduce((n, data) => n + data.byteLength, 0);
    if (bytes > limit) throw new Error("Stem window exceeds cache limit");
    await transaction("readwrite", (windows, sizes) => {
      const entries = sizes.getAll();
      entries.onsuccess = () => {
        const others = entries.result.filter(entry => entry.id !== id).sort((a, b) => a.time - b.time);
        let total = others.reduce((n, entry) => n + entry.bytes, bytes);
        for (const entry of others) {
          if (total <= limit) break;
          windows.delete(entry.id);
          sizes.delete(entry.id);
          total -= entry.bytes;
        }
        windows.put(result, id);
        sizes.put({ id, bytes, time: Date.now() }, id);
      };
    });
  }

  return {
    key, put,
    get: id => transaction("readonly", windows => windows.get(id)),
    async size() {
      const entries = await transaction("readonly", (_, sizes) => sizes.getAll());
      return entries.reduce((n, entry) => n + entry.bytes, 0);
    },
    clear: () => transaction("readwrite", (windows, sizes) => {
      windows.clear();
      sizes.clear();
    })
  };
}
