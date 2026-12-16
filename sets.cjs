"use strict";
const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { readEntry } = require("./playlists.cjs");

function setStore(folder) {
  const refs = new Map();
  const locations = new Map();
  const register = source => {
    if (!source) return null;
    const key = source.filename || source.url;
    if (locations.has(key)) return locations.get(key);
    const id = randomUUID();
    locations.set(key,id);
    refs.set(id, source);
    return id;
  };
  function filename(slot) {
    if (![1,2,3].includes(slot)) throw Error("Invalid slot");
    return path.join(folder, "set-" + slot + ".json");
  }
  async function read(file) {
    const data = JSON.parse(await fs.readFile(file, "utf8"));
    if (data.version !== 1 || data.decks?.length !== 3 || !Array.isArray(data.sources) ||
      !Array.isArray(data.favorites) || !Array.isArray(data.playlist)) throw Error("Invalid set");
    return data;
  }
  async function open(slot) {
    const file = filename(slot);
    let data, recovered = false;
    try { data = await read(file); }
    catch { data = await read(file + ".bak"); recovered = true; }
    for (const [id, source] of data.sources) {
      refs.set(id, source);
      locations.set(source.filename || source.url, id);
    }
    delete data.sources;
    return { ...data, recovered };
  }
  async function save(slot, state) {
    const file = filename(slot);
    const ids = new Set([...state.decks, ...state.playlist, ...state.favorites].map(item => item?.ref).filter(Boolean));
    const sources = [...ids].filter(id => refs.has(id)).map(id => [id, refs.get(id)]);
    const json = JSON.stringify({ ...state, version: 1, sources });
    await fs.mkdir(folder, {recursive:true});
    const temp = file + ".tmp";
    await fs.writeFile(temp, json, {flush:true});
    await read(temp);
    // Never replace a good backup with a damaged primary.
    if (await read(file).catch(() => null)) {
      await fs.copyFile(file, file + ".prev");
      await fs.rename(file + ".prev", file + ".bak");
    }
    await fs.rename(temp, file);
    return true;
  }
  async function available(ids) {
    return Promise.all(ids.map(async id => {
      const source = refs.get(id);
      if (source?.kind === "online") return false;
      if (!source?.filename) return false;
      return fs.stat(source.filename).then(s => s.isFile(), () => false);
    }));
  }
  return { register, save, open, available, audio: id => readEntry({source:refs.get(id)}, new AbortController().signal) };
}

function connectSets(window, isMixer) {
  const { app, ipcMain } = require("electron");
  const store = setStore(path.join(app.getPath("userData"),"sets"));
  ipcMain.handle("sets:action", async (event, action, arg, state) => {
    if (!isMixer(event)) return null;
    try {
      switch (action) {
        case "local": return arg ? store.register({kind:"file", filename:arg}) : null;
        case "save": return await store.save(arg, state);
        case "open": return await store.open(arg);
        case "available": return await store.available(arg);
        case "audio": return (await store.audio(arg)).bytes;
      }
    } catch { return null; }
  });
  return store;
}
module.exports = { setStore, connectSets };
