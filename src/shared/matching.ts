// Live note matching: compares the keys Bar plays with the notes of the song.
// Pure TypeScript. No DOM, no Node. Times are song seconds (lead-in is negative time).

import type { Song } from './song/types'
import type { TimedNotes } from './timedNotes'

export interface MatchNote {
  id: string
  pitch: number
  startS: number
  durationS: number
  hand: 'right' | 'left'
}

export type Timing = 'on-time' | 'early' | 'late'

export interface NoteResult {
  id: string
  status: 'waiting' | 'hit' | 'missed'
  timing?: Timing
  deltaS?: number
}

export interface WrongPress {
  pitch: number
  atS: number
}

export type PressResult =
  | { kind: 'hit'; id: string; timing: Timing; deltaS: number }
  | { kind: 'wrong' }

export interface MatchSummary {
  total: number
  hit: number
  onTime: number
  early: number
  late: number
  missed: number
  wrong: number
  waiting: number
}

export interface MatcherOptions {
  /** |delta| up to this is "on time". Default 0.12 s. */
  onTimeS?: number
  /** A press matches the earliest unmatched note of its pitch whose start is within this of the press. Default 0.30 s. */
  windowS?: number
}

export interface Matcher {
  /** A key went down. delta = atS - note start (negative means early). */
  press(pitch: number, atS: number): PressResult
  /** The clock is at nowS. Returns the ids of notes that just became missed. */
  tick(nowS: number): string[]
  /** Learn: a key that is not the one the song waits for. Counted as wrong; no note is looked at. */
  markWrong(pitch: number, atS: number): void
  results(): readonly NoteResult[]
  wrongPresses(): readonly WrongPress[]
  summary(): MatchSummary
  reset(): void
}

/** |delta| up to this many seconds counts as on time. */
export const DEFAULT_ON_TIME_S = 0.12
/** A press matches a note up to this many seconds early or late. */
export const DEFAULT_WINDOW_S = 0.3
/** The smallest hit window, whatever the tempo. */
const MIN_WINDOW_S = 0.1

/**
 * The hit window for a song whose beat lasts `secondsPerBeat` (at the speed Bar plays): half a beat, never more than
 * DEFAULT_WINDOW_S and never under 0.1 s. No beat, or one that is not a positive finite number, gives DEFAULT_WINDOW_S.
 */
export function hitWindowS(secondsPerBeat?: number): number {
  if (secondsPerBeat === undefined || !Number.isFinite(secondsPerBeat) || secondsPerBeat <= 0) return DEFAULT_WINDOW_S
  return Math.max(MIN_WINDOW_S, Math.min(DEFAULT_WINDOW_S, secondsPerBeat / 2))
}

// Absorbs floating point noise, so a press at exactly +0.30 s still counts.
const EPS = 1e-9

interface Entry {
  id: string
  pitch: number
  startS: number
  status: 'waiting' | 'hit' | 'missed'
  timing?: Timing
  deltaS?: number
}

function validPitch(pitch: number): boolean {
  return Number.isInteger(pitch) && pitch >= 21 && pitch <= 108
}

// Notes with a broken time or a pitch off the 88 keys are left out.
function isUsable(x: MatchNote): boolean {
  return validPitch(x.pitch) && Number.isFinite(x.startS) && Number.isFinite(x.durationS)
}

export function createMatcher(notes: readonly MatchNote[], opts: MatcherOptions = {}): Matcher {
  const onTimeS = opts.onTimeS ?? DEFAULT_ON_TIME_S
  const windowS = opts.windowS ?? DEFAULT_WINDOW_S

  // Entries in the order given (this is the order of results()).
  const entries: Entry[] = notes.filter(isUsable).map((x) => ({
    id: x.id,
    pitch: x.pitch,
    startS: x.startS,
    status: 'waiting'
  }))

  // Sorted by start (stable, so equal starts keep the given order).
  const byStart: Entry[] = entries.slice().sort((a, b) => a.startS - b.startS)
  const byPitch = new Map<number, Entry[]>()
  for (const e of byStart) {
    const list = byPitch.get(e.pitch)
    if (list) list.push(e)
    else byPitch.set(e.pitch, [e])
  }

  let missedCursor = 0
  let wrong: WrongPress[] = []
  let counts = { onTime: 0, early: 0, late: 0, missed: 0 }

  // First index in list whose startS >= value.
  function lowerBound(list: Entry[], value: number): number {
    let lo = 0
    let hi = list.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (list[mid].startS < value) lo = mid + 1
      else hi = mid
    }
    return lo
  }

  function press(pitch: number, atS: number): PressResult {
    // Garbage in: answer wrong, but do not count it as one of Bar's wrong keys.
    if (!validPitch(pitch) || !Number.isFinite(atS)) return { kind: 'wrong' }
    const list = byPitch.get(pitch)
    // The earliest unmatched note of this pitch inside the window. The list is sorted by start, so the first one found wins.
    let best: Entry | undefined
    if (list) {
      for (let i = lowerBound(list, atS - windowS - EPS); i < list.length; i++) {
        const e = list[i]
        if (e.startS > atS + windowS + EPS) break
        if (e.status === 'waiting') {
          best = e
          break
        }
      }
    }
    if (!best) {
      wrong.push({ pitch, atS })
      return { kind: 'wrong' }
    }
    const deltaS = atS - best.startS
    const timing: Timing = Math.abs(deltaS) <= onTimeS + EPS ? 'on-time' : deltaS < 0 ? 'early' : 'late'
    best.status = 'hit'
    best.timing = timing
    best.deltaS = deltaS
    if (timing === 'on-time') counts.onTime++
    else if (timing === 'early') counts.early++
    else counts.late++
    return { kind: 'hit', id: best.id, timing, deltaS }
  }

  function markWrong(pitch: number, atS: number): void {
    if (!validPitch(pitch) || !Number.isFinite(atS)) return
    wrong.push({ pitch, atS })
  }

  function tick(nowS: number): string[] {
    const newlyMissed: string[] = []
    if (!Number.isFinite(nowS)) return newlyMissed
    while (missedCursor < byStart.length && byStart[missedCursor].startS + windowS + EPS < nowS) {
      const e = byStart[missedCursor++]
      if (e.status === 'waiting') {
        e.status = 'missed'
        counts.missed++
        newlyMissed.push(e.id)
      }
    }
    return newlyMissed
  }

  function results(): readonly NoteResult[] {
    return entries.map((e) => {
      const r: NoteResult = { id: e.id, status: e.status }
      if (e.timing !== undefined) r.timing = e.timing
      if (e.deltaS !== undefined) r.deltaS = e.deltaS
      return r
    })
  }

  function summary(): MatchSummary {
    const hit = counts.onTime + counts.early + counts.late
    return {
      total: entries.length,
      hit,
      onTime: counts.onTime,
      early: counts.early,
      late: counts.late,
      missed: counts.missed,
      wrong: wrong.length,
      waiting: entries.length - hit - counts.missed
    }
  }

  function reset(): void {
    for (const e of entries) {
      e.status = 'waiting'
      delete e.timing
      delete e.deltaS
    }
    missedCursor = 0
    wrong = []
    counts = { onTime: 0, early: 0, late: 0, missed: 0 }
  }

  return { press, tick, markWrong, results, wrongPresses: () => wrong.map((w) => ({ ...w })), summary, reset }
}

/** Builds the matcher's notes from a song and its notes in seconds (same order as `timed`). */
export function matchNotesFor(_song: Song, timed: TimedNotes): MatchNote[] {
  return timed.notes.map((t) => ({
    id: t.id,
    pitch: t.pitch,
    startS: t.startS,
    durationS: t.endS - t.startS,
    hand: t.hand
  }))
}
