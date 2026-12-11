// The rules of the Play controls, as plain functions so they can be tested.
import { noteName, spokenNoteName } from '../../../shared/noteName'
import type { HandChoice } from '../../../shared/hands'
import type { LoopSetting } from '../../../shared/loop'
import type { Mode } from '../../../shared/practice'
import type { Finger, Hand } from '../../../shared/song'
import type { NoteTiming } from '../../../shared/timedNotes'

/** What the song is doing now. */
export type Activity = 'idle' | 'starting' | 'listen' | 'watch' | 'learn' | 'paused' | 'finished'

function barsText(loop: LoopSetting): string {
  return loop.fromBar === loop.toBar ? `bar ${loop.fromBar}` : `bars ${loop.fromBar} to ${loop.toBar}`
}

/** The text of the Hands button and its chip: "Hands: Both", "Hands: Right" or "Hands: Left". */
export function handsChipLabel(choice: HandChoice): string {
  return `Hands: ${choice === 'both' ? 'Both' : choice === 'right' ? 'Right' : 'Left'}`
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

// When the lead-in timer fires, the clock is a few ms past 0 (timers are late).
// Sending that would skip the notes at 0 ms, so the clock goes back to exactly 0 and the engine starts at 0.
export function leadInEnd(): { seekS: number; fromMs: number } {
  return { seekS: 0, fromMs: 0 }
}

/** What the main process says when the engine is not on. Also shown at once when Listen finds the sound off. */
export const SOUND_OFF = 'Sound is off. Press Open Sound & Delay to turn it on.'

/** Whether the engine is running and can play the song. Only phase 'on' counts. */
export function soundIsRunning(state: { phase: 'starting' | 'on' | 'off' | 'failed' }): boolean {
  return state.phase === 'on'
}

/** The finish line of a Listen run that was not heard (the sound was off or the engine refused the song). Says what to do: nothing was heard, so not "again". */
export const SILENT_END_LINE = 'Song finished with no sound. Press Open Sound & Delay, then Listen.'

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
  /** True when the status is the engine's reason or the sound-off finish line, so the Sound link is shown. */
  soundLink: boolean
}

// `mode` is the mode that ran last; it matters while paused and after the song has finished (that button stays lit).
// `silentEnd` is true when the last Listen run had no sound: its finish line then says the sound was off.
// `otherHandPlays` is true when the app plays the other hand as a backing (Play along then is not silent).
export function playView(state: { activity: Activity; reason?: string; mode?: Mode; silentEnd?: boolean; otherHandPlays?: boolean }): PlayView {
  const { activity, reason, mode, silentEnd, otherHandPlays } = state
  const playing = activity === 'listen' || activity === 'watch' || activity === 'learn'
  const silentFinish = reason === undefined && activity === 'finished' && mode === 'listen' && silentEnd === true
  let status = ''
  if (reason !== undefined) status = reason
  else if (activity === 'starting') status = 'Starting the sound…'
  else if (activity === 'listen') status = 'Playing with sound.'
  else if (activity === 'watch') status = otherHandPlays === true ? 'You play along. The other hand plays for you.' : 'You play along. The song is silent.'
  else if (activity === 'learn') status = 'Learn: the song waits for you.'
  else if (activity === 'paused') status = 'Paused.'
  else if (activity === 'finished') status = silentFinish ? SILENT_END_LINE : 'Song finished. Press Listen to hear it again.'
  const listenPressed = activity === 'listen' || activity === 'starting' || ((activity === 'paused' || activity === 'finished') && mode === 'listen')
  const watchPressed = activity === 'watch' || ((activity === 'paused' || activity === 'finished') && mode === 'watch')
  const learnPressed = activity === 'learn' || ((activity === 'paused' || activity === 'finished') && mode === 'learn')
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
    soundLink: reason !== undefined || silentFinish
  }
}

// The note of a pitch that starts nearest to the time the song waits at.
function nearestNote(pitch: number, notes: readonly NoteTiming[], atS: number): NoteTiming | undefined {
  let best: NoteTiming | undefined
  for (const n of notes) {
    if (n.pitch === pitch && (best === undefined || Math.abs(n.startS - atS) < Math.abs(best.startS - atS))) best = n
  }
  return best
}

/**
 * The keys Learn waits for, as the keyboard wants them: hand colour and finger number per key. The sheet layouts have no
 * falling notes to light these keys, so Play builds them from here. A key the song has no note for is left out.
 */
export function waitedKeys(
  pitches: readonly number[],
  notes: readonly NoteTiming[],
  atS: number
): { lit: Map<number, Hand>; fingers: Map<number, Finger> } {
  const lit = new Map<number, Hand>()
  const fingers = new Map<number, Finger>()
  for (const p of pitches) {
    const n = nearestNote(p, notes, atS)
    if (n === undefined) continue
    lit.set(p, n.hand)
    if (n.finger !== undefined) fingers.set(p, n.finger)
  }
  return { lit, fingers }
}

/** A key in the waiting line: "F♯5 (right hand, finger 3)" alone, "D3 (L5)" in a chord, or just the name when the song has no such note. */
function waitingKey(pitch: number, notes: readonly NoteTiming[], atS: number, short: boolean, spoken: boolean): string {
  const best = nearestNote(pitch, notes, atS)
  const name = spoken ? spokenNoteName(pitch) : noteName(pitch)
  if (best === undefined) return name
  if (short) return best.finger === undefined ? `${name} (${best.hand === 'left' ? 'L' : 'R'})` : `${name} (${best.hand === 'left' ? 'L' : 'R'}${best.finger})`
  return best.finger === undefined ? `${name} (${best.hand} hand)` : `${name} (${best.hand} hand, finger ${best.finger})`
}

// "Waiting for you: F♯5 (right hand, finger 3)." or "Waiting for you: D3 (L5) and F♯3 (L3)." for a chord.
// `notes` are the song's notes with fingers; the note of each key nearest to `atS` (where the song waits) gives its hand and finger.
// Empty when there is nothing to wait for.
// `spoken` is the form for a screen reader: sharps spelled out and the hand in words, also in a chord.
export function waitingText(pitches: readonly number[], notes: readonly NoteTiming[] = [], atS = 0, spoken = false): string {
  if (pitches.length === 0) return ''
  const names = pitches.map((p) => waitingKey(p, notes, atS, pitches.length > 1 && !spoken, spoken))
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
  return `Waiting for you: ${list}.`
}

/** Said after Restart song stopped a Play along or Learn run part-way. */
export const NOT_SAVED_LINE = 'This run was not finished, so it is not saved.'

/** The status line when a right key came before its note reached the keys. */
export const EARLY_LINE = 'A bit early: wait until the note reaches the keys.'

/** The one-liner for a song that has no saved setting and has not run yet. It takes the status line, so no room is added. */
export const FIRST_TIME_LINE = 'New? Choose Hands: Right, then press Learn.'

/** The one line of advice for a song read from a video: it can have small slips, so the first try is slow and with one hand. */
export function videoAdvice(percent: number): string {
  const start = 'New song from a video: choose Hands: Right, then press Learn.'
  return percent <= 60 ? `${start} It starts slow, at ${percent}%.` : `${start} The speed is ${percent}%. Try 60% or less first.`
}

/** Shown while the song has no saved tempo or hands setting and Bar has not started a run yet. */
export function firstTimeShown(state: { savedSetting: boolean; started: boolean }): boolean {
  return !state.savedSetting && !state.started
}

/** What Learn and Play along say when no piano is connected. Nothing starts in that case. */
export function noPianoText(mode: 'watch' | 'learn'): string {
  return `Connect your piano and switch it on, then press ${mode === 'learn' ? 'Learn' : 'Play along'}.`
}

/** The finish line of a Play along or Learn run in which no key was pressed. Such a run has no score. */
export const NO_KEYS_LINE = 'No keys were played. Try Learn: it waits for you. If you were playing, check Sound & Delay.'

/** True when Bar pressed at least one key in a run (a right key or a wrong one). A run with none is never saved. */
export function keysPressed(summary: { hit: number; wrong: number }): boolean {
  return summary.hit > 0 || summary.wrong > 0
}
