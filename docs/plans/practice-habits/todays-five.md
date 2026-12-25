# Today's 5 minutes, with a gentle count of practice days

## What Bar gets
A card at the top of the Library ("Today's 5 minutes") with up to three small steps, each a button that opens the right screen:
1. **Warm up** (about 1 min): a sight-reading line at his level (opens Sight-reading).
2. **Work on a song** (about 3 min): the song he struggled with most lately (lowest best "notes right" in a Play along or Learn run in the last 14 days, and under 90%); if none struggled, the song he played most recently; if no runs yet, this step is left out.
3. **A lesson** (about 1 min): the next beginner lesson not yet done; left out when all are done.
Each step shows a tick once done today. When all shown steps are ticked the card says "That's today's 5 minutes. Nice." and nothing more is asked of him.

The card also shows "Practice days: N this week" and a quiet line with the run of practice days. Rules (kind, never guilt): a day counts when he did anything (a scored run, a finished lesson, a sight-reading line). One rest day in any 7 never breaks the run, so a gap of one day keeps it; the card never says "you missed", never warns about losing the run, never nags and shows no popups or sounds. Its name is "Practice days", never "streak" (the speed step-up "clean runs" count already uses that word).

## Design
- Pure `src/shared/dailyPlan.ts`:
  - `practiceRun(days: readonly string[], today: string): { current: number; thisWeek: number }` days are local YYYY-MM-DD strings; current = length of the run of practice days ending today or yesterday, where a single missing day between two practice days is allowed (one rest day in any 7: track "rests used in the last 7 days" so two rest days within 7 break it); thisWeek = distinct practice days in the last 7 days including today.
  - `todaysSteps(input: { rows: ProgressRow-like[]; today: string; sightLevel: number; lessonsDone: ReadonlySet<string>; songTitles: Map<string,string>; practicedToday: { sight: boolean; lesson: boolean; songId: string | undefined } }): Step[]` where Step = { id: 'warm-up'|'song'|'lesson'; title; detail; minutes; href; done }.
- Small `practiceLog` (`src/shared/practiceLog.ts`, key `pianoLearner.practiceLog`, damaged = empty): `{ days: Record<day, { sight?: number; lesson?: number }> }`, capped to the last 120 days; `mark(storage, day, 'sight'|'lesson')`. Called when a sight-reading line is finished (SightReading.tsx, when it saves) and when a lesson is marked done (lessons/progress.ts markDone caller in Lesson.tsx). Runs come from `window.pianoLearner.history.progress(offsetMinutes, timeZone)` (see the Progress screen for how it is called and what the rows hold).
- Renderer: `DailyCard.tsx` on the Library screen (above the song table, inside the Shell like the rest; look at Library.tsx and Progress.tsx for how it loads history). It loads once on open, shows nothing while loading (no flash), and nothing at all if the history is unavailable. Tokens only, 44 px hit areas, focus rings, light and dark, motion respects reduced motion (follow the other cards).

## Steps
A. Pure modules + tests (dailyPlan, practiceLog). Test the rest-day rule hard: [consecutive], [one gap], [two gaps in 7], [none today but yesterday], empty, a future day string, bad strings.
B. Wire marks (sight-reading finish, lesson done) + DailyCard on Library + tests (card shows steps, ticks after a run today, hidden with no history, calm copy, no streak word, no loss warnings).
