// Long songs: the sheet draws only a window of bars around the cursor, so OSMD has less to lay out.
// Pure TypeScript. Bars are counted from 0. No React, no OpenSheetMusicDisplay.

/** A song with more bars than this is drawn as a window. Shorter songs are drawn whole. */
export const LONG_SONG_BARS = 24
// The window moves in steps of this many bars, so the music is drawn again once per step, not on every bar.
const STEP_BARS = 8
// The next window is drawn ahead once the cursor is this many bars before the bar where the window changes.
const DRAW_AHEAD_BARS = 4
// A window starts this many bars before its step, so the bars just played stay in view.
const BEHIND_BARS = 4
// ... and ends this many bars after the end of its step (at least 8 bars ahead of the cursor, at most 20 in all).
const AHEAD_BARS = 8
const EPS = 1e-6

export type BarWindow = { from: number; to: number }

/** The bars (first and last, counted from 0, both drawn) to draw with the cursor in `bar`, or undefined to draw every bar. */
export function barWindow(bar: number, totalBars: number): BarWindow | undefined {
  if (totalBars <= LONG_SONG_BARS) return undefined
  const at = Math.min(Math.max(0, Math.floor(bar)), totalBars - 1)
  const step = Math.floor(at / STEP_BARS) * STEP_BARS
  return { from: Math.max(0, step - BEHIND_BARS), to: Math.min(totalBars - 1, step + STEP_BARS - 1 + AHEAD_BARS) }
}

/**
 * The windows the cursor will need next, nearest first (at most `count`), each with the bar to start drawing it from
 * (a few bars before the window changes). With `lastBar` (the end of a loop) only windows the cursor can reach: those that begin
 * by that bar. Empty for a short song, or when this is the last window.
 */
export function windowsAfter(
  bar: number,
  totalBars: number,
  count: number,
  lastBar = totalBars - 1
): Array<{ window: BarWindow; drawFromBar: number }> {
  const out: Array<{ window: BarWindow; drawFromBar: number }> = []
  if (!barWindow(bar, totalBars)) return out
  const at = Math.min(Math.max(0, Math.floor(bar)), totalBars - 1)
  for (let changesAt = (Math.floor(at / STEP_BARS) + 1) * STEP_BARS; out.length < count && changesAt <= Math.min(totalBars - 1, lastBar); changesAt += STEP_BARS) {
    const window = barWindow(changesAt, totalBars)
    if (window) out.push({ window, drawFromBar: changesAt - DRAW_AHEAD_BARS })
  }
  return out
}

/** The window to draw ahead of time: the next one, and the bar to start drawing it from. Undefined when there is none. */
export function nextBarWindow(bar: number, totalBars: number): { window: BarWindow; drawFromBar: number } | undefined {
  return windowsAfter(bar, totalBars, 1)[0]
}

/** Index of the bar that holds `beat` (the last bar that starts at or before it). 0 before the song and for no bars. */
export function barAtBeat(barStarts: readonly number[], beat: number): number {
  let found = 0
  let lo = 0
  let hi = barStarts.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (barStarts[mid] <= beat + EPS) {
      found = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return found
}

/** The cursor step a bar begins on: how many onsets come before `barStartBeat` (the last step when none comes after). */
export function firstStepOfBar(onsets: readonly number[], barStartBeat: number): number {
  let lo = 0
  let hi = onsets.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (onsets[mid] < barStartBeat - EPS) lo = mid + 1
    else hi = mid
  }
  return Math.min(lo, Math.max(0, onsets.length - 1))
}
