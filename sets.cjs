"use strict";
const fs = require("node:fs/promises");
const path = require("node:path");
const { createReadStream } = require("node:fs");
const { createHash, randomUUID } = require("node:crypto");
const { readEntry } = require("./playlists.cjs");

function setStore(folder) {
  const refs = new Map();
  const locations = new Map();
  const register = source => {
    if (!source) return null;
    const key = source.filename || source.url;
    const existing = locations.get(key);
    const current = refs.get(existing);
    if (current && (current.filename || current.url)===key) return existing;
    const id = randomUUID();
    locations.set(key,id);
    refs.set(id, source);
    return id;
  };
  async function fingerprint(id) {
    const source = refs.get(id);
    if (source?.kind!=="file") return null;
    try {
      const stat = await fs.stat(source.filename);
      if (!stat.isFile() || stat.size>256*1024**2) return null;
      const hash = createHash("sha256");
      for await (const chunk of createReadStream(source.filename)) hash.update(chunk);
      return hash.digest("hex");
    } catch { return null; }
  }
  async function openQueue(slot) {
    const data = await open(slot,true);
    const issues = [];
    for (const ref of new Set(data.tracks.map(t=>t.ref))) {
      const expected = data.fingerprints?.[ref];
      const actual = await fingerprint(ref);
      if (!actual || (expected && expected!==actual))
        issues.push({ref, expected, changed:Boolean(actual)});
    }
    return {...data,issues};
  }
  function filename(slot, queue=false) {
    if (![1,2,3].includes(slot)) throw Error("Invalid slot");
    return path.join(folder, (queue ? "queue-" : "set-") + slot + ".json");
  }
  async function read(file,queue=false) {
    const data = JSON.parse(await fs.readFile(file, "utf8"));
    if (queue) {
      if (data.version!==1 || ![0,10,20,30,60].includes(data.limit) || ![4,8,16,32].includes(data.blend) ||
          !Array.isArray(data.tracks) || data.tracks.length<2 || !Array.isArray(data.sources)) throw Error("Invalid queue");
      const files = new Map(data.sources);
      if (data.fingerprints!==undefined && data.tracks.some(t=>!/^[a-f0-9]{64}$/.test(data.fingerprints?.[t.ref])))
        throw Error("Invalid file fingerprint");
      for (const t of data.tracks) {
        const source = files.get(t.ref);
        if (source?.kind!=="file" || !path.isAbsolute(source.filename) || typeof t.title!=="string" ||
            (t.queueCue!=null && (!Number.isFinite(t.queueCue) || t.queueCue<0)) ||
            (t.queueBlend!=null && ![0,4,8,16,32].includes(t.queueBlend)) ||
            (t.queueCurve!=null && !["power","smooth","linear"].includes(t.queueCurve)) ||
            (t.queueBass!=null && typeof t.queueBass!=="boolean") ||
            (t.queueEnd!=null && (!Number.isFinite(t.queueEnd) || !Number.isFinite(t.queueCue) ||
              t.queueEnd-t.queueCue<1 || t.queueLength!=null)) ||
            (t.queueLength!=null && (!Number.isFinite(t.queueLength) || (t.queueLength!==0 && t.queueLength<1))) ||
            !Number.isFinite(t.offset) || t.offset<0 || (t.bpm!=null && !(t.bpm>=40 && t.bpm<=300)))
          throw Error("Invalid queue track");
      }
      return data;
    }
    if (data.version !== 1 || data.decks?.length !== 3 || !Array.isArray(data.sources) ||
      !Array.isArray(data.favorites) || !Array.isArray(data.playlist)) throw Error("Invalid set");
    return data;
  }
  async function open(slot,queue=false) {
    const file = filename(slot,queue);
    let data, recovered = false;
    try { data = await read(file,queue); }
    catch { data = await read(file + ".bak",queue); recovered = true; }
    for (const [id, source] of data.sources) {
      refs.set(id, source);
      locations.set(source.filename || source.url, id);
    }
    delete data.sources;
    return { ...data, recovered };
  }
  async function save(slot, state, queue=false) {
    const file = filename(slot,queue);
    const ids = new Set((queue ? state.tracks : [...state.decks, ...state.playlist, ...state.favorites]).map(item => item?.ref).filter(Boolean));
    const sources = [...ids].filter(id => refs.has(id)).map(id => [id, refs.get(id)]);
    if (queue) {
      const fingerprints = {};
      for (const [id] of sources) {
        fingerprints[id] = await fingerprint(id);
        if (!fingerprints[id]) throw Error("Local audio required");
      }
      state = {fingerprints,limit:state.limit,blend:state.blend,tracks:state.tracks.map(
        ({ref,title,bpm,offset,cued,uncertain,genre,key,queueCue,queueEnd,queueLength,queueBlend,queueBass,queueCurve})=>({ref,title,bpm,offset,cued,uncertain,genre,key,queueCue,queueEnd,queueLength,queueBlend,queueBass,queueCurve}))};
    }
    const json = JSON.stringify({ ...state, version: 1, sources });
    await fs.mkdir(folder, {recursive:true});
    const temp = file + ".tmp";
    await fs.writeFile(temp, json, {flush:true});
    await read(temp,queue);
    // Never replace a good backup with a damaged primary.
    if (await read(file,queue).catch(() => null)) {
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
  return { register, save, open, available,
    saveQueue:(slot,state)=>save(slot,state,true), openQueue, fingerprint,
    hasQueue:async slot=>!!(await fs.stat(filename(slot,true)).catch(()=>null)), audio: id => readEntry({source:refs.get(id)}, new AbortController().signal) };
}

function connectSets(window, isMixer) {
  const { app, ipcMain } = require("electron");
  const store = setStore(path.join(app.getPath("userData"),"sets"));
  ipcMain.handle("sets:action", async (event, action, arg, state) => {
    if (!isMixer(event)) return null;
    try {
      switch (action) {
        case "local": return arg ? store.register({kind:"file", filename:arg}) : null;
        case "saveQueue": return await store.saveQueue(arg,state);
        case "fingerprint": return await store.fingerprint(arg);
        case "openQueue": return await store.openQueue(arg);
        case "hasQueue": return await store.hasQueue(arg);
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
