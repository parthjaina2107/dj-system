"use strict";

const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("musicSources", {
  search: (query, page, catalog) => ipcRenderer.invoke("music:search", query, page, catalog),
  download: url => ipcRenderer.invoke("music:download", url),
  playlist: file => ipcRenderer.invoke("music:playlist", webUtils.getPathForFile(file)),
  entry: id => ipcRenderer.invoke("music:entry", id),
  cancel: () => ipcRenderer.send("music:cancel")
});
