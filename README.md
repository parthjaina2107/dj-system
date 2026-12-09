# DJ System

DJ System is a Windows desktop mixer for playing and blending three local tracks. Aurora and Orbit animate to the mix, with ripples on bass hits.

## Run locally

With Node.js 24 and npm installed, run these commands from the repository in PowerShell.

```powershell
npm ci
npm start
```

Run `npm run build` to produce the unsigned, portable Windows x64 executable at `dist/DJ System.exe`.

## Mix tracks

- Press **Play mix** to hear the three demo loops, or use **Load track** on any deck to open a local MP3 or WAV file.
- Use each deck's waveform to seek. Use **Cue** to return to the cue point and **Loop** to repeat the track.
- The crossfader blends Decks A and B. Use Deck C's channel level to layer a third track.
- For your own tracks, enter the BPM and use **Set beat** at the first beat. **Sync** on Deck B or C matches Deck A's tempo and aligns their beats during playback. Tempo adjustments also change pitch.

Visual references and component licenses are listed in the [third-party notices](THIRD-PARTY-NOTICES.md).
