// The pure practice rules: where a run begins, where the engine starts, when the tempo steps up.
// No React and no renderer imports, so they can be tested alone.
import { filterNotes, type HandChoice } from './hands'
import { inSection, loopSpan, type LoopSetting } from './loop'
import { DEFAULT_WINDOW_S, hitWindowS, type MatchNote } from './matching'
import { stepUpAfterRun, type RunSummary } from './tempo'
import { WAIT_KEEP_S } from './waitForKey'

/**
 * The hit window for a song at this written tempo (bpm). The matcher measures song seconds, so the beat is 60 / bpm
 * whatever speed Bar plays at (the clock already slows the song down). No tempo gives DEFAULT_WINDOW_S.
 */
export function songWindowS(bpm: number | undefined): number {
  return hitWindowS(bpm !== undefined && bpm > 0 ? 60 / bpm : undefined)
}

/**
 * How far Learn moves the matcher's time on when both restart. The matcher keeps notes up to `windowS` before the time it
 * is given, the waiter WAIT_KEEP_S; moving the matcher on by the difference makes both start from the same note, so none
 * shows Missed.
 */
export function learnRestartOffsetS(windowS: number): number {
  return windowS - WAIT_KEEP_S
}

export type Mode = 'listen' | 'watch' | 'learn'

/**
 * Where Watch and Learn begin: the first note Bar must play, minus the lead-in, so a silent opening of the
 * other hand is skipped. `fallback` is used when there are no such notes.
 */
export function practiceStartS(notes: readonly { startS: number }[], leadInS: number, fallback: number): number {
  if (notes.length === 0) return fallback
  return Math.min(...notes.map((n) => n.startS)) - leadInS
}

/**
 * Learn: a key pressed before the first waited note of the chosen hand, more than the hit window ahead of it, is in the
 * lead-in. Nothing is asked of Bar yet, so such a key is not a wrong key and is filed under no bar.
 */
export function isLeadInKey(steps: readonly { startS: number }[], atS: number, windowS: number = DEFAULT_WINDOW_S): boolean {
  return steps.length > 0 && atS < steps[0].startS - windowS - 1e-9
}

/** A loop round starts this long before its first bar, so the notes of the bar fall in. */
export const LOOP_LEAD_S = 1

/**
 * Where a round of the loop begins on the clock. A section that starts with the song uses the normal lead-in
 * before its first practised note (`notes` are the section's notes, `fallbackS` is used when there are none).
 * Any other section begins LOOP_LEAD_S before its first bar.
 */
export function loopLeadStartS(sectionStartS: number, notes: readonly { startS: number }[], leadInS: number, fallbackS: number): number {
  if (sectionStartS <= 1e-6) return practiceStartS(notes, leadInS, fallbackS)
  return sectionStartS - LOOP_LEAD_S
}

export type EngineStart = { kind: 'wait'; waitMs: number } | { kind: 'now'; fromMs: number }

// Where the engine song starts, given the clock position in seconds.
// Before 0 (the lead-in) the engine waits for the rest of the lead-in.
// `speed` is the tempo as a fraction: real time is song time divided by it, for the wait and for the engine position.
export function engineStart(clockS: number, speed: number = 1): EngineStart {
  if (clockS < 0) return { kind: 'wait', waitMs: (-clockS * 1000) / speed }
  return { kind: 'now', fromMs: (clockS * 1000) / speed }
}

// The tempo for the next run after a run reached the end, or undefined to leave it. Only Watch and Learn step up,
// and never when Bar changed the tempo himself during the run.
export function nextTempoAfterRun(run: {
  percent: number
  auto: boolean
  changedByHand: boolean
  mode: Mode | undefined
  summary: RunSummary
  /** Clean rounds in a row including this one. */
  streak: number
}): number | undefined {
  if (run.mode !== 'watch' && run.mode !== 'learn') return undefined
  if (run.changedByHand) return undefined
  return stepUpAfterRun(run.percent, run.summary, run.auto, run.mode, run.streak)
}

/** The note after the first of two clean rounds. */
export function onceMoreText(percent: number, unit: 'run' | 'round' = 'run'): string {
  return `Clean ${unit}. One more clean ${unit} at ${percent}% speed, then it goes faster.`
}

export function stepUpText(percent: number, unit: 'run' | 'round' = 'run'): string {
  // A loop round starts the next one at once, so it is "Now"; a finished run is "Next time".
  return unit === 'round' ? `Two clean rounds. Speed is now ${percent}%.` : `Two clean runs. Speed is now ${percent}%.`
}

/**
 * What the end of a run or round decided about the tempo, as one typed value (undefined: nothing to say). It is made in
 * one place (settleTempo in useLoopRounds), kept in the run's result (RunResult.stepNote) and read by the status note, the
 * next step and the finish message, so they never disagree.
 * `once-more`: the first of two clean rounds. `stepped-up`: the tempo was stepped up to `percent`.
 */
export type StepNote = { kind: 'once-more' | 'stepped-up'; percent: number; unit: 'run' | 'round' }

/** The words of a step note. */
export function stepNoteText(note: StepNote): string {
  return note.kind === 'once-more' ? onceMoreText(note.percent, note.unit) : stepUpText(note.percent, note.unit)
}

/**
 * One hand practised: the key belongs to the other hand only when the other hand has a note of this pitch
 * within the matcher window of the press and the practised hand has none. Such a key is not asked of Bar,
 * so it is neither a hit nor a wrong key. `practisedNotes` and `others` are the two hands' notes.
 */
export function isOtherHandKey(
  practisedNotes: readonly MatchNote[],
  others: readonly MatchNote[],
  pitch: number,
  atS: number,
  windowS: number = DEFAULT_WINDOW_S
): boolean {
  const near = (n: MatchNote): boolean => n.pitch === pitch && Math.abs(n.startS - atS) <= windowS + 1e-9
  return others.some(near) && !practisedNotes.some(near)
}

/**
 * Where Watch and Learn begin for a hands choice and a loop: the first note Bar must play minus the lead-in (with both
 * hands this is the first note), or one second before the section. `fallbackS` is used when there are no such notes.
 */
export function beginPointS(
  allNotes: readonly MatchNote[],
  choice: HandChoice,
  loop: LoopSetting,
  measureStartsS: readonly number[],
  songEndS: number,
  leadInS: number,
  fallbackS: number
): number {
  const hand = filterNotes(allNotes, choice)
  if (!loop.on) return practiceStartS(hand, leadInS, fallbackS)
  const section = loopSpan(loop, measureStartsS, songEndS)
  return loopLeadStartS(section.startS, inSection(hand, section), leadInS, fallbackS)
}
