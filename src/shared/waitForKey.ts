// Wait-for-key: splits a song into steps (a note, or a chord) and keeps track of the keys Bar has
// pressed for the step the song is holding at. Pure TypeScript. No DOM, no Node.
// Times are song seconds, the same as the matcher in ./matching.

import { DEFAULT_WINDOW_S, type MatchNote } from './matching'

export interface Step {
  startS: number
  pitches: readonly number[]
}

export interface Waiter {
  /** Changes the early allowance (a tempo change moves the hit window) without losing the place. */
  setEarlyS(seconds: number): void
  /** Starts again from the first step at or after fromS (minus 0.05 s). Nothing is pressed. */
  reset(fromS: number): void
  /**
   * The song clock is at nowS and these keys are down. Returns the start time to hold at, or
   * undefined when the song may go on.
   */
  holdAt(nowS: number, down: ReadonlySet<number>): number | undefined
  /**
   * A key went down at song time atS (default: the time of the last holdAt). It counts for the current step
   * from DEFAULT_WINDOW_S (0.3 s) before the step start on, so a tap a little early lets the song pass without stopping.
   * Returns true when this press completed a step.
   */
  press(pitch: number, atS?: number): boolean
  /** The pitch belongs to the current step (also after it was pressed). Such a key is never a wrong key. */
  expects(pitch: number): boolean
  /** Pitches of the step still to press, or [] when the song is not holding. */
  waitingFor(): readonly number[]
  done(): boolean
  /** Start time of the step the song waits for next, or undefined when no step is left. */
  nextStartS(): number | undefined
  /** step = index of the current step (equals total when done). */
  progress(): { step: number; total: number }
}

// Notes that start within this many seconds of the step's first note are one chord.
const CHORD_WINDOW_S = 0.05
/** How long before a given time the waiter still keeps a step (it starts again from fromS minus this). */
export const WAIT_KEEP_S = CHORD_WINDOW_S
// Absorbs floating point noise, so a note at exactly 0.05 s later still joins the chord.
const EPS = 1e-9

// Same rules as the matcher: a pitch on the 88 keys and finite times.
function validPitch(pitch: number): boolean {
  return Number.isInteger(pitch) && pitch >= 21 && pitch <= 108
}

function isUsable(x: MatchNote): boolean {
  return validPitch(x.pitch) && Number.isFinite(x.startS) && Number.isFinite(x.durationS)
}

export function stepsFor(notes: readonly MatchNote[]): Step[] {
  const usable = notes.filter(isUsable).sort((a, b) => a.startS - b.startS)
  const steps: Array<{ startS: number; pitches: number[]; seen: Set<number> }> = []
  let current: { startS: number; pitches: number[]; seen: Set<number> } | undefined
  for (const x of usable) {
    // Chords are measured from the first note of the step, not from the previous note.
    if (current && x.startS - current.startS <= CHORD_WINDOW_S + EPS) {
      if (!current.seen.has(x.pitch)) {
        current.seen.add(x.pitch)
        current.pitches.push(x.pitch)
      }
    } else {
      current = { startS: x.startS, pitches: [x.pitch], seen: new Set([x.pitch]) }
      steps.push(current)
    }
  }
  return steps.map((s) => ({ startS: s.startS, pitches: s.pitches }))
}

export interface WaiterOptions {
  /** A key this early before its step still counts: the same as the matcher window (hitWindowS). Default 0.3 s. */
  earlyS?: number
}

export function createWaiter(input: readonly Step[], opts: WaiterOptions = {}): Waiter {
  let earlyS = opts.earlyS ?? DEFAULT_WINDOW_S
  const steps = input.slice().sort((a, b) => a.startS - b.startS)
  const pitchSets = steps.map((s) => new Set(s.pitches))

  let cur = 0
  // True once the song has reached the current step (the keys down then were counted).
  let arrived = false
  // True while holdAt last returned the current step.
  let holding = false
  let pressed = new Set<number>()
  // The time of the last holdAt, used when press gets no time.
  let lastNow = -Infinity
  // Pitches of the step completed just before the current one. Undefined after reset (no previous step).
  let previousPitches: ReadonlySet<number> | undefined

  // First index whose startS >= t (steps are sorted).
  function firstAtOrAfter(t: number): number {
    let lo = 0
    let hi = steps.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (steps[mid].startS < t) lo = mid + 1
      else hi = mid
    }
    return lo
  }

  function complete(): void {
    previousPitches = pitchSets[cur]
    cur++
    arrived = false
    holding = false
    pressed = new Set<number>()
  }

  function allPressed(): boolean {
    return steps[cur].pitches.every((p) => pressed.has(p))
  }

  function reset(fromS: number): void {
    cur = firstAtOrAfter(fromS - CHORD_WINDOW_S)
    arrived = false
    holding = false
    pressed = new Set<number>()
    previousPitches = undefined
    lastNow = -Infinity
  }

  function holdAt(nowS: number, down: ReadonlySet<number>): number | undefined {
    holding = false
    lastNow = nowS
    while (cur < steps.length) {
      const step = steps[cur]
      if (!(nowS >= step.startS)) return undefined
      if (!arrived) {
        arrived = true
        // A key still held from the previous step does not count for this step (it would skip a repeated note).
        // It only counts if it is pressed again, through press().
        for (const p of step.pitches) {
          if (down.has(p) && !previousPitches?.has(p)) pressed.add(p)
        }
      }
      if (allPressed()) {
        complete()
        continue
      }
      holding = true
      return step.startS
    }
    return undefined
  }

  function press(pitch: number, atS: number = lastNow): boolean {
    if (cur >= steps.length) return false
    if (!(atS >= steps[cur].startS - earlyS - EPS)) return false
    if (!pitchSets[cur].has(pitch) || pressed.has(pitch)) return false
    pressed.add(pitch)
    if (allPressed()) {
      complete()
      return true
    }
    return false
  }

  function expects(pitch: number): boolean {
    return cur < steps.length && pitchSets[cur].has(pitch)
  }

  function waitingFor(): readonly number[] {
    if (!holding || cur >= steps.length) return []
    return steps[cur].pitches.filter((p) => !pressed.has(p))
  }

  function done(): boolean {
    return cur >= steps.length
  }

  function nextStartS(): number | undefined {
    return cur < steps.length ? steps[cur].startS : undefined
  }

  function progress(): { step: number; total: number } {
    return { step: cur, total: steps.length }
  }

  reset(-Infinity)

  function setEarlyS(seconds: number): void {
    earlyS = seconds
  }

  return { setEarlyS, reset, holdAt, press, expects, waitingFor, done, nextStartS, progress }
}
