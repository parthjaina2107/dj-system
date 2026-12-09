"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const { fileURLToPath } = require("node:url");
const { SaxesParser } = require("saxes");
const { ImportError, downloadAudio } = require("./music-sources.cjs");

const audioExtensions = new Set([".mp3", ".wav", ".m4a", ".aac", ".flac", ".ogg", ".opus", ".oga", ".webm"]);

function spotifyEntries(text) {
  const data = JSON.parse(text);
  const playlists = Array.isArray(data.playlists) ? data.playlists : [data];
  const entries = [];
  for (const playlist of playlists) {
    const items = playlist.items || playlist.tracks;
    if (!Array.isArray(items)) continue;
    for (const item of items) {
      const track = item?.localTrack || (typeof item?.track === "object" ? item.track : item);
      const title = track?.trackName || track?.track || track?.name;
      if (typeof title !== "string" || !title.trim()) continue;
      entries.push({
        title: title.trim(),
        artist: String(track.artistName || track.artist || ""),
        collection: String(playlist.name || "Spotify library")
      });
    }
  }
  return entries;
}

function m3uEntries(text) {
  const entries = [];
  let title = "";
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (/^#EXTINF:/i.test(line)) title = line.slice(line.indexOf(",") + 1).trim();
    if (!line || line.startsWith("#")) continue;
    entries.push({ location: line, title });
    title = "";
  }
  return entries;
}

function plsEntries(text) {
  const entries = new Map();
  for (const line of text.split(/\r?\n/)) {
    const match = /^(File|Title)(\d+)\s*=(.*)$/i.exec(line.trim());
    if (!match) continue;
    const index = Number(match[2]);
    if (!entries.has(index)) entries.set(index, {});
    const field = match[1].toLowerCase() === "file" ? "location" : "title";
    entries.get(index)[field] = match[3].trim();
  }
  return [...entries.keys()].sort((a, b) => a - b).map(index => entries.get(index)).filter(entry => entry.location);
}

function xmlEntries(text) {
  const entries = [];
  const parser = new SaxesParser({ xmlns: true });
  let current;
  let content = "";
  parser.on("doctype", () => { throw new ImportError("This playlist contains an unsupported document declaration."); });
  parser.on("opentag", tag => {
    content = "";
    const name = tag.local.toLowerCase();
    if (name === "track") current = {};
    if (name === "media" && tag.attributes.src) entries.push({ location: tag.attributes.src.value });
  });
  parser.on("text", value => { content += value; });
  parser.on("cdata", value => { content += value; });
  parser.on("closetag", tag => {
    if (!current) return;
    const name = tag.local.toLowerCase();
    if (name === "location" || name === "title") current[name] = content.trim();
    if (name === "creator") current.artist = content.trim();
    if (name === "track") {
      if (current.location || current.title) entries.push(current);
      current = null;
    }
  });
  parser.write(text).close();
  return entries;
}

function resolveLocation(value, folder) {
  if (!value) return null;
  const location = value.trim().replace(/^"(.*)"$/, "$1");
  if (/^https:\/\//i.test(location)) return { kind: "online", url: location };
  let filename;
  try {
    filename = /^file:/i.test(location) ? fileURLToPath(location) : location;
  } catch {
    return null;
  }
  if (/^[\\/]{2}/.test(filename)) return null;
  const absolute = path.resolve(folder, filename);
  if (absolute.startsWith("\\\\") || absolute.slice(path.parse(absolute).root.length).includes(":")) return null;
  if (!audioExtensions.has(path.extname(absolute).toLowerCase())) return null;
  return { kind: "file", filename: absolute };
}

function decodePlaylist(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

async function readPlaylist(filename, signal) {
  const extension = path.extname(filename).toLowerCase();
  const parsers = new Map([
    [".json", spotifyEntries], [".m3u", m3uEntries], [".m3u8", m3uEntries],
    [".pls", plsEntries], [".wpl", xmlEntries], [".xspf", xmlEntries]
  ]);
  const parse = parsers.get(extension);
  if (!parse) throw new ImportError("Choose an M3U, M3U8, PLS, WPL, XSPF or Spotify JSON playlist.");
  const stat = await fs.stat(filename);
  if (!stat.isFile() || stat.size > 16 * 1024 * 1024) throw new ImportError("Choose a playlist file under 16 MB.");
  const text = decodePlaylist(await fs.readFile(filename, { signal }));
  const folder = path.dirname(filename);
  const entries = parse(text).map(entry => {
    const source = resolveLocation(entry.location, folder);
    const name = source?.filename || entry.location || "";
    const fallback = path.basename(name.split("?")[0]).replace(/\.[^.]+$/, "");
    return {
      title: entry.title || fallback || "Untitled",
      artist: entry.artist || "",
      collection: entry.collection || path.basename(filename),
      source
    };
  });
  if (!entries.length) throw new ImportError("No songs were found. Choose a music playlist or a Spotify playlist or library JSON export.");
  return entries;
}

async function readEntry(entry, signal) {
  if (!entry?.source) throw new ImportError("Choose a matching audio file for this song.");
  if (entry.source.kind === "online") return downloadAudio(entry.source.url, signal);
  try {
    const stat = await fs.stat(entry.source.filename);
    if (!stat.isFile()) throw new Error("Missing audio file");
    const bytes = await fs.readFile(entry.source.filename, { signal });
    return { bytes, title: entry.title, subtitle: entry.artist || "Playlist track" };
  } catch {
    throw new ImportError("Couldn’t open this playlist file. Use Match file to locate the song on your computer.");
  }
}

module.exports = { readPlaylist, readEntry };
