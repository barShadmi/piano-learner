# Phase 5 · task 5: final polish and automatic updates of the installed app

The repo is public, so the installed app can read GitHub Releases with no token (never put a token in the app).

## Step U1 (builder-plus, hard): updater in the main process
- Add `electron-updater` (exact pinned version, no caret; ask `npm view electron-updater version` and use one at least two weeks old) to dependencies.
- `electron-builder.yml`: `publish: { provider: github, owner: barShadmi, repo: piano-learner }`. The `dist:win` script keeps `--publish never`.
- `src/main/updater.ts` (+ test with a fake autoUpdater, written first): `createUpdater({ autoUpdater, isPackaged, send })`. Does nothing when not packaged (dev, tests, e2e). When packaged: `autoDownload = true`, `autoInstallOnAppQuit = true`, `allowPrerelease = false`, `allowDowngrade = false`; check once 20 s after startup and then every 6 hours; errors are swallowed into a status "Could not check for updates" (never a dialog, never blocks audio, never runs while a run is being played: only the check/download is silent; installing happens only when Bar presses the button or quits). Status type in `src/shared/updates.ts`: `{ state: 'idle' | 'checking' | 'downloading' | 'ready' | 'error'; version?: string }` with plain-word sentence helper `updateWords(status)` ("You have the newest version.", "Downloading version 0.2.0…", "Version 0.2.0 is ready. Restart to use it.", "Could not check for updates.").
- IPC: `updates:status` (get), `updates:onStatus` event, `updates:install` (quitAndInstall), `updates:check` (check now). Preload `updates` bridge + index.d.ts + tests (preload test and ipc test), same style as `history`.

## Step U2 (builder-plus): the screen
- A small "Updates" box on the Library screen footer or settings area (look where audio/latency settings live and put it with them, not in the Tab order of Play): the `updateWords` sentence, a "Check for updates" button, and "Restart and update" when ready. Hit areas 44 px, tokens only, light/dark. Not shown in e2e/dev (status idle with sentence "Updates are checked in the installed app." when not packaged).
- Tests first: component test with a fake bridge for each state; keep every Tab-order e2e green (adding controls to Library may need a Tab press update in e2e/sound.spec.ts: check). e2e screenshot read.

## Step U3 (builder): release workflow
- `.github/workflows/release.yml`: runs on pushed tags `v*` only. Same steps as the `windows-installer` job in ci.yml (copy, do not refactor ci.yml), then uploads `release/PianoLearner-Setup-*.exe`, its `.blockmap` and `release/latest.yml` to a GitHub Release for the tag (`permissions: contents: write`, using `gh release create` with the built-in GITHUB_TOKEN). Pin actions like ci.yml does.
- `docs/releasing.md`: three plain lines for Bar's lead: bump version in package.json, tag `vX.Y.Z`, push the tag.
- Do NOT create a tag or release.
