# Phase 3 task 1: Beginner lessons
Goal: four short lessons for a total beginner: (1) middle C, (2) finger numbers, (3) the five-finger position, (4) the two staffs. Each lesson has 3-5 short steps. A step shows a few plain sentences, the keyboard with the key(s) to play lit, and (when the step asks Bar to play) waits for him to play them on the P-121. Lessons are for Bar only, English, plain words (ux-writing), colour never the only signal (use shape/label too), tokens only, hit areas 44 px, both themes, reduced motion respected.

Decisions (lead): lessons are fixed content in code (not Claude-made). Progress (which lessons are done) is kept in the renderer's localStorage under `pianoLearner.lessons.v1` (wrapped in try/catch; the screen works without it); phase 5 can move it into the history database. Routes: `#/lessons` (list) and `#/lessons/<lesson id>` (one lesson). The Library gets a "Beginner lessons" link. Live key presses come from `window.pianoLearner.midi.onEvent` (same as the Review "Play the right key"); never any sound in the renderer; sound is already played by the engine.

## S1 Lesson content and checks (builder) - shared/lessons.ts
Files: `src/shared/lessons.ts`, `src/shared/lessons.test.ts`. Pure TypeScript, no DOM/Node.
- `type LessonStep = { id: string; title: string; text: string[]; show?: { notes: number[]; hand?: 'right'|'left'; fingers?: Record<number, number> }; play?: { kind: 'any-of'|'all-of'|'in-order'; notes: number[] }; staff?: { notes: { pitch: number; hand: 'right'|'left'; start: number; duration: number }[] } }`.
- `type Lesson = { id: string; title: string; summary: string; steps: LessonStep[] }`; `LESSONS: readonly Lesson[]` with ids `middle-c`, `finger-numbers`, `five-finger-position`, `two-staffs`; `lessonById(id)`, `isLessonId(id)`, `nextLessonId(id)`.
- Content (plain words, short sentences): middle C = the C nearest the middle of the keyboard, MIDI 60, found by the group of two black keys, play it with the right thumb; finger numbers 1 thumb to 5 little finger for both hands, play C D E with fingers 1 2 3; five-finger position right hand on C D E F G (60 62 64 65 67) fingers 1-5, then left hand on C3..G3 (48 50 52 53 55) fingers 5-1 (left little finger on C); two staffs: top staff (treble) is usually the right hand, bottom (bass) usually the left, middle C sits between them on a short line.
- `matchPlay(play, pressedInOrder: number[]): { done: boolean; progress: number; total: number }` pure: any-of needs one of the notes, all-of needs each note pressed at least once, in-order needs the notes pressed in that order (a wrong key does not reset all-of/any-of; for in-order a wrong key restarts the sequence, unless it equals the first note).
Tests first: every lesson has >= 3 steps, unique step ids, notes in 21..108, fingers 1..5, `matchPlay` cases (in-order with a wrong key, all-of out of order, repeated notes), lesson ids are unique and `isLessonId` rejects other strings.
Acceptance: `npx vitest run src/shared/lessons.test.ts` passes; typecheck/lint clean.

## S2 Progress and routes (builder)
Files: `src/renderer/src/lessons/progress.ts` + test, `src/renderer/src/routes.ts` + `routes.test.ts`, `src/renderer/src/App.tsx` (render placeholder components `Lessons` and `Lesson` imported from `./screens/Lessons` and `./screens/Lesson`; create each as a minimal screen that shows its `<h1>` and a "Back to your songs" link - S3 fills them in).
- `progress.ts`: `readDone(): Set<string>`, `markDone(id)`, `clearDone()`; localStorage wrapped in try/catch; only known lesson ids are kept; a corrupt value reads as empty.
- routes: `'lessons'` and `'lesson'` screens; `lessonIdFor(hash)`; names "Beginner lessons" and "Lesson"; unknown lesson id -> 'not-found'.
Tests first. Acceptance: tests pass.

## S3 Lesson screens (builder-plus, hard: live MIDI)
Files: `src/renderer/src/screens/Lessons.tsx/.module.css`, `Lesson.tsx/.module.css`, `Lesson.test.tsx`, `src/renderer/src/lessons/MiniStaff.tsx` (+css), `useKeysPlayed` hook in `src/renderer/src/lessons/`.
- Lessons list: the four lessons as rows with title, summary, "Done" label (text + check shape) and "Start"/"Do again"; first not-done lesson is the filled button.
- Lesson screen: heading, step counter "Step 2 of 4", the step's text, the Keyboard (`Keyboard` from `../keyboard/Keyboard`) with `show.notes` lit in the hand colour and Bar's presses on top (use `mergeLit`/`applyEvents` like Play), finger numbers as a text list under the keyboard ("Thumb (1) on C", ...), MiniStaff when the step has `staff`, and "Back"/"Next" buttons. A step with `play` shows "Play it on your piano" and a status ("1 of 3 played") that announces politely (role=status); Next is available when `matchPlay` is done (a "Skip this step" outline button is shown on play steps that are not done yet (other steps have Next at once), so a missing piano never blocks him). No piano connected: a plain line "Connect your piano to try this. You can skip the step."
- Finishing the last step marks the lesson done (progress.ts), shows "Lesson done" and links "Next lesson" / "All lessons".
- MiniStaff: draws `staff.notes` using the existing `songToMusicXml` and OpenSheetMusicDisplay (dynamic import like LineStaff), tokens for ink, role="img" with an aria-label that spells the notes in words; failure shows plain text.
- Subscribes to MIDI once with a ref (`window.pianoLearner.midi.onEvent`), cleans up on leave. Never plays sound.
Tests first: step flow with a fake midi (in-order, wrong key, skip), Next disabled until done, done saved, focus moves to the step heading on step change.
Acceptance: unit tests pass; e2e (S4) passes; screenshots viewed.

## S4 Library link, e2e and screenshots (builder)
Files: `src/renderer/src/screens/Library.tsx` (+css if needed), `e2e/app.spec.ts`, `scripts/screens.config.ts` (add `lessons`, `lesson` routes).
- Library: a "Beginner lessons" link (outline button) near "Import file"/"Scan sheet music"; for a new user with an empty library it is shown prominently in the empty message.
- e2e: open lessons from the library, open Middle C, step through using Skip, mark done, "Done" shows in the list; 44 px hit areas; LESSON_SHOTS screenshots light and dark.
Acceptance: e2e passes (Sound screen e2e fails in this container: known).

Order: S1 and S2 in parallel, then S3, then S4. Each step is verified by the verifier before commit.
