# DJ System

DJ System is a Windows desktop mixer with three decks. Aurora and Orbit animate to the mix, with ripples on bass hits.

The library sidebar searches online music and lists the tracks currently on the decks. Select a track under **In this mix** to play or pause it. The illustrations identify the decks and genres and are independent of the recordings.

## Run locally

With Node.js 24 and npm installed, run these commands from the repository in PowerShell.

```powershell
npm ci
npm start
```

Run `npm test` for the offline import tests. Run `npm run build` to produce the unsigned, portable Windows x64 executable at `dist/DJ System.exe`.

## Add music

The decks start empty. Select **Add music** and choose a destination deck, or drag an audio file onto a deck.

- **Online** searches Openverse for CC0 and CC BY tracks. Choose **Load** to fetch a track, or **Credits** to view and copy its attribution. You can also paste a direct HTTPS audio link. Online files load into memory and have a 128 MB limit.
- **Files & playlists** opens local audio such as MP3 and WAV. **Import playlist** reads Windows Media Player WPL files, M3U, M3U8, PLS and XSPF. Use **Match file** if a song has moved.
- **Spotify playlists** can be imported from your account data export. Unzip the export, select **Import playlist**, and open a playlist or library JSON file. This brings in song names and artists. Choose **Match file** to supply each recording for the session. Spotify reserves direct DJ playback for supported integrations. [Spotify account data](https://support.spotify.com/article/understanding-your-data/) · [Spotify DJ integrations](https://support.spotify.com/mt/article/dj-integration/)

For a club set, check the rights for each recording and keep any required credits. Spotify limits its own playback to personal, non-commercial use.

## Mix tracks

- Press **Play mix** to start the loaded decks together. The × button unloads a deck.
- Use each deck's waveform to seek. Use **Cue** to return to the cue point and **Loop** to repeat the track.
- Turn a record and release it to seek. One revolution moves 1.8 seconds. With the record focused, the arrow keys move 0.1 seconds and Shift plus an arrow moves 5 seconds. Rotation follows playback speed and respects reduced motion.
- Expand **EQ & tempo** for the three EQ bands, BPM, tempo and beat controls.
- The crossfader blends Decks A and B. Use Deck C's channel level to layer a third track.
- For your own tracks, enter the BPM and use **Set beat** at the first beat. **Sync** on Deck B or C matches Deck A's tempo and aligns their beats during playback. Tempo adjustments also change pitch.

## Play an automatic set

1. Load songs onto at least two decks. Auto DJ plays them once in deck order and skips empty decks. For example, load the opener on A and the closer on C for a two-song set.
2. To line up the beats, enter each song’s BPM under **EQ & tempo** and use **Set beat** where you want it to start. Auto DJ can adjust the incoming song’s speed by up to 8% to match the outgoing tempo. You can also leave BPM blank for a timed crossfade.
3. Click **Auto DJ** in the Mix room to start. Loading songs alone leaves playback idle. Each transition overlaps the songs for up to eight seconds, with shorter fades for short tracks.

Click **Stop Auto DJ** to stop playback and return to manual mixing. You can adjust master volume during the set.

Visual references and component licenses are listed in the [third-party notices](THIRD-PARTY-NOTICES.md).
