# Phase 2, task 10: Canon in D test

Plain-words report of one real run of the scanning pipeline on Bar's test sheet. Nothing in the app was changed to do this.

## What was run

- File: the 6-page clean digital PDF "Canon in D" ( 612 x 792 pt, 27 systems, 102 bars, key of D, 4/4, tempo 100). A copy was used; the original was not touched.
- App: the real Electron app (non-packaged build on branch `task/2-simplify`, `out/` build from 04:15 today), driven with Playwright under `xvfb-run`. `PIANO_LEARNER_E2E=1` and `PIANO_LEARNER_E2E_SCAN_FILES` were set to skip the file dialog. `PIANO_LEARNER_E2E_CLAUDE` was NOT set, so the app used the real `claude` 2.1.332 (signed in with OAuth), default model alias `opus`. The result file says `model: opus`, and the call envelopes show the reading calls ran on `claude-opus-5-5`.
- One addition outside the app: a small logging wrapper named `claude` was put first on PATH. It only recorded start and end times and kept each call's JSON answer, then ran the real Claude Code with the same arguments and the same prompt. This is how per-call time and cost were measured.
- Steps taken in the app, as Bar would: Scan sheet music, Choose a file, Clean up pages (took the app's default, the cleaned page), Split into lines (accepted the automatic split on all 6 pages), Read the music, Start reading, wait, Next: check the notes.
- Theme: light.

## Headline numbers

| Thing | Result |
| --- | --- |
| Pages made from the PDF | 0.9 s |
| Clean-up of 6 pages | 2.3 s |
| Split into lines (6 pages, automatic) | about 9 s; 5, 5, 5, 5, 5 and 2 lines = 27 lines |
| Lines in the printed score | 27 systems (25 on pages 1 to 5, 2 on page 6). The automatic split matched exactly. |
| Reading, wall clock | 1266 s = 21.1 min |
| Calls to Claude | 29 in total: 1 readiness check (3.8 s, Sonnet), 27 first readings, 1 re-ask |
| Lines read / failed | 27 / 0 |
| Attempts per line | 1 for every line (no retries after a failed answer) |
| Re-asks because of bar sums | 1 (page 6, line 2: first answer said 6 bars, the second said 5, which is right) |
| Problems left on any line (`problems` in scan-result.json) | 0 |
| Unsure notes (scan result) | 10 (lines 2-4: 2, 4-2: 4, 5-1: 1, 6-1: 3). The Review screen shows "15 notes to check", because it also flags other things. |
| Assembled song | valid (`validateSong` ok), 102 bars all 4/4, 1590 notes, key D major (2 sharps), tempo 100 |
| Bar count | 102 assembled = 102 printed (the last system has 5 bars, 98 to 102) |
| Cost shown by the CLI | total_cost_usd 4.276 for the whole run (list-price equivalent; this is not a charge). Tokens: 132,248 output, 194,748 cache-write, 530,492 cache-read, 114 plain input. |

## Speed

Each line is one call of about 25,000 input tokens (the picture, the prompt and the Claude Code setup) and 2,000 to 12,000 output tokens. A line took 18 s at the quickest and 134 s at the slowest (page 6, line 1, the line with the big chords and a natural sign). The middle was about 39 s and the average 45 s.

| Page | Lines | Time reading | Notes |
| --- | --- | --- | --- |
| 1 | 5 | 120 s | quick: mostly bass arpeggios and whole rests |
| 2 | 5 | 191 s | includes the 16th-note systems |
| 3 | 5 | 227 s | three bars per system, slurs |
| 4 | 5 | 272 s | one line took 91 s |
| 5 | 5 | 227 s | |
| 6 | 2 | 227 s | line 1 took 134 s; line 2 took 37 s plus a 56 s re-ask |
| Total | 27 | 1264 s | about 3.5 min per page, 47 s per line |

The screen is simply waiting during this time; the app never froze. Reading one page of five systems takes 2 to 4.5 minutes, so a 6-page piece takes about 20 minutes.

## Pages per day on a Pro plan

The CLI result gives dollars (`total_cost_usd`) and token counts for each call, but it does not say how much of the Pro limit was used or how much is left. No limit was hit in this run (no failure of any kind), so nothing was learned about where the limit is. What can be said:

- The whole 6-page piece cost about 4.28 dollars at list price, so about 0.71 dollars per page, or about 0.16 dollars per line. Every reading call uses Opus.
- If the Pro limit is known in dollars of list price (it is not shown anywhere I could see), pages per day = limit divided by 0.71. For example, a plan that allows 20 dollars of list-price use in a window would allow about 28 pages (about 5 pieces like this). This is only the arithmetic, not a measured limit.
- Opus is the expensive choice. Sonnet is about 4 to 5 times cheaper per token and the first call (a Sonnet readiness check) shows it is about 5 times cheaper (0.033 against 0.15 dollars for the first line, though it was a trivial prompt). Whether Sonnet reads as well was not tested.
- To get a real "pages per day" number, Bar's own PC would need to scan until the app reports the plan limit (it already has a message for that), and the number of lines read before that point would be the answer.

## Accuracy

Method: the PDF was drawn to images by `pdftoppm` and compared by eye against the notes in `scan-result.json`, after the app's own `buildDraft` assembled them. The checked parts are below. The rest was checked by pattern, see "Whole piece".

### Per-line results

| Line (bars) | What it is | Notes read | Wrong or missing | Verdict |
| --- | --- | --- | --- | --- |
| 1-1 (1 to 4), the first system | 4 bars of rests (right hand), bass broken chords D A Bm F#m G D G A | 32 | none. All 32 pitches, hands (the right hand is correctly empty, the rests are right) and rhythms (eighths) match. Tempo 100, key D, 4/4 read correctly. | Perfect |
| 2-1 (21 to 24) | right-hand tune with dotted rhythms, bass arpeggios | 55 | none. Slur marks were not turned into ties. | Perfect |
| 2-4 (33 to 36) | eighths and sixteenths, slurs | 64 | Bar 36 right hand has 3 mistakes. (a) The dotted-quarter D5 (beat 3) was missed: Claude thought the slur between C#5 and D5 was a tie, so (b) the C#5 on beat 2.5 was made 2 beats long instead of an eighth, and (c) the last eighth, C#5, was read as F#4 (an octave and more too low). Only the F#4 was marked unsure; (a) and (b) were not marked. Bars 33 to 35 and all bass were right. | 3 wrong or missing out of 64 |
| 2-5 (37 to 39) | sixteenth-note runs, a "f" mark | 66 | none found in the treble (all runs of sixteenths in bars 37 to 39, up to the last two beats of bar 39, match) and none in the bass. The last two beats of bar 39 were not checked closely. | Right as far as checked |
| 6-1 (94 to 97) | big chords with a natural sign, bass | 64 | Bar 97 bass first half: printed D3 A3 D4 F#4, read A3 D4 F#4 A4 (4 notes wrong, shifted up one step in the pattern). Only the first of the four was marked unsure. The treble chords of bars 94 to 97 (including the natural sign on C6) match. | 4 wrong out of 64 |
| 6-2 (98 to 102), the last system | ties, a half-note tie into an arpeggiated final chord, fermatas | 58 | No mistake found. The line first came back with 6 bars; the bar-sum check caught it and the re-ask gave the correct 5. The rolled final chord was read as a plain chord and the ties were joined, which is fine for playing. The 3-note eighth chord on beat 4 of bar 100 and the D4 under the beat-4 chord in bar 99 could not be settled by eye at this size. | No wrong note found |

About 400 notes were compared against the page image. About 8 were wrong or missing (3 in bar 36, 4 in bar 97, plus the length). That is roughly 98 percent of notes right. Of those 8, only 2 were marked unsure, so the "unsure" marks catch only a quarter of the real mistakes in this sample. Also, the app marked as unsure a number of notes that were right (for example the F#4 in bar 61 is a correct optional note), so the marks are a helpful but rough guide.

Types of mistake seen: a slur read as a tie (rhythm and one missing note), a pitch read an octave and a half wrong at the end of a bar (bar 36), and a start-of-pattern shift in a bass bar (bar 97). No hand mix-ups were seen. No wrong rhythm in the many eighth and sixteenth runs that were checked.

### Whole piece

- Bass chords: the known bass of Pachelbel's Canon (D A Bm F#m G D G A) is in the music as D3 A3 D4 F#4 / A2 E3 A3 C#4, then B2 F#3 B3 D4 / F#2 C#3 F#3 A3, then G2 D3 G3 B3 / D2 A2 D3 F#3, then G2 D3 G3 B3 / A2 E3 A3 C#4, repeated. Checking all 100 bars against that four-bar pattern, 97 of 100 match exactly. The three that differ: bar 97 (the real mistake above), bar 61 (same notes; one is only marked unsure) and bar 100 (the last note is tied into the final chord, which is correct). So the left hand is about right everywhere except bar 97.
- Bar sums: the app found no bar that does not add up in any of the 27 lines after the single re-ask. In the assembled song every bar of every hand is filled to 4 beats except bar 101, where the notes are tied from bar 100 and the final chord is held for 6 beats (correct).
- Bar count: 102 bars read, 102 printed. The system start numbers (1, 5, 9 and so on, with three-bar systems on pages 2 to 3 and from 71 and 74) are consistent from 1 to 102.
- Right hand: only the sampled systems were compared closely. The right hand on lines not looked at (for example 3-1 to 5-5) has not been proved right.

## What went wrong, or could be better

1. Slur taken as a tie (bar 36). The prompt tells Claude to tie only same-pitch notes, but here a slur between two different pitches was read as a tie, which lost a note and stretched another one. Worth a stronger line in the prompt, or a bar-sum style check that a "tie" joins notes of the same pitch.
2. The unsure marks miss mistakes. Two of the eight mistakes were marked. The Review screen is the safety net, but it will not point Bar at all the errors, so Bar must also watch the page image beside the notes.
3. Time. About 21 minutes for 6 pages with Opus is slow but works in the background. The screen showed "Claude is ready" and then progress per line; there was no message in my log for each line only because the test read just the first status element.
4. The re-ask worked as designed: the 6 bar answer on the last line was corrected to 5.
5. The Review screen opens with line 1 and shows "15 notes to check" with problem badges on lines 9, 17, 21 and 26.
6. Cost. The run used about 4.3 dollars of list-price tokens; most of each call (25,000 tokens) is Claude Code's own setup, not the picture. This is worth knowing if a plan limit is tight.

## Honest assessment

For a clean digital score like this one the scanner is good. It found every line, read the whole piece with no failed line and no retry, got all 102 bars, the key, the time signature, the tempo, both hands and nearly all pitches and rhythms right. About 98 percent of the notes sampled are right, and 6 of the 7 systems looked at have at most a few mistakes. It does make a small number of real mistakes (a slur taken for a tie, one wrong bass bar) and its "unsure" marks do not catch most of them. So Bar will need the Review screen: he should expect to fix a note or two per page, and should compare each unsure bar and each bar with slurs to the picture. This was a clean digital PDF, which is the easy case; a photo or a scan with bad light would be harder and was not tested here.

Not done: hearing the song back, the Review screen in dark mode, a photo scan, a Sonnet comparison, and finding the Pro limit.

## Files from the run (scratch folder, not in the repo)

Screenshots are in `/tmp/claude-0/-home-user/63ac155c-b783-51fe-8714-2452634af9f8/scratchpad/work/out/` (they may be cleared):

- `06-review-1.png`: the Review screen (Check the notes) for the scanned song, light mode, line 1 with the page picture beside the notes.
- `05-read-done.png`: the reading screen after the run.
- `03-lines-p1.png` to `03-lines-p6.png`: the automatic line split of each page.
- `scan-result.json`, `song.json`, `calls.log`, and one `call-*.json` per Claude call.
