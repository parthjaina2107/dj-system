"use strict";

const path = require("node:path");
const { app, BrowserWindow, Menu, nativeTheme, screen } = require("electron");

app.setName("DJ System");
app.setAppUserModelId("studio.djsystem.desktop");

function openMixer() {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  const window = new BrowserWindow({
    width: Math.min(width, 1450),
    height: Math.min(height, 900),
    minWidth: Math.min(width, 820),
    minHeight: Math.min(height, 620),
    backgroundColor: "#0b0b13",
    titleBarStyle: "hidden",
    titleBarOverlay: { color: "#10101a", symbolColor: "#c6c4d3", height: 48 },
    icon: path.join(__dirname, "assets", "icon.ico"),
    show: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
  });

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
