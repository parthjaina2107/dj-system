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

- Under **Online**, choose **Openverse** for CC0 and CC BY music or **Jamendo** to limit that search to Jamendo recordings. Search by title, artist or genre. Use **A**, **B** or **C** beside a result to load the full recording onto that deck, paused. The results stay open so you can fill the other decks. **Load into** shows what's on each deck and sets the destination for the **Play on A/B/C** shortcut, direct links and file imports. Loading a song replaces the current track on that deck after the new audio is ready.
- **Credits** shows the artist, source and license. You can also paste a direct HTTPS audio link. Online files load into memory and have a 128 MB limit. The **TIDAL DJ** catalog is disabled while the project awaits partner access.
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
2. Choose **Mashup · layers** (the default) to loop sections of the loaded songs together for 24 bars. Each deck enters one bar after the previous deck. The lead and bass shift every eight bars. Set a cue on a drum break, instrumental or vocal hook to choose the section for each deck. Mashup uses the first available BPM as the tempo reference, or a 120 BPM timing grid if none is available. Tempo changes also change pitch.
   For sequential transitions, choose **Quick set · 30s**, **1 min per deck**, or **Full tracks**. The duration includes the transition.
3. Click **Auto DJ** to start and watch the countdown to the next deck. Auto DJ estimates the pulse of tracks with a steady beat and uses a timed fade when the estimate is uncertain. You can enter a BPM under **EQ & tempo** and use **Set beat** to refine the timing. Auto DJ adjusts tempo by up to 8% for compatible tracks.

Click **Stop Auto DJ** to stop playback and return to manual mixing. You can adjust master volume during the set.

Visual references and component licenses are listed in the [third-party notices](THIRD-PARTY-NOTICES.md).
