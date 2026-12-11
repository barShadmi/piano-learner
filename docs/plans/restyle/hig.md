# Restyle plan: Apple Human Interface Guidelines look

Bar asked for a full restyle (2026-12-10): new colours, type sizes and shapes on every screen. This plan sets the new rules. Its rules are now in the "Design rules" of `CLAUDE.md`, and the values are in `src/renderer/styles/tokens.css`, which is the one source of truth (the table below is a copy of it; Revision 1 at the end explains why the palette is warm and not grey).

## Source and limits
The skill `dickwu/apple-design-skill` could not be installed or read from this project, so this plan follows Apple's public HIG principles from general knowledge, not that skill's text. If Bar later runs its install command on his PC, the review step can be repeated with it.

## What stays (so nothing he has learned breaks)
- Right hand is blue, left hand is orange. Colour is never the only signal (finger numbers, L/R labels, position).
- Hit areas at least 44 px. Reduced motion respected (falling notes keep moving). Light and dark themes.
- Keyboard focus ring visible on every control.
- Real-time audio rules, no change.

## New look, in four rules
1. **Clarity: grouped surfaces.** Page background is a soft grey, content sits on white (dark: near black) rounded groups with thin separators, not boxes with heavy borders.
2. **Deference: quiet controls.** Content (sheet, keys, falling notes) is the star. Chrome is light: text buttons, tinted fills, translucent top bar.
3. **Depth: layers, not lines.** One soft shadow level for floating things (menus, dialogs), none on flat groups.
4. **Plain type scale.** Fewer, larger steps; weight (regular, medium, semibold) does the hierarchy, not colour.

## New tokens (the warm values now in `tokens.css`; names stay so code keeps working)
Colour tokens, light and dark. The first four surfaces were sampled from Bar's reference Library picture (Revision 1).
| Token | Light | Dark | Note |
|---|---|---|---|
| `--bg` | #fbfaf7 | #161512 | page |
| `--bg-sidebar` | #f4f2ed | #1d1c19 | sidebar and table header |
| `--surface` | #ffffff | #232220 | cards, tables |
| `--surface-raised` | #f2f2f1 | #2e2d2a | soft buttons, tracks |
| `--surface-sunken` | #eeede8 | #1a1916 | search field, quiet lanes, hover |
| `--pill` | #dedcd7 | #3a3935 | the selected sidebar row |
| `--border` | #e0deda | #3b3a36 | hairlines |
| `--border-strong` | = `--text-muted` | = `--text-muted` | text field edges, key edges (3:1) |
| `--text` | #1c1b19 | #f0efeb | |
| `--text-muted` | #57554f | #b3b0a8 | meets 4.5:1 on bg, surface and surface-raised |
| `--accent` | = `--text` (ink) | = `--text` | UI tint stays ink so blue and orange mean only the hands |
| `--on-accent` | = `--surface` | = `--surface` | text on ink |
| `--hand-right` | #0a63d6 | #64a8ff | right hand, blue |
| `--hand-left` | #c2410c | #ff9f5a | left hand, orange |
| `--hand-right-soft` / `--hand-left-soft` | #d9e8fb / #fbe3d2 | #1b2a44 / #3a2818 | soft fills behind a hand |
| `--correct` / `--correct-soft` | #137c3a / #dcf3e3 | #30d158 / #12331c | right notes |
| `--wrong` / `--wrong-soft` | #c4204a / #fbe1e7 | #ff6b8a / #3a1c26 | wrong notes, stays rose, away from orange |
| `--tile-scan` / `--tile-scan-ink` | #e4e9fa / #2f5bdc | #1f2a4a / #8fb0ff | scan icon tile |
| `--tile-video` / `--tile-video-ink` | #f8e8e1 / #b43a0a | #3a2418 / #ff9f5a | video icon tile |
| `--tile-midi` | #f2f2f1 | #2e2d2a | imported file tile |
| `--key-white` / `--key-black` / `--key-border` | #ffffff / #1c1b19 / #b9b7ae | #e9e8e4 / #0c0c0f / #4a4a55 | keyboard |

Contrast is re-measured for every pair in a token test; any pair under 4.5:1 (text) or 3:1 (shapes) fails CI.

New scale tokens:
- Radii: 6, 10, 14, 20, full (`--radius-1..4`, `--radius-full`); groups use 14, buttons 10, keys unchanged.
- Spacing: keep 4 8 12 16 24 32 48 64 96.
- Type: caption 12, footnote 13, body 15, headline 17 semibold, title 22, large title 34 (`--text-xs..--text-2xl`). Font stack stays `Segoe UI Variable` first (the Windows system face; SF is not licensed for Windows).
- Shadow: `--shadow-float` only.
- Motion: ease-out 200 ms standard, 120 ms fast. Reduced motion removes UI slides and fades.

## Component style
- Buttons: filled (ink on white text), tinted (surface-raised), plain (text only). Height 44. Radius 10.
- Switches and segmented controls like iOS/macOS, with text labels as well as position.
- Lists: grouped rows, 52 px, separators inset 16.
- Top bar: translucent surface with a bottom hairline.
- Dialogs and menus: radius 14, `--shadow-float`.

## Order of work (one PR each, verifier + CI on each)
1. Tokens + CLAUDE.md rules + token contrast test.
2. **Pilot: Library screen**, shown to Bar with screenshots (light, dark) before anything else changes.
3. Shared components (buttons, switches, menus, top bar).
4. Play and Learn, Replay.
5. Progress, Lessons and Lesson, Read and review screens.
6. Sound, Latency, Updates, empty and error states.
7. Review board round (design, student, teacher, words, accessibility, performance, code) and installer for Bar.

## Out of scope
New features, hand drawings (circles stay, with the short explainer line), audio code.

## Revision 1 (2026-12-10): follow Bar's reference pictures
Bar did not like the first Library pilot and sent three reference pictures (saved in `/mnt/project-files/restyle/reference/`: library, play, result card). They override the grey-and-pill look above. What they show, and what we build:
- **Warm paper palette**, not cool grey: page and sidebar are warm off-white, cards white, ink buttons, hairline borders. Colours are sampled from the pictures into tokens (light), and a matching warm-dark set. Hand colours, correct and wrong stay.
- **Sidebar** on browsing screens (Library, Lessons, Progress, Sound, Video, Scan): sections Library (All Songs, Scanned, MIDI & XML, From Video, each with a count), Practice (Lessons with done/total, Progress), Instrument (Sound & Delay with a small status dot and the measured delay). Active row has a tinted pill. Collapsible with a button in the toolbar.
- **Toolbar** above the content: sidebar toggle, screen title, "+" (import menu) and a search field ("Title or composer") on the Library.
- **Library**: "Continue practising" card (last unfinished practice, Resume button) and an "Unfinished scan" card with progress bar and "Carry on", then one rounded table: header row, rows with a round-cornered icon tile per source, title, artist and details line, Play button (soft grey), a Melody / Melody & Bass / Full segmented control for songs with simpler versions, and a "..." menu for Remove and the like.
- **Play screen toolbar**: back arrow, title and subtitle (with connection state), centred segmented Listen / Play along / Learn, pause and restart, speed stepper, layout segmented icons, settings button. Status chip row under it ("Waiting for", bar count) and a legend (Right, Left, Pedal).
- **Result card**: centred card with a badge, big ring with percent, stats, a hint strip, buttons Replay Run / Play Again / Loop.
- No fake menu bar (that belongs to the system), and no features that do not exist yet: "Continue practising" and counts use data the app already keeps; search filters by title or composer.

Order is unchanged, but the pilot is now: tokens (warm) -> shell with sidebar and toolbar -> Library. Bar sees the pilot again before the rest.
