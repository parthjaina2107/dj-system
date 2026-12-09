"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { readPlaylist, readEntry } = require("../playlists.cjs");
const { downloadAudio } = require("../music-sources.cjs");

async function fixtures(t) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "dj-import-"));
  const files = [];
  t.after(async () => {
    for (const file of files) await fs.unlink(file);
    await fs.rmdir(folder);
  });
  async function write(name, data) {
    const file = path.join(folder, name);
    await fs.writeFile(file, data);
    files.push(file);
    return file;
  }
  return {
    write,
    async parse(name, data) {
      return readPlaylist(await write(name, data), t.signal);
    }
  };
}

test("Spotify playlists and saved tracks import as metadata requiring a recording", async t => {
  const { parse } = await fixtures(t);
  const items = [{ track: { trackName: "One", artistName: "Artist" } }, { track: null }];
  const songs = await parse("Playlist1.json", JSON.stringify({ playlists: [{ name: "Set", items }] }));
  assert.deepEqual(songs, [{ title: "One", artist: "Artist", collection: "Set", source: null }]);
  await assert.rejects(readEntry(songs[0], t.signal), /matching audio file/);
  const library = await parse("YourLibrary.json", JSON.stringify({ tracks: [{ track: "Two", artist: "Band" }] }));
  assert.deepEqual(library, [{ title: "Two", artist: "Band", collection: "Spotify library", source: null }]);
});

test("WPL resolves relative files and XSPF reads encoded file URLs and artist names", async t => {
  const { write, parse } = await fixtures(t);
  const bytes = Buffer.from([1, 2, 3]);
  const filename = await write("One & Two.mp3", bytes);
  const wpl = '<smil><body><seq><media src="One &amp; Two.mp3"/></seq></body></smil>';
  const [song] = await parse("set.wpl", Buffer.from("\ufeff" + wpl, "utf16le"));
  assert.deepEqual(song.source, { kind: "file", filename });
  assert.deepEqual((await readEntry(song, t.signal)).bytes, bytes);
  const url = pathToFileURL(filename).href.replaceAll("&", "&amp;");
  const [track] = await parse("set.xspf", `<playlist xmlns="http://xspf.org/ns/0/"><trackList>
    <track><location>${url}</location><creator>Band</creator><title>Live</title></track>
  </trackList></playlist>`);
  assert.deepEqual(track, { title: "Live", artist: "Band", collection: "set.xspf", source: song.source });
});

test("M3U8 preserves titles and HTTPS links, and PLS follows numeric order", async t => {
  const { parse } = await fixtures(t);
  const url = "https://example.org/song.mp3";
  const [local, online] = await parse("set.m3u8", `#EXTM3U\n#EXTINF:30,Café\nmissing.mp3\n${url}`);
  assert.equal(local.title, "Café");
  await assert.rejects(readEntry(local, t.signal), /Match file/);
  assert.deepEqual(online.source, { kind: "online", url });
  const tracks = await parse("set.pls", "[playlist]\nFile10=b.wav\nTitle10=Last\nFile2=a.mp3");
  assert.deepEqual(tracks.map(track => track.title), ["a", "Last"]);
});

test("unsupported playlist references stay unavailable and XML declarations with DTDs fail", async t => {
  const { parse } = await fixtures(t);
  const tracks = await parse("set.m3u", "//host/share/a.mp3\nfile.txt\nhttp://example.org/b.mp3\na.txt:stream.mp3");
  assert.deepEqual(tracks.map(track => track.source), [null, null, null, null]);
  await assert.rejects(parse("set.wpl", "<!DOCTYPE smil><smil/>"), /document declaration/);
  await assert.rejects(parse("empty.json", "{}"), /No songs/);
});

test("direct imports reject Spotify links, local addresses and insecure URLs before connecting", async t => {
  await assert.rejects(downloadAudio("https://open.spotify.com/track/example", t.signal), /Spotify playback/);
  for (const host of ["127.0.0.1", "192.168.1.2", "[::1]", "[::ffff:127.0.0.1]"]) {
    await assert.rejects(downloadAudio(`https://${host}/song.mp3`, t.signal), /public audio link/);
  }
  await assert.rejects(downloadAudio("http://example.org/song.mp3", t.signal), /HTTPS/);
});
