"use strict";

const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { app, BrowserWindow, ipcMain, Menu, nativeTheme, screen } = require("electron");
const { ImportError, searchMusic, downloadAudio } = require("./music-sources.cjs");
const { readPlaylist, readEntry } = require("./playlists.cjs");

app.setName("DJ System");
app.setAppUserModelId("studio.djsystem.desktop");

function connectMusicSources(window) {
  let pending;
  let playlist = new Map();
  const isMixer = event => event.sender === window.webContents && event.senderFrame === window.webContents.mainFrame;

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
