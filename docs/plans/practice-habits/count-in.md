# Count-in and metronome

Bar asked for three habit features after the competitor comparison: count-in with a metronome, sight-reading drills, and "Today's 5 minutes". This is task 1 (the smallest).

## What Bar gets
- Settings on Play gets two switches: **Count-in** (on by default: one bar of clicks before Play along or Learn starts, the first click louder) and **Metronome** (off by default: a click on every beat during Play along).
- Both are remembered for the app (not per song).
- The click is made by the native engine (a short tone), never by Web Audio or the screen. Click timing never shares the song's engine song, so Listen and the other-hand backing are never cut off by it.

## Design
- Rust: `Command::Click { accent }` makes a short tone (soft 1000 Hz, accent 1600 Hz, 40 ms). A second `SongPlayer` (`CLICKS`) shares the song sink (its ring is behind a mutex, so two threads may push). Click events use the reserved notes 1 (soft) and 2 (accent); the player turns a note-on of 1 or 2 into `Command::Click`. `play_song` still refuses notes outside 21..108.
- N-API: `playClicks(events: {timeMs, accent}[])`, `stopClicks()`. Time 0 = the moment of the call.
- Electron main: `audio.playClicks`, `audio.stopClicks`; IPC `clicks:play` (validated: at most 5000 events, each timeMs a finite number 0..86400000) and `clicks:stop`; preload `pianoLearner.clicks.play(events)` / `.stop()`.
- Renderer (pure, `src/shared/clicks.ts`): `clickTrack(...)` builds count-in clicks (one bar before the anchor bar, bar length = the bar's own length, so tempo changes are right) and metronome clicks (every beat of every bar from now on), in song seconds; `toEngineClicks` divides by speed and shifts so time 0 = now.
- Renderer hook: `useClicks` is used by `usePlayRun`. A fresh Play along or Learn start with count-in on moves the clock back to just before the first click and plays the count-in. The metronome is sent when Play along runs (and again each loop round), stopped on pause, restart, finish, leaving the screen. Learn has no metronome (the clock stops at each step), and says so in the switch's caption.

## Steps
1. (hard) Rust engine: Click command, mixer, second song player, napi `play_clicks` / `stop_clicks`, tests. Update `native/audio-engine/index.d.ts` if it is checked in.
2. Main, IPC, preload: plumbing and tests.
3. Pure `src/shared/clicks.ts` + `clickSettings` (load/save with appStorage) + tests.
4. (hard) Play integration: `useClicks`, `usePlayRun` hooks, two switches in Settings, tests, e2e-safe (window.pianoLearner.clicks may be missing in old tests: guard with optional chaining).
