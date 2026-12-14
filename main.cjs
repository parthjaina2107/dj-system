"use strict";

const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { app, BrowserWindow, ipcMain, Menu, nativeTheme, screen, utilityProcess } = require("electron");
const { ImportError, searchMusic, downloadAudio } = require("./music-sources.cjs");
const { readPlaylist, readEntry } = require("./playlists.cjs");

app.setName("DJ System");
app.setAppUserModelId("studio.djsystem.desktop");

function connectMusicSources(window) {
  let pending;
  let playlist = new Map();
  const isMixer = event => event.sender === window.webContents && event.senderFrame === window.webContents.mainFrame;

  let cancelStems;
  ipcMain.handle("stems:backing", (event, channels, sampleRate) => {
    if (!isMixer(event) || cancelStems || !Number.isInteger(sampleRate) ||
        sampleRate < 8000 || sampleRate > 192000 || !Array.isArray(channels) ||
        channels.length < 1 || channels.length > 2 ||
        !channels.every(c => c instanceof Float32Array && c.length === channels[0].length &&
          c.length > 0 && c.length <= sampleRate * 40)) return null;
    return new Promise(resolve => {
      const child = utilityProcess.fork(path.join(__dirname, "stem-process.cjs"));
      const finish = (result = null) => {
        if (cancelStems !== finish) return;
        cancelStems = null;
        clearTimeout(timer);
        child.kill();
        resolve(result);
      };
      const timer = setTimeout(finish, 180000);
      cancelStems = finish;
      child.once("message", finish);
      child.once("exit", () => finish());
      child.once("error", () => finish());
      const weights = path.join(app.isPackaged ? process.resourcesPath : __dirname, "models");
      child.postMessage({ channels, sampleRate, weights });
    });
  });
  ipcMain.on("stems:cancel", event => { if (isMixer(event)) cancelStems?.(); });
  window.once("closed", () => cancelStems?.());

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
      return { id, title: entry.title, artist: entry.artist, collection: entry.collection, kind: entry.source?.kind || "match" };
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
      preload: path.join(__dirname, "preload.cjs"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  connectMusicSources(window);
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", event => event.preventDefault());
  window.once("ready-to-show", () => window.show());
  window.loadFile(path.join(__dirname, "index.html"));
}

app.whenReady().then(() => {
  nativeTheme.themeSource = "dark";
  Menu.setApplicationMenu(null);
  openMixer();
});

app.on("window-all-closed", () => app.quit());
