# DJ System 1.0.0

The local set assistant builds a preview from loaded tracks and queued audio. Edit the order, check genre and tempo matches, then start playback explicitly. Prepared stems can play together by deck role. A scheduled drop shows its target beat and can be cancelled.

## Windows verification

The unsigned portable x64 build was tested on 17 December 2026. Its SHA-256 is `ECA54EFE0DAB1E7A3D0B2085207AF407F1EC848D1AEC30374059A23EEF03EF27`.

- All 34 Node tests passed. Electron checks covered set recall, live recording, stem switches, cache cleanup, relay playback, visuals and performance controls.
- The 15-minute assistant test completed all 28 sections across four generated tracks, then restored the manual decks. Short tests covered unavailable genres and stems, a stop in the final second, simultaneous isolated parts and late drop cancellation.
- The portable rehearsal ran three looping synthetic tracks for one hour with application sound muted and visuals rendered offscreen. All 720 transport checks passed. The master WAV measured 3,600.059 seconds and 691,211,308 bytes. The test counted 86,402 visual draw calls and checked non-silent WAV blocks at ten-second intervals.

These checks exercise software timing and signal capture. They do not measure a physical sound system or assess musical quality by ear. Genre matching uses labels and titles. The assistant supports a fixed local command vocabulary. MP3 export requires FFmpeg on PATH.
