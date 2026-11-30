// The rules of the Play controls, as plain functions so they can be tested.
import { noteName } from '../../../shared/review'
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
  else if (activity === 'watch') status = 'Playing without sound.'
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

export function stepUpText(percent: number): string {
  return `Nice run. Next time: ${percent}%.`
}
