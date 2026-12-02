// Drawing ahead: which window to draw into which hidden spare, and when. Pure TypeScript, no React, no OSMD.
import type { BarWindow } from './barWindow'

/** The most windows kept drawn at once: the one on screen and the spares. Each one is a whole OSMD, so memory is bounded (measured: 6 add about 40 MB over 3). Only a stopped clock fills them all; a running one draws at most the next window and the loop start. */
export const MAX_WINDOWS = 6

/** How long a playing clock must stand still before it counts as stopped for drawing (Learn waiting for a key). */
export const STUCK_MS = 1500

/**
 * Does the clock count as running? Playing, and not stuck for STUCK_MS or more. `stuckSince` is when it was first seen
 * standing still (undefined: it moved on the last frame). A short wait for a key is still running, so nothing heavy is drawn.
 */
export function clockRunning(playing: boolean, stuckSince: number | undefined, nowMs: number): boolean {
  return playing && (stuckSince === undefined || nowMs - stuckSince < STUCK_MS)
}

export const windowKey = (w: BarWindow): string => `${w.from}-${w.to}`

/**
 * May the next window be drawn now? While the clock is not running (not started, paused, or Learn waiting for a key)
 * a render costs the person nothing, so any time. While it runs, only a few bars before the boundary, in idle time.
 */
export function shouldDrawAhead(running: boolean, bar: number, drawFromBar: number): boolean {
  return !running || bar >= drawFromBar
}

/** The spare that holds the wanted window, to swap in at the boundary. Undefined: nothing was drawn ahead for it. */
export function pickSwap<T extends { drawn?: BarWindow }>(spares: readonly T[], wanted: BarWindow): T | undefined {
  const k = windowKey(wanted)
  return spares.find((s) => s.drawn !== undefined && windowKey(s.drawn) === k)
}

/**
 * The next drawing to make: `window` into spare number `into` (a number equal to held.length asks for a new spare).
 * `ahead` is what the cursor needs next, nearest first; `held` is what each spare holds now.
 * `pin` is the window that holds the start of a loop: it is kept in a spare for good (the loop restart is then a swap, never
 * a drawing in the tick), and when it is not held it is drawn first: at once while stopped, and while running from a few
 * bars before the loop end (`drawFromBar`), in idle time like the boundary window.
 * Undefined when there is nothing to draw, or no spare may be used.
 */
export function planDraw(
  ahead: ReadonlyArray<{ window: BarWindow; drawFromBar: number }>,
  held: ReadonlyArray<BarWindow | undefined>,
  bar: number,
  running: boolean,
  pin?: { window: BarWindow; drawFromBar: number }
): { window: BarWindow; into: number } | undefined {
  const list = pin ? [pin, ...ahead] : ahead
  const wanted = list.slice(0, running ? (pin ? 2 : 1) : MAX_WINDOWS - 1)
  const keep = new Set(wanted.map((a) => windowKey(a.window)))
  const heldKeys = held.map((h) => (h ? windowKey(h) : undefined))
  for (const a of wanted) {
    if (!shouldDrawAhead(running, bar, a.drawFromBar)) continue
    if (heldKeys.includes(windowKey(a.window))) continue
    let into = heldKeys.findIndex((k) => k === undefined)
    if (into < 0 && held.length < MAX_WINDOWS - 1) into = held.length
    if (into < 0) into = heldKeys.findIndex((k) => k !== undefined && !keep.has(k))
    if (into < 0) continue
    return { window: a.window, into }
  }
  return undefined
}
