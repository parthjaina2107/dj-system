"use strict";

const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("musicSources", {
  localRef: file => ipcRenderer.invoke("sets:action", "local", webUtils.getPathForFile(file)),
  sets: (action, arg, state) => action === "local" ? null : ipcRenderer.invoke("sets:action", action, arg, state),
  takes: (action, data) => ipcRenderer.invoke("mix:takes", action, data),
  renderQueue: (action, data) => ipcRenderer.invoke("mix:render", action, data),
  record: (action, data) => ipcRenderer.invoke("mix:record", action, data),
  backing: (channels, sampleRate) => ipcRenderer.invoke("stems:backing", channels, sampleRate),
  separate: (channels, sampleRate, quality) => ipcRenderer.invoke("stems:backing", channels, sampleRate, true, quality),
  onStemPhase: callback => { ipcRenderer.on("stems:phase", (_event, phase) => callback(phase)); },
  cancelStems: () => ipcRenderer.send("stems:cancel"),
  search: (query, page, catalog) => ipcRenderer.invoke("music:search", query, page, catalog),
  download: url => ipcRenderer.invoke("music:download", url),
  playlist: file => ipcRenderer.invoke("music:playlist", webUtils.getPathForFile(file)),
  entry: id => ipcRenderer.invoke("music:entry", id),
  cancel: () => ipcRenderer.send("music:cancel")
});
