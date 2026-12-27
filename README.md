# DJ System 3.9.0

DJ System is a Windows desktop mixer with three decks. Waves and Orbit follow the mix clock, with ripples and particle bursts on bass hits.

The library sidebar searches online music and lists the tracks currently on the decks. Select a track under **In this mix** to play or pause it. MP3 tracks with supported embedded JPEG or PNG covers (ID3v2.3 or v2.4) show them on the vinyl, library rows, master and fullscreen stage. Deck illustrations serve as fallbacks.

## Play an Auto DJ queue

1. Open **Assistant**. Loaded decks come first. Use **Queue audio** to add local files until you have at least two tracks. Extra files stay in memory for this session, up to 512 MiB of decoded audio.
2. In **Auto DJ**, choose full tracks or excerpts of 10, 20, 30 or 60 seconds. Pick a target blend of 4, 8, 16 or 32 beats. Full tracks start at the beginning unless you set a cue.
3. Click **Preview queue**. Use the arrows to reorder and × to exclude a track from this preview. Changing length or blend keeps that order. Building a fresh preview resets it.
4. Optionally click **Smart order**. It keeps the opener and tries a new sequence based on tempo and key. It compares the two plans by number of short fades, then key clashes, then total playback speed adjustment. It keeps the current order on a tie. **Undo** reverses up to 30 suggestions, moves or exclusions in the current preview.
5. Pause your decks and click **Listen** on any incoming song to hear its blend with up to three seconds on each side. **Listen uses the master output**, so your audience and any active recording will hear it. Press Escape or **Stop listening** to return early. Your queue stays ready to edit.
6. Choose **Live plays** from 1 to 8. Auto DJ plans the passes together, blending the final song into the opener at each return. The preview shows total time and track count. **Listen to return** auditions the first return on the master output. Fresh previews and reopened queues default to one play. Reordering tracks or changing the blend keeps the selected count.
7. Click **Start queue**. Auto DJ rotates through A, B and C, reusing each deck after its track ends. It uses shorter fades when tempos or beat grids do not match reliably. The mix clock shows the current pass when repeating, the overall track number and the next song. Stopping early or reaching the end restores the original decks paused.

The text request still builds repeating performances. Scheduled drops are available there because those sets use one tempo.

Run `npm run test:queue` for the six-track playback check. Set `DJ_QUEUE=1` with `DJ_ALBUM` (three absolute audio paths separated by semicolons) for `npm run test:album` to exercise deck reuse with the first track added again.

### Set timing and transitions for individual songs

In **Preview queue**, click **Timing** beside a song. Enter a start point in source seconds and a play length in mix seconds. For example, a start of 15.5 and length of 12 plays up to 12 seconds from that point, including the transitions. Leave at least one second of source audio after the cue.

- Leave either field blank to use the deck cue or automatic start and the queue length, respectively.
- Start at 0 to use the beginning. A length of 0 plays through the end. Other lengths must be at least one second. The preview shows the actual length after tempo adjustment and the available audio limit.
- **Apply** recalculates transitions. **Reset all** clears the overrides for this song. **Undo** reverses edits in this preview.
- Timing follows the song when reordered and applies to live plays, return previews and WAV exports. **Save preview** keeps your edits in a queue slot. Building a fresh preview discards unsaved edits. Original deck cues stay unchanged.

### Find a cue on the waveform

In **Assistant → Preview queue → Timing**, click or drag on the waveform to choose a start. Pink marks the cue and mint highlights the section that will play at the planned speed. The numeric start field lets you enter a precise position.

- With a known BPM, **Snap** aligns the cue to the nearest available beat on the track grid. Use **−1 beat** or **+1 beat** to step through the song. Check the BPM first if the grid sounds off.
- Pause all decks, then select **Hear cue** to audition up to six seconds of the edited song by itself. This uses the master output and is audible in recordings. **Stop cue** or Escape ends the audition early.
- Choose **Apply** to keep the draft in the preview or **Cancel** to discard it. Use **Save preview** to keep the cue in a saved queue.

### Zoom and select beats

In **Timing**, choose **4×**, **16×** or **64×** to inspect the waveform around the selected start or end. The view shows at least one second. Switch between **Edit start** and **Edit end** to recenter on each point, or choose **Full song** to navigate anywhere. The time range above the waveform shows which part of the source is visible.

When BPM is known, grid lines mark beats. Brighter lines mark every fourth beat from the grid origin. Wider views show fewer grid lines to keep the waveform legible. A white playhead follows **Hear cue** and **Hear end** while playback is within the visible range.

Click **4**, **8**, **16** or **32** under **Beats** to set the end that many beats after the current start. Use **Snap** first to align the start to the grid. Presets are disabled if the BPM is unknown, the section would be shorter than one second, or the remaining audio is too short. **Apply** keeps the resulting source positions, so Auto DJ speed adjustments preserve the selected audio.

### Mark the end of a section

In **Timing**, choose **Edit end**, then click or drag the waveform. You can also type the **End in song** value in seconds. The pink line marks the start and the mint line marks the end. **Snap** and the beat buttons move the selected point. **Hear end** plays the last six seconds or the whole selection if shorter, through the master output.

A fixed end keeps the same section of the original song even when Auto DJ changes its speed. For example, setting start to 15.5 and end to 27.5 selects 12 seconds of source audio. At a faster tempo, that section takes less than 12 seconds to play. Leave at least one second between the points. Setting **Play for** replaces the fixed end, and setting **End in song** replaces the play length. **Apply** updates the preview and **Save preview** stores both points.

### Check both transitions before applying

In **Timing**, edit the cue, end, length or blend, then use **Hear entry** to preview the previous song mixing into your draft. **Hear exit** previews your draft mixing into the next song. The exit uses the next song's blend settings. The opener and final song offer **Hear return in** and **Hear return out** so you can check the repeat transition even when live playback is set to one pass.

Pause the decks before previewing. Playback uses the master output, including recordings. The preview shows both song titles, the overlap and the transition type. The white playhead follows the edited song when it is audible and within the waveform view. **Stop blend** or Escape returns to the draft. **Apply** keeps changes and **Cancel** discards them.

### Choose how a song enters

Open **Timing** on the incoming song. **Blend into song** follows the queue default unless you choose 4, 8, 16 or 32 beats, or **Short fade**. Short fade keeps the song at its original speed and overlaps for up to 1.5 seconds. Beat targets can shorten for limited audio, clashing keys or an unreliable beat grid.

**Bass swap** defaults to **Auto**, which checks the bass in both tracks. **On when synced** requests the swap regardless of bass levels. Both modes require at least two aligned beats. **Off** leaves bass unchanged.

The editor reports the planned overlap. For the opener, this describes the first return when the queue repeats. Choose **Apply**, then **Listen** or **Listen to return** to hear the transition on the master output. These choices follow the incoming song through reordering, saved queues, live playback and WAV exports.

### Shape each crossfade

Open **Assistant → Preview queue → Timing** on the incoming track and choose **Entry curve**.

- **Equal power** keeps the original sine-shaped crossfade, with each song at about 71% gain halfway through.
- **Linear** moves both faders at a constant rate. Both reach 50% halfway through, which can soften a busy overlap.
- **Smooth** follows an equal-power curve with slower changes near the edges and a faster handoff through the middle.

The graph shows relative gain before track level trims, with pink for the outgoing song and mint for the incoming song. **Hear entry** plays the edited curve. **Hear exit** uses the following song's curve. A white line tracks progress during these previews and in the live queue. **Apply** updates the preview. **Save preview** preserves the curves for future sets. The same shapes apply to live repeats and WAV exports. Older slots default to equal power.

## Export a queue to WAV

Open **Assistant** and build or reopen a queue. Choose **16-bit** or **24-bit** under **Offline WAV**. Set **Queue plays** from 1 to 8 to repeat the order in the exported file. Each repeat blends the last song into the opener. Check the combined duration, track count and estimated file size, then click **Export mix**. The export count is independent of **Live plays**. Editing or reopening the preview resets the export count to one. The app writes a 44.1 kHz stereo WAV to **Music → DJ System** without starting playback. **Show file** reveals the WAV. Open **Recordings** to reuse it. The matching text file marks each incoming song's start.

The export follows the preview's track order, cues, speed adjustments, level trims, fades and bass swaps. It reduces the overall level when necessary to keep sample peaks at or below 97% of full scale. It uses neutral channel settings and excludes live mixer changes, the master compressor, effects and sampler. Use live recording to capture those.

Exports can run up to 60 minutes. The app checks peaks across the entire mix, then renders the WAV in overlapping sections of about 30 seconds. The queue's existing decoded audio limit still applies. For a full hour in 24-bit, allow about 1.8 GiB of free disk space for the temporary and final files. Cancel before finalization to discard a render. Run `npm run test:export` to verify the hour-long output, transitions, cancellation and marker count with synthetic audio.

## Save and reopen a queue

In **Assistant**, build a **Preview queue**, adjust the order, choose one of three **Saved queues** slots and click **Save preview**. These slots are separate from saved deck sets. Each stores local file references, order, cues, genre, BPM, key, length and blend settings. Keep the original audio files in place. The complete saved queue must fit within 512 MiB of decoded audio.

Select a slot and click **Open queue** to restore a paused preview. Opening replaces queued files after confirmation and leaves the three decks unchanged. Use **Start queue** to play it. Clicking **Preview queue** again builds a new order from all inputs, including any loaded decks.

If the saved plan is unreadable, the app tries the previous valid save.

### Reconnect missing or changed songs

Queues saved in v2.9 include a local SHA-256 fingerprint of each file. If **Open queue** detects missing or changed files, it keeps your current preview intact.

1. Under **Reconnect songs**, choose **Find exact matches** and select one or more files in any order. Renamed files work. A changed recording, re-encode or even an edit to embedded tags changes the fingerprint, so use the original file. A single match covers every use of that file.
2. For older slots without fingerprints, choose a file manually for each missing song. Check the audio with **Listen** before saving. **Undo** removes one match and **Cancel** discards all pending matches.
3. Click **Open repaired preview**. The app checks that all audio decodes and the saved cues still fit before replacing your preview. Playback stays paused.
4. Choose **Save preview** and confirm to keep the new locations. The original slot stays unchanged until you save.

To test batch matching with local MP3s, set `DJ_REPAIR=1` alongside `DJ_QUEUE=1` and `DJ_ALBUM` when running `npm run test:album`. The check simulates missing files in a temporary profile and selects the original files in reverse order.

## Load an album selection

In **Files & playlists**, select the starting deck and click **Choose audio files**. Select two or three tracks together, or drop them together on a deck. The file order fills A → B → C and wraps around. Dropping two songs on C replaces C and A while leaving B alone.

Pause the destination decks first and stop Auto DJ or stem preparation. The mixer decodes every selected file before replacing any deck. A failed decode, cancellation or selection of more than three files leaves the previous tracks in place. The new tracks load paused. Press **Auto DJ** when ready.

## Auto DJ transitions

1. Load two or three songs. Select **Custom timing** (10–180 seconds per deck in five-second steps), **Quick set · 30s**, **1 min per deck** or **Full tracks**. The transition preview shows the deck order, source positions, both handoffs for three decks and the total duration after overlaps. Playback waits for **Auto DJ**.
2. Leave **Smart order** off to use deck order. Turn it on to keep the first loaded deck and compare the two possible three-track sequences by tempo and estimated key compatibility. Check or correct the BPM and key in **EQ & tempo**.
3. The short modes favor rhythmic passages with sound at both ends. **Set beat** overrides automatic entry selection, including at zero. Full tracks start at zero unless a cue is set. The mixer can attenuate a louder selection by up to 4 dB.
4. Use **Blend** to request 4, 8, 16 or 32 beats of overlap. Short tracks, key clashes and uncertain timing can shorten the transition. Saving a set includes timing, blend and smart order.
5. During playback the monitor shows the next transition and its progress. Matching uses half-time and double-time alternatives within an 8% speed adjustment. Sequential speed changes also change pitch. **Beat blend** uses equal-power fades. **Bass swap** reduces competing lows for bass-heavy overlaps. Key clashes shorten blends. Uncertain grids and incompatible tempos use a short fade of up to 1.5 seconds.
5. **Stop Auto DJ** cancels future entries and restores manual tempo, EQ and faders. In phrase modes an 18 ms overlap keeps sound continuous at section changes while preserving the position of the incoming beat.

Run `npm run test:transitions` to check rendered handoffs and cancellation in Electron. With FFmpeg on PATH, `npm run demo:mix` renders a 56-second MP3 from three synthesized tracks at 120, 126 and 116 BPM. Listen for Deck B from 0:16 to 0:24 and Deck C from 0:32 to 0:40.

For a local playback check, set **DJ_ALBUM** to three absolute audio paths separated by semicolons and run **npm run test:album**. It uses a muted test window, exercises the real file input, checks all three decks and checks for master signal during a custom Auto DJ set. Set **DJ_BATCH** to **1** for the multi-file version. **npm run test:batch** checks cancellation, bad files, order and live playback protection with generated inputs.

## Headphones, MIDI and vinyl

**Audio & MIDI** sits beside the stage controls.

- **Headphone preview** requires a second Windows playback device. Leave the master on the Windows default. Select a separate device in Audio & MIDI, start with a low preview level, close the panel and click **Headphones** on one deck. The original audio starts at the current position and follows the initial deck speed. This independent player bypasses the deck effects, faders and master recording. The button stops preview. Changing devices or starting an automatic set stops it too. If only one output is available, preview stays disabled.
- **MIDI Learn** starts off. Click **Scan inputs**, select a controller and choose an action. Press **Learn** and move a knob or press a pad. Close the panel to control the mixer. Assignments are saved locally for that input. Choose **MIDI off** to disconnect. Reconnecting requires selecting the input again. A disconnect leaves audio playing. The app accepts notes, absolute CC faders and relative jog CC values of 1 and 127 for 50 ms steps. The onscreen locks also apply to mapped controls.
- **Scratch vinyl** is optional under Performance pads. Drag the record to hear short forward or reversed slices through that deck’s mixer channel. This sound goes to the master and recording, including when the deck is paused. Release to seek. A paused deck stays paused. With scratch disabled, dragging seeks silently on release. Arrow keys still work.

Run `npm run test:monitor`, `npm run test:midi` and `npm run test:scratch` for simulated output isolation, controller events and record dragging. Check actual routing on your audio hardware before using it live.

## Performance pads and deck effects

Open **Performance pads** under the channel level on any deck. Click an empty pad to store the current playhead position. Click a filled pad to jump back. A paused deck stays paused. Shift-click a pad or tick **Clear next** and select a pad to erase it. **Sets → Save set** keeps all four cues per deck, including a cue at zero. Earlier sets open with empty pads.

- **Repeat** loops a region starting on the current grid interval. Choose ¼, ½, 1, 2, 4, 8 or 16 beats. Press Repeat again to continue from the audible position. **Loop** in the transport still repeats the entire track.
- **Roll** repeats while held. Release to catch up with the original timeline. Mouse, touch and the Space or Enter key on the focused button work. Losing focus also releases the roll.
- Both controls require playback and a BPM. Set BPM and mark the beat manually if the grid is off. Shorten the interval near the end of a song.

Open **Deck FX** while playing. Choose one of Echo (one beat with feedback), Delay (half a beat), Reverb or Flanger. **Amount** blends the effect with the dry signal. Select the effect again to bypass it. **Bass cut** can run alongside it and reduces bass for four beats starting at the next beat. Press it again to cancel. Timing uses playback speed and BPM at activation, with a 120 BPM fallback.

**Reset FX** fades out the effect, clears feedback and restores bass. Pausing, replacing the track and starting an automatic set also clear live effects. The master recording includes the effects. Active effects, rolls and short loops are temporary.

Run `npm run test:pads`, `npm run test:effects` and `npm run test:sets` to check loop timing, roll release, bypass, bass recovery and saved hot cues.

## Set assistant

Load tracks on the decks and open **Assistant**. **Queue audio** adds local files for this performance without replacing the manual decks. The queue holds up to 512 MiB of decoded audio in memory. Removing a queued file releases it from the queue. Closing the app clears the queue.

1. Check each BPM and add genre tags from the suggestions. An untagged track can match a genre in its title. The assistant uses local command rules and does not search streaming services or infer a genre from audio.
2. Enter a request and click **Build preview**. Try “Build a 15-minute Bollywood and EDM set” or “20 minutes high energy”. The supported range is 15 seconds to 60 minutes. Chill, low, medium, party, club, high and festival control section length. Unsupported words or unavailable sources trigger a message.
3. Use the arrows to reorder tracks or remove a track from the sequence. The preview shows the first pass. Each section starts on the performance grid. Later sections cycle through the order, advancing through tracks when possible and looping short material. A deck can take another track after its previous part ends. The first track sets the tempo, with a 120 BPM fallback. Tracks requiring a speed change beyond 25% play at original speed. Speed changes affect pitch.
4. Click **Start performance** to begin. The physical deck letters show the playback lanes. Their channel levels and EQ still apply. **Stop set** fades out playback, cancels pending drops and restores the paused manual decks.
5. During playback, enter “Drop in 10 seconds” and select **Schedule**. The mix dips before the indicated beat and returns to full level on it. Use **Cancel drop** to restore the level early. A new drop replaces the previous one.

For simultaneous layers, separate the tracks on the manual decks first. Try “2 minutes vocals A drums B bass C”. Each named deck plays one prepared part, starting together at its cue or detected beat. The assistant checks the parts and tempo range before starting. Genre tags, the performance queue and assistant commands are temporary. Save manual deck settings through **Sets**.

### Performance checks

Run `npm run test:performance` for a short playback, late stop, stem routing and drop cancellation check. Add `-- --full` for a real-time 15-minute sequence. Start the Windows executable with `--dj-smoke` for eight seconds or `--dj-rehearsal` for an hour of isolated playback. These checks use synthesized tones and muted speaker output. The portable rehearsal drives three looping decks, alternates visuals and records the master. It writes a report under the system temporary folder in a dj-rehearsal directory and removes its test WAV on success.

## Record a mix

Click **Rec** to start recording the stereo master after compression. Click the timer to stop before closing the app. Recording runs independently of playback, so start and stop it explicitly. Silence between songs counts. Before recording, click **16-bit** to switch to **24-bit**. The mixer writes stereo WAV blocks to **Music / DJ System** at the device sample rate. At 48 kHz, 30 minutes uses about 346 MB at 16-bit or 518 MB at 24-bit. The WAV format limits one recording to just under 4 GiB.

**Pause** leaves the decks and live output running. **Resume** continues in the same file. Both sides of the join have a 5 ms fade to reduce clicks. **Mark** saves a numbered timestamp beside the WAV in a tab-separated .txt file compatible with Audacity labels. Timestamps follow recorded samples and exclude paused time. Click the timer to finish even while paused.

**WAV** reveals the latest completed take. **MP3** converts that take to a 320 kbps file beside it. **FLAC** saves a lossless compressed copy at the recorded bit depth. Both exports need ffmpeg.exe on PATH, with libmp3lame for MP3. Existing exports are never overwritten. The original WAV remains available if conversion fails.

## Reuse a recording

Open **My library → Recordings** to browse completed DJ System WAVs in **Music / DJ System**. The list uses the original filenames and shows the newest first. **Show original** opens Explorer. Active recordings are excluded.

- Drag across the waveform in either direction to select a range. Click to adjust the closer edge. Orange lines indicate markers. **Zoom selection** redraws that region in more detail. **Zoom out** keeps the selection, while **Reset** selects the entire take. The waveform samples up to 512 windows, so short peaks can be missed at wide zoom levels.
- **Start** and **End** preview the first or last ten seconds of the selection, or the whole selection if shorter. Playback goes to the master output and follows its volume. Pause all decks and stop recording, Auto DJ and stem processing first. Click **Stop**, change the range or close Recordings to cancel. Previewing creates no clip files.
- Pick **From** and **To** markers or enter seconds. **Save clip** writes a new WAV in **Music / DJ System / Clips** with the same sample rate and bit depth. It leaves the original unchanged and works without FFmpeg.
- **Load paused** replaces the selected paused deck. Stop Auto DJ and wait for stem processing or other imports to finish. Loading a whole take uses the original file. Loading part of it saves a separate clip so saved sets can reopen it later. Keep that file in place.
- The first four markers within the selection become hot cues relative to the start. The end marker is excluded. Keep the original .txt label file beside the WAV for marker selection.
- Deck imports are limited to 128 MiB of PCM per selection to manage decoding memory. For longer recordings select a smaller section or use **Save clip**, which copies blocks directly to disk.

### Find and reuse clips

Open **My library → Recordings → Clips** to browse saved WAV selections, including those created when loading part of a mix. Search by title, filename or local date. Use **☆** to star clips and **★ Only** to filter them. Enter a title and press **Save name** or Enter. The display name changes without moving the WAV, so existing set references keep working.

Preview, zoom, trim and load clips with the same controls as mixes. Loading a whole clip reuses its file. Trimming a new clip carries over markers within the selection, including a marker exactly at its start. The first four become hot cues on the deck.

Keep each WAV and its matching **.djclip.json** file together in **Music / DJ System / Clips** with their original filenames. The JSON stores the title, star and marker positions. Earlier clips can be named and starred, but markers that were never saved cannot be recovered. If a details file is unreadable, the WAV remains available and editing its details is disabled.

## Live sampler

1. In **My library → Recordings**, choose a mix or clip. Select up to 10 seconds, choose **Pad 1–4** and click **Assign pad**. This replaces that pad and opens **Sampler** without starting playback.
2. Click a pad or press **Shift + 1–4** on the number row while Sampler is open. Shortcuts are disabled in dialogs and input fields. The default **Instant** and **One shot** settings play a sample once immediately. Tap again to restart it. All four can play together alongside the decks.
3. **Level** controls all samples, starting at 50%. The samples go through the master and into master recordings. **Stop samples** leaves the decks playing. Pausing the whole mix or ending Auto DJ also stops samples. **×** clears a pad without deleting its source.

### Beat-synced sampler

- Start a deck with a known BPM. Choose **Next beat** or **Next bar** under Launch. **Clock** follows the first playing deck with a tempo in A–B–C order, or you can select a specific deck. Check the displayed BPM, including its tempo adjustment. Use **Set beat** on the downbeat to correct the grid. A bar is four beats from the grid origin.
- Choose **4 per bar** for quarter notes or **8 per bar** for eighth notes. Tap a pad once to play one bar. Each hit restarts the sample at its original pitch and cuts it to fit the interval with a short fade. Shorter samples leave space between hits. The sampler syncs the triggers and does not time-stretch the recording.
- Queued pads turn amber. Tap again to cancel a queued hit or stop a roll. **Stop samples** cancels every pad. If the clock deck stops, seeks or changes tempo, its synced pads stop too. A clock is required for rolls, even with Instant launch. The launch controls apply to the next trigger and reset when the app restarts.

Opening Sampler restores the four assignments on this PC. They refer to the original WAV and selected time range, independently of saved sets. Keep the WAV in place. If it moves, restore it or reassign the pad. Assignments retain the title shown when assigned. No audio is copied into settings.

Run **npm run test:sampler** for rendered stereo checks at 44.1 and 48 kHz, and **npm run test:capture** to verify pad recall, keyboard triggering, clearing and sampler-only recording.

### Step sequencer

1. Assign samples to pads in **Recordings**, then open **Sampler → Sequencer**. Start a deck with a known BPM before launching a pattern.
2. Choose a pattern slot from A–D. Each row uses the corresponding sampler pad. Each column is a sixteenth note. For a simple rhythm, put a kick on steps 1, 5, 9 and 13, a clap on 5 and 13, and a hi-hat on 3, 7, 11 and 15. Click a cell again to remove a hit. **Undo** restores the last grid edit, including **Clear grid**.
3. Choose **Auto** or a deck as the clock. Select **Instant**, **Next beat** or **Next bar**. Repeat the same bar once, twice or four times. **Play pattern** starts only when every used pad has audio. Each hit plays at its original speed until its sample ends, its next hit or the end of the pattern.
4. Close the editor to keep mixing. The button beside **Sequencer** starts or stops the selected pattern. **Stop samples** also stops unrelated sampler pads. Changing the clock deck's tempo, seeking or pausing it cancels the pattern.

**Swing** delays steps 2, 4, 6 and the other even-numbered steps while keeping each pair and bar the same length. Start at 50% for straight timing. Try 65% on a hi-hat playing all 16 steps, then click **Straight** to compare. The playhead follows the adjusted timing.

**Shift-click** a step or turn on **Accent** and click it. A diamond marks an accented hit, which plays with 25% more gain before master processing. Accenting an empty step adds a hit. Accent it again to return to normal gain. A regular click with Accent off removes the hit. **Undo** restores the previous grid and accents.

The grid, accents, swing, launch settings and clock for each slot save locally. Older patterns default to 50% swing and normal gain. All slots share the same four pad assignments. Reassigning a pad changes its sound in every pattern. Reopening the app never starts playback.

### Chain patterns

Use **Sampler → Sequencer → Chain** to arrange up to eight bars. Press **+ A** twice, then **+ B** and **+ C** for a four-bar A–A–B–C phrase. Click a bar in the order to remove it. The order saves locally and references the latest edits to each pattern.

**Play chain** runs the order once. Each entry lasts one bar, regardless of the individual pattern's Length setting. The selected clock and launch setting apply throughout. Swing and accents follow each pattern. Sample tails fade out by the end of each bar. An empty pattern or missing pad prevents the entire chain from starting.

During playback the grid follows the active bar. **Stop chain** restores the pattern you were editing. The sidebar stop button still works with the editor closed. The normal **Play pattern** button plays only the selected slot.

## Save and reopen a set

1. Open **Sets** during manual mixing. Star tracks to keep them as favorites in the set. Select one of three slots and click **Save set**. Saving replaces that slot and retains one previous version for recovery if the primary file becomes unreadable.
2. **Open paused** replaces the decks, playlist and favorites. It restores positions, cues, loops, channel levels, EQ, tempo, BPM and key corrections, stem quality choice, master gain, crossfader and Auto DJ selections. Reopen a set after stopping Auto DJ. Re-prepare stems to use their individual controls again.
3. Sets store local paths, online source URLs and credits on this PC. Audio files stay in their original locations. Avoid saving private links containing credentials. Use **Relink** for missing tracks or **Match file** for playlist entries, then save again. Online tracks need a working connection and an accessible source.

**Next** compares the first playing deck (or first loaded deck) with analyzed paused decks and local favorites whose files still exist. It compares tempos within 12%, harmonic compatibility and average signal energy. A suggestion never starts playback.

For release checks run `npm run test:sets`, `npm run test:capture` and `npm run test:long`. The long check feeds 30 minutes of synthetic stereo audio through the worklet and reopens the WAV to verify duration and sample levels. It uses a temporary file and runs faster than real time.

## Performance visuals

Choose **Aurora**, **Cyberpunk**, **Midnight** or **Neon Glass**. The mixer remembers the theme on this PC. Click **Stage** to expand the visuals, control playback and watch all three decks. Use **Exit stage** or Escape to return. During Auto DJ, stop the set to regain individual deck controls.

After analysis, the upper waveform scrolls around a fixed playhead. Pink shows dominant bass, cyan shows mids and gold shows highs. Tick marks follow the beat grid. CUE marks your cue and DROP marks the estimated bass drop when available. Seek with the lower full-track overview. Reduced motion keeps the overview and disables scrolling and particle animation. When rendering slows the stage reduces particle count.

Run `npm run test:visuals` to exercise the 820 × 620 mixer and fullscreen with three synthesized tracks. The test samples the master signal during theme changes with speaker output muted.

## Run locally

With Node.js 24 and npm installed, run these commands from the repository in PowerShell.

```powershell
npm ci
npm run model
npm start
```

Run `npm test` for offline tests covering imports, beat detection, mashup planning and pitch preservation. Run `npm run build` to produce the unsigned, portable Windows x64 executable at `dist/DJ System.exe`. The build also runs the model setup automatically. Setup downloads pinned SCNet and SCNet-large weights and verifies both SHA-256 hashes. The portable app includes both models.

For audio regression checks, run `npm run test:stems` and `npm run test:relay`. Both render audio offline in Electron, including a simulated disk quota failure and bar-timed remix changes. Run `npm run test:cache` for cache reload, eviction and cleanup. The relay check verifies that loading stays silent, stopping before and during a handoff does not raise the output, and a two-deck set finishes with manual controls restored.

## Custom remix

Load three tracks with compatible tempos. Choose **Custom remix** and click **Auto DJ**. The mixer prepares one loop per deck and starts all three together for 24 bars. The default mix uses vocals from A, drums from B and bass from C. **Other** starts off. Choose A, B, C or Off independently for each part. Changes take effect together on the next available bar with a short fade. Selecting a silent part keeps it silent.

Use **Cancel** during preparation or **Stop Auto DJ** during playback to return to manual controls. For automatic handoffs, use **Stem relay**.

## Stem relay

Load two or three compatible tracks. Select **Stem relay**, choose an energy preset and click **Auto DJ**. Playback starts after the selected loops are ready. **Cancel** interrupts preparation. **Stop Auto DJ** silences all parts and restores manual control.

The mixer separates one loop per deck locally or reuses previously prepared stems. All four parts stretch together to preserve their timing. The lead rotates through the loaded decks over 24 bars, returning to the first deck for the last section of a two-deck set. Drums blend during the preceding bar. Bass fades out during the last beat and returns on the downbeat. Watch the status line for the current vocal, main drum and bass decks.

The monitor above the decks shows the active parts, bar count and time until the next phrase. An arrow between decks shows a drum blend. The downward arrow marks the bass cut before a drop. The timeline marks both handoffs.

The mixer estimates each part’s strength over the selected loop. It can keep a stronger source when the intended deck has little activity. A dash means no dominant source was detected. Each incoming deck reaches its selected downbeat when it first takes the lead. This estimate cannot tell whether a vocal phrase is complete. Use **Set beat** to pick a better starting point. Manual stem faders remain independent of automatic playback.

## Manual stems

1. Load a mono or stereo recording on any deck. Expand **Stems** below the channel level and choose **Fast** (default), **High detail** (larger model with more overlap), or **Studio** (two passes with vocal cleanup). Click **Separate track**. Preparation does not start playback. You can continue manual mixing or cancel while it runs.
2. When the badge reads **Ready**, play the deck and adjust **Vocals**, **Drums**, **Bass** and **Other** independently. **Other** includes the remaining instruments and separation residual. Use **M** to mute or **S** to solo. You can solo several parts together. Mute takes priority.
3. **Reset** restores all four levels to 100% and clears mute and solo. **Remove stems** returns the deck to the original recording and frees the prepared parts. Replacing the recording also clears them.

On a playing deck the original audio keeps running when separation finishes. Faders, mute, solo and reset use synchronized 32 ms fades. Returning all four parts to full level brings back the original signal without restarting the transport.

Run `npm run test:studio` with the models installed to check cancellation, progress and cache reuse while three decks play generated audio. The optional `npm run test:quality` benchmark also needs FFmpeg on PATH and the local demo `dist/DJ System - Four stems.mp3` (excluded from Git). It remixes six seconds of previously separated parts. On the development PC, Studio took 61 seconds versus 26 for High detail. Vocal reconstruction SNR rose from 20.19 to 20.47 dB. This single comparison uses estimated parts and cannot predict results on other tracks.

To check switching after a code change, run `npm run test:stems`. This offline Electron test uses a steady level and a 1 kHz tone to detect level jumps and timing shifts during rapid edits. It does not require downloaded weights or an audio device.

The app processes one deck at a time in overlapping 11-second windows with cosine fades. High detail and Studio use at least three seconds of overlap. Studio runs a second pass with shifted audio and swapped stereo channels. It combines both vocal and bass estimates, keeps the first drum estimate and applies gentle vocal cleanup. The remaining audio goes to Other. Watch the pass indicator or cancel if you need the CPU for a live set. To change quality, remove the prepared stems and separate again. A song can take several minutes. Preparation uses local memory and allows up to 512 MiB of output per deck (about 5 minutes 49 seconds of stereo at 48 kHz). By default prepared stems last for the current session. Enable **Remember stems on this PC** before separation to reuse completed windows after cancellation or restart. Load the same audio and separate again at the same quality and sample rate. The cache keeps up to 1 GiB of audio and evicts the oldest windows first. Turning the option off leaves stored data intact. Use **Clear cache** to remove it. Disk errors fall back to memory. The original files stay untouched. Some sounds may bleed into adjacent parts.

Manual stem settings are independent of Auto DJ. Wait for separation to finish or cancel it before starting a set. **AI vocal mix** can reuse a prepared vocal stem even when its manual fader is muted. Ending the set restores manual control.

## AI vocal mix

1. Load two or three mono or stereo tracks with compatible tempos. Choose **AI vocal mix** in the Auto DJ mode menu. Choose an energy preset, or leave it on **Party**.
2. Click **Auto DJ**. The model runs locally on the CPU in a separate process. For tracks without prepared stems, only selected backing loops are processed. No audio goes to a separation service. Allow a minute or more on the first run. **Cancel** stops preparation. For a faster start, use **Phrase mashup**.
3. Listen for the first loaded deck to lead, the second to take over, and the first to return. The third deck supplies a repeating backing hook. At each change a filtered half-beat echo carries the outgoing lead into the next section. **Stop Auto DJ** cuts the effect and restores manual mixing.

SCNet estimates the vocal in each backing loop. The mixer subtracts 90% of that estimate before tempo matching. The lead uses the full mix. Processing can leave some vocals behind or soften instruments. Replaying the same arrangement reuses prepared audio in memory. The app does not export stems.

## Add music

The decks start empty. Select **Add music** and choose a destination deck, or drag an audio file onto a deck.

- Under **Online**, choose **Openverse** for CC0 and CC BY music or **Jamendo** to limit that search to Jamendo recordings. Search by title, artist or genre. Use **A**, **B** or **C** beside a result to load the full recording onto that deck, paused. The results stay open so you can fill the other decks. **Load into** shows what's on each deck and sets the destination for the **Play on A/B/C** shortcut, direct links and file imports. Loading a song replaces the current track on that deck after the new audio is ready.
- **Credits** shows the artist, source and license. You can also paste a direct HTTPS audio link. Online files load into memory and have a 128 MB limit. The **TIDAL DJ** catalog is disabled while the project awaits partner access.
- **Files & playlists** opens local audio such as MP3 and WAV. **Import playlist** reads Windows Media Player WPL files, M3U, M3U8, PLS and XSPF. Use **Match file** if a song has moved.
- **Spotify playlists** can be imported from your account data export. Unzip the export, select **Import playlist**, and open a playlist or library JSON file. This brings in song names and artists. Choose **Match file** to supply each recording. Save the set to retain these matches. Spotify reserves direct DJ playback for supported integrations. [Spotify account data](https://support.spotify.com/article/understanding-your-data/) · [Spotify DJ integrations](https://support.spotify.com/mt/article/dj-integration/)

For a club set, check the rights for each recording and keep any required credits. Spotify limits its own playback to personal, non-commercial use.

## Mix tracks

- Press **Play mix** to start the loaded decks together. The × button unloads a deck.
- Use each deck's waveform to seek. Use **Cue** to return to the cue point and **Loop** to repeat the track.
- Turn a record and release it to seek. One revolution moves 1.8 seconds. With the record focused, the arrow keys move 0.1 seconds and Shift plus an arrow moves 5 seconds. Rotation follows playback speed and respects reduced motion.
- Expand **EQ & tempo** for the three EQ bands, BPM, tempo and beat controls.
- The crossfader blends Decks A and B. Use Deck C's channel level to layer a third track.
- DJ System scans each song in the background. **Sync** on Deck B or C uses the detected BPM to match Deck A and align their beats. To correct the estimate, enter the BPM and use **Set beat** at the first beat. Clear the BPM field to restore automatic tempo detection. Tempo adjustments also change pitch.

## Play an automatic set

1. Load songs onto any two or three decks. Auto DJ skips empty decks and waits for replacements to finish loading. Playback starts only when you click **Auto DJ**.
2. Choose **Phrase mashup** (the default) for a 24-bar arrangement. Try a groove on A, a percussion break on B and a hook on C. At bar 9 the second deck takes the bass. In **Party**, each deck joins two bars after the previous one and the opening groove returns at bar 17. At 120 BPM the set lasts 48 seconds.
   Choose **Chill** for softer layers, three-bar entries and a return at bar 21. **Club** brings in a new deck every bar, then repeats a one-bar hook at bar 17. **Festival** uses the same quick entries, sharper bass changes and an early return at bar 13.
   **Phrase mashup** preserves the original pitch when matching tempos. Auto DJ prepares the selected loops in a background worker before playback. Click **Cancel** during preparation to return to the manual controls. Manual tempo changes, **Mashup · layers** and sequential modes still change pitch with playback speed.
   Phrase mashup makes room for the lead by reducing the other deck’s midrange by 2 dB and the repeating third layer’s midrange by 4 dB. The EQ follows the lead and returns to your settings when the set stops. Overlapping vocals can still be audible. Use **Set beat** on an instrumental passage to avoid competing lyrics.
   The key beside each phrase is an estimate of the original recording. Open **EQ & tempo → Musical key** to correct it or return to Auto. Phrase mashup lowers a backing layer by 40% when its original key appears to clash with the lead. Unknown keys leave the layer at its preset level.
   The mint bar above each waveform marks the selected phrase. A pink triangle marks a likely bass drop for the final section. The picks use bass, midrange, treble and rhythmic accents. **Set beat** overrides automatic selection for that deck, including at zero. With two tracks the first takes the groove and the second takes the break.
   Phrase mashup looks for a common tempo within 8% of each detected beat rate, accounting for half and double time. If the tempos are too far apart, check the BPM values or choose Quick set. For the original one-bar entries and rotating lead, choose **Mashup · layers**. Both modes use a 120 BPM grid when no tempo is available.
   For sequential transitions, choose **Quick set · 30s**, **1 min per deck**, or **Full tracks**. The duration includes the transition.
3. Click **Auto DJ** to start and watch the countdown to the next deck. Auto DJ estimates the pulse of tracks with a steady beat and uses a timed fade when the estimate is uncertain. You can enter a BPM under **EQ & tempo** and use **Set beat** to refine the timing. Auto DJ adjusts tempo by up to 8% for compatible tracks.

During a mashup, **Mix BPM** and the beat lights follow the shared tempo even with Deck A empty. If you set a cue, leave at least 0.1 seconds of audio after it. Phrase mashup reuses prepared loops when you replay the same selection at the same tempo.

You can adjust master volume during the set. Click **Stop Auto DJ** to return to manual mixing early. Controls also unlock when the last deck finishes, even with the window minimized.

Visual references and component licenses are listed in the [third-party notices](THIRD-PARTY-NOTICES.md).
