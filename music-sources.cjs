"use strict";

const dns = require("node:dns");
const https = require("node:https");
const net = require("node:net");
const path = require("node:path");
const ipaddr = require("ipaddr.js");

class ImportError extends Error {}

const maxAudioBytes = 128 * 1024 * 1024;

function isPublicAddress(address) {
  return ipaddr.process(address).range() === "unicast";
}

function audioUrl(input) {
  let url;
  try {
    url = new URL(input);
  } catch {
    throw new ImportError("Paste a full HTTPS link to an audio file.");
  }
  if (url.protocol === "spotify:" || /(^|\.)(spotify\.com|spotify\.link|spotify\.app\.link)$/.test(url.hostname)) {
    throw new ImportError("Spotify playback requires a supported DJ app. In Files & playlists, import your Spotify JSON and match each song to an audio file.");
  }
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new ImportError("Use a direct HTTPS audio link without a username or password.");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host) && !isPublicAddress(host)) {
    throw new ImportError("Use a public audio link or choose a file from your computer.");
  }
  return url;
}

// Check the addresses used by the actual connection, including each redirect.
function lookupPublic(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error);
    const available = addresses.filter(entry => isPublicAddress(entry.address));
    if (!available.length) return callback(new ImportError("This host has no public address."));
    if (options.all) return callback(null, available);
    callback(null, available[0].address, available[0].family);
  });
}

async function download(input, { signal, maxBytes, json = false }) {
  const timeout = AbortSignal.timeout(json ? 20000 : 90000);
  const abort = AbortSignal.any([signal, timeout]);
  let url = audioUrl(input);
  try {
    for (let redirects = 0; redirects <= 5; redirects++) {
      const response = await new Promise((resolve, reject) => {
        const request = https.get(url, {
          signal: abort,
          lookup: lookupPublic,
          headers: {
            "User-Agent": "DJ-System/0.3 (Windows desktop music mixer)",
            Accept: json ? "application/json" : "audio/*, application/octet-stream;q=0.9, */*;q=0.5"
          }
        }, resolve);
        request.on("error", reject);
      });
      try {
        const status = response.statusCode;
        if ([301, 302, 303, 307, 308].includes(status) && response.headers.location) {
          url = audioUrl(new URL(response.headers.location, url));
          continue;
        }
        if (status === 429) throw new ImportError("The music service is busy. Try again in a few minutes.");
        if (status < 200 || status >= 300) {
          throw new ImportError(json
            ? `Openverse returned ${status}. Try another search or use a direct link.`
            : `The audio host returned ${status}. Try another track or choose a local file.`);
        }
        if (!json && /text\/html|application\/xhtml|mpegurl/i.test(response.headers["content-type"] || "")) {
          throw new ImportError("This link opens a page or streaming playlist. Paste a direct link to an audio file.");
        }
        const sizeError = json ? "The search response is too large." : "Choose an online audio file under 128 MB.";
        if (Number(response.headers["content-length"]) > maxBytes) throw new ImportError(sizeError);
        const chunks = [];
        let size = 0;
        for await (const chunk of response) {
          size += chunk.length;
          if (size > maxBytes) throw new ImportError(sizeError);
          chunks.push(chunk);
        }
        if (!size) throw new ImportError("The music service returned an empty file.");
        return Buffer.concat(chunks, size);
      } finally {
        response.destroy();
      }
    }
    throw new ImportError("The link redirected too many times. Try another track.");
  } catch (error) {
    if (error instanceof ImportError) throw error;
    if (timeout.aborted) throw new ImportError("The connection timed out. Try again or choose a local file.");
    if (signal.aborted) throw new ImportError("Import cancelled.");
    throw new ImportError(json
      ? `Couldn’t reach Openverse. Check your connection or use a local file.`
      : "Couldn’t reach this audio file. Check the link or choose a different track.");
  }
}

async function searchMusic(query, page, signal, catalog = "openverse") {
  if (typeof query !== "string" || !query.trim() || query.length > 200 || !Number.isInteger(page) || page < 1) {
    throw new ImportError("Enter a title, artist or genre of up to 200 characters.");
  }

  if (catalog !== "openverse" && catalog !== "jamendo") throw new ImportError("Select an available music catalog.");
  const url = new URL("https://api.openverse.org/v1/audio/");
  url.search = new URLSearchParams({
    q: query.trim(), category: "music", license: "cc0,by", page_size: "12", page: String(page)
  });
  if (catalog === "jamendo") url.searchParams.set("source", "jamendo");
  const bytes = await download(url, { signal, maxBytes: 2 * 1024 * 1024, json: true });
  const result = JSON.parse(bytes.toString("utf8"));
  if (!Array.isArray(result.results)) throw new ImportError("Openverse returned an unexpected response. Try again.");
  const tracks = result.results
    .filter(track => /^https:\/\//i.test(track.url) && ["cc0", "by"].includes(track.license))
    .map(track => {
      const title = track.title || "Untitled";
      const artist = track.creator || "Unknown artist";
      const license = track.license === "cc0" ? "CC0" : `CC BY ${track.license_version || ""}`.trim();
      const source = track.foreign_landing_url || `https://openverse.org/audio/${track.id}/`;
      const credits = [`“${title}” by ${artist}`, track.creator_url, source, license, track.license_url].filter(Boolean).join("\n");
      return { title, artist, license, duration: Number(track.duration) || 0, url: track.url, credits };
    });
  return { tracks, more: page < result.page_count };
}

async function downloadAudio(input, signal) {
  const url = audioUrl(input);
  const bytes = await download(url, { signal, maxBytes: maxAudioBytes });
  let name = path.posix.basename(url.pathname);
  try { name = decodeURIComponent(name); } catch { name = ""; }
  return { bytes, title: name.replace(/\.[^.]+$/, "") || url.hostname, subtitle: url.hostname };
}

module.exports = { ImportError, searchMusic, downloadAudio };
