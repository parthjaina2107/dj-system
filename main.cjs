"use strict";

const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { app, BrowserWindow, ipcMain, Menu, nativeTheme, screen, utilityProcess } = require("electron");
const { ImportError, searchMusic, downloadAudio } = require("./music-sources.cjs");
const { readPlaylist, readEntry } = require("./playlists.cjs");

app.setName("DJ System");
const rehearsal = process.argv.includes("--dj-rehearsal") ? 3600 : process.argv.includes("--dj-smoke") ? 8 :
  process.argv.includes("--dj-studio-check") ? -1 : 0;
if (rehearsal) {
  const folder = require("node:fs").mkdtempSync(path.join(app.getPath("temp"),"dj-rehearsal-"));
  app.setPath("userData", folder);
  app.setPath("music", folder);
}
app.setAppUserModelId("studio.djsystem.desktop");

function connectMusicSources(window) {
  let pending;
  let playlist = new Map();
  const isMixer = event => event.sender === window.webContents && event.senderFrame === window.webContents.mainFrame;

  const sets = require("./sets.cjs").connectSets(window, isMixer);
  require("./recording.cjs").connectRecorder(window, isMixer, sets);
  let processor, requestStems, stemTimer;
  function stopProcessor() {
    const child = processor;
    processor = null;
    clearTimeout(stemTimer);
    requestStems?.(null);
    requestStems = null;
    child?.kill();
  }
  ipcMain.handle("stems:backing", (event, channels, sampleRate, full = false, quality = false) => {
    if (![true, false, "studio"].includes(quality) || (quality && !full)) return null;
    if (!isMixer(event) || requestStems || typeof full !== "boolean" || !Number.isInteger(sampleRate) ||
        sampleRate < 8000 || sampleRate > 192000 || !Array.isArray(channels) ||
        channels.length < 1 || channels.length > 2 ||
        !channels.every(c => c instanceof Float32Array && c.length === channels[0].length &&
          c.length > 0 && c.length <= sampleRate * (full ? 11 : 40))) return null;
    return new Promise(resolve => {
      if (!processor) {
        const child = utilityProcess.fork(path.join(__dirname, "stem-process.cjs"));
        processor = child;
        const failed = () => { if (processor === child) stopProcessor(); };
        child.once("exit", failed);
        child.once("error", failed);
        child.on("message", result => {
          if (processor !== child) return;
          if (result?.phase) {
            if (!window.isDestroyed()) window.webContents.send("stems:phase",result.phase);
            return;
          }
          if (!result) return stopProcessor();
          clearTimeout(stemTimer);
          requestStems?.(result);
          requestStems = null;
          // Keep the model warm between chunks, release it after idle time.
          stemTimer = setTimeout(stopProcessor, 15000);
        });
      }
      clearTimeout(stemTimer);
      requestStems = resolve;
      stemTimer = setTimeout(stopProcessor, quality === "studio" ? 420000 : 180000);
      const weights = path.join(app.isPackaged ? process.resourcesPath : __dirname, "models");
      processor.postMessage({ channels, sampleRate, weights, full, quality });
    });
  });
  ipcMain.on("stems:cancel", event => { if (isMixer(event)) stopProcessor(); });
  window.once("closed", stopProcessor);

  function handle(channel, fallback, action) {
    ipcMain.handle(channel, async (event, ...args) => {
      if (!isMixer(event)) return { error: "Open DJ System to import music." };
      pending?.abort();
      const request = new AbortController();
      pending = request;
      try {
        return { value: await action(request.signal, ...args) };
      } catch (error) {
        return { error: error instanceof ImportError ? error.message : fallback };
      } finally {
        if (pending === request) pending = null;
      }
    });
  }

  handle("music:search", "Couldn’t read the search results. Try again.", (signal, query, page, catalog) => searchMusic(query, page, signal, catalog));
  handle("music:download", "Couldn’t download this track.", (signal, url) => downloadAudio(url, signal));
  handle("music:playlist", "Couldn’t read this playlist. Check the file format.", async (signal, filename) => {
    const entries = await readPlaylist(filename, signal);
    signal.throwIfAborted();
    playlist = new Map();
    return entries.map(entry => {
      const id = randomUUID();
      playlist.set(id, entry);
      return { id, ref: sets.register(entry.source), title: entry.title, artist: entry.artist, collection: entry.collection, kind: entry.source?.kind || "match" };
    });
  });
  handle("music:entry", "Reopen the playlist and try this track again.", (signal, id) => readEntry(playlist.get(id), signal));
  ipcMain.on("music:cancel", event => {
    if (isMixer(event)) pending?.abort();
  });
  window.once("closed", () => pending?.abort());
}

function openMixer() {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  const window = new BrowserWindow({
    width: Math.min(width, 1450),
    height: Math.min(height, 900),
    minWidth: Math.min(width, 820),
    minHeight: Math.min(height, 620),
    backgroundColor: "#494884",
    titleBarStyle: "hidden",
    titleBarOverlay: { color: "#54528c", symbolColor: "#ffffff", height: 48 },
    icon: path.join(__dirname, "assets", "icon.ico"),
    show: false,
    webPreferences: {
      ...(rehearsal ? { backgroundThrottling:false, offscreen:true, autoplayPolicy:"no-user-gesture-required" } : {}),
      preload: path.join(__dirname, "preload.cjs"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  connectMusicSources(window);
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", event => event.preventDefault());
  if (rehearsal) {
    require("./rehearsal.cjs").run(window,rehearsal,app.getPath("userData")).then(code => app.exit(code));
    return;
  }
  window.once("ready-to-show", () => window.show());
  window.loadFile(path.join(__dirname, "index.html"));
}

app.whenReady().then(() => {
  nativeTheme.themeSource = "dark";
  Menu.setApplicationMenu(null);
  openMixer();
});

app.on("window-all-closed", () => app.quit());
