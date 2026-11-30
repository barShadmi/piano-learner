// The rules of the Play controls, as plain functions so they can be tested.
import { noteName } from '../../../shared/review'
import type { LoopSetting } from '../../../shared/loop'
import { stepUpAfterRun, type RunSummary } from '../../../shared/tempo'

/** What the song is doing now. */
export type Activity = 'idle' | 'starting' | 'listen' | 'watch' | 'learn' | 'paused' | 'finished'

/**
 * Where Watch and Learn begin: the first note Bar must play, minus the lead-in, so a silent opening of the
 * other hand is skipped. `fallback` is used when there are no such notes.
 */
export function practiceStartS(notes: readonly { startS: number }[], leadInS: number, fallback: number): number {
  if (notes.length === 0) return fallback
  return Math.min(...notes.map((n) => n.startS)) - leadInS
}

/** A loop pass starts this long before its first bar, so the notes of the bar fall in. */
export const LOOP_LEAD_S = 1

/**
 * Where a pass of the loop begins on the clock. A section that starts with the song uses the normal lead-in
 * before its first practised note (`notes` are the section's notes, `fallbackS` is used when there are none).
 * Any other section begins LOOP_LEAD_S before its first bar.
 */
export function loopLeadStartS(sectionStartS: number, notes: readonly { startS: number }[], leadInS: number, fallbackS: number): number {
  if (sectionStartS <= 1e-6) return practiceStartS(notes, leadInS, fallbackS)
  return sectionStartS - LOOP_LEAD_S
}

function barsText(loop: LoopSetting): string {
  return loop.fromBar === loop.toBar ? `bar ${loop.fromBar}` : `bars ${loop.fromBar} to ${loop.toBar}`
}

/** The short text of the Loop button: "Loop: off", "Loop: 5–8" (an en dash) or "Loop: 3". */
export function loopLabel(loop: LoopSetting): string {
  if (!loop.on) return 'Loop: off'
  return loop.fromBar === loop.toBar ? `Loop: ${loop.fromBar}` : `Loop: ${loop.fromBar}–${loop.toBar}`
}

/** The spoken name of the Loop button. It starts with the visible text: "Loop: off" or "Loop: 5–8 (bars 5 to 8)". */
export function loopAriaLabel(loop: LoopSetting): string {
  return loop.on ? `${loopLabel(loop)} (${barsText(loop)})` : 'Loop: off'
}

/** The text in the legend while the loop is on. */
export function loopLegend(loop: LoopSetting): string {
  return `Looping ${barsText(loop)}`
}

export type EngineStart = { kind: 'wait'; waitMs: number } | { kind: 'now'; fromMs: number }

// Where the engine song starts, given the clock position in seconds.
// Before 0 (the lead-in) the engine waits for the rest of the lead-in.
// `speed` is the tempo as a fraction: real time is song time divided by it, for the wait and for the engine position.
export function engineStart(clockS: number, speed: number = 1): EngineStart {
  if (clockS < 0) return { kind: 'wait', waitMs: (-clockS * 1000) / speed }
  return { kind: 'now', fromMs: (clockS * 1000) / speed }
}

// When the lead-in timer fires, the clock is a few ms past 0 (timers are late).
// Sending that would skip the notes at 0 ms, so the clock goes back to exactly 0 and the engine starts at 0.
export function leadInEnd(): { seekS: number; fromMs: number } {
  return { seekS: 0, fromMs: 0 }
}

/** What the main process says when the engine is not on. Also shown at once when Listen finds the sound off. */
export const SOUND_OFF = 'Sound is off. Press Open Sound to turn it on.'

/** Whether the engine is running and can play the song. Only phase 'on' counts. */
export function soundIsRunning(state: { phase: 'starting' | 'on' | 'off' | 'failed' }): boolean {
  return state.phase === 'on'
}

export type Mode = 'listen' | 'watch' | 'learn'

export interface PlayView {
  status: string
  listenPressed: boolean
  watchPressed: boolean
  learnPressed: boolean
  pauseDisabled: boolean
  /** The classes of the two mode buttons: the mode that runs (or is paused) is the primary one. */
  listenClass: string
  watchClass: string
  learnClass: string
  /** True when the status is the engine's reason, so the Sound link is shown. */
  soundLink: boolean
}

// `mode` is the mode that ran last; it only matters while paused.
export function playView(state: { activity: Activity; reason?: string; mode?: Mode }): PlayView {
  const { activity, reason, mode } = state
  const playing = activity === 'listen' || activity === 'watch' || activity === 'learn'
  let status = ''
  if (reason !== undefined) status = reason
  else if (activity === 'starting') status = 'Starting the sound…'
  else if (activity === 'listen') status = 'Playing with sound.'
  else if (activity === 'watch') status = 'You play along. The song is silent.'
  else if (activity === 'learn') status = 'Playing: it waits for you.'
  else if (activity === 'paused') status = 'Paused.'
  else if (activity === 'finished') status = 'Song finished. Press Listen to hear it again.'
  const listenPressed = activity === 'listen' || activity === 'starting' || (activity === 'paused' && mode === 'listen')
  const watchPressed = activity === 'watch' || (activity === 'paused' && mode === 'watch')
  const learnPressed = activity === 'learn' || (activity === 'paused' && mode === 'learn')
  const anyPressed = listenPressed || watchPressed || learnPressed
  return {
    status,
    listenPressed,
    watchPressed,
    learnPressed,
    listenClass: listenPressed || !anyPressed ? 'button' : 'button button-secondary',
    watchClass: watchPressed ? 'button' : 'button button-secondary',
    learnClass: learnPressed ? 'button' : 'button button-secondary',
    pauseDisabled: !playing,
    soundLink: reason !== undefined
  }
}

// "Waiting for you: D3 and F#3." Empty when there is nothing to wait for.
export function waitingText(pitches: readonly number[]): string {
  if (pitches.length === 0) return ''
  const names = pitches.map((p) => noteName(p))
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
  return `Waiting for you: ${list}.`
}

// The tempo for the next run after a run reached the end, or undefined to leave it. Only Watch and Learn step up,
// and never when Bar changed the tempo himself during the run.
export function nextTempoAfterRun(run: {
  percent: number
  auto: boolean
  changedByHand: boolean
  mode: Mode | undefined
  summary: RunSummary
}): number | undefined {
  if (run.mode !== 'watch' && run.mode !== 'learn') return undefined
  if (run.changedByHand) return undefined
  return stepUpAfterRun(run.percent, run.summary, run.auto)
}

export function stepUpText(percent: number, unit: 'run' | 'pass' = 'run'): string {
  return `Nice ${unit === 'pass' ? 'round' : 'run'}. Next time: ${percent}% speed.`
}

/** The one-liner for a song that has no saved setting and has not run yet. It takes the status line, so no room is added. */
export const FIRST_TIME_LINE = 'New? Choose Hands: Right, then press Learn.'

/** Shown while the song has no saved tempo or hands setting and Bar has not started a run yet. */
export function firstTimeShown(state: { savedSetting: boolean; started: boolean }): boolean {
  return !state.savedSetting && !state.started
}

/** What Learn and Play along say when no piano is connected. Nothing starts in that case. */
export function noPianoText(mode: 'watch' | 'learn'): string {
  return `Connect your piano and switch it on, then press ${mode === 'learn' ? 'Learn' : 'Play along'}.`
}

/** True when Bar pressed at least one key in a run (a right key or a wrong one). A run with none is never saved. */
export function keysPressed(summary: { hit: number; wrong: number }): boolean {
  return summary.hit > 0 || summary.wrong > 0
}
