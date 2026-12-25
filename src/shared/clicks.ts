// Click times for count-in and the metronome, in song seconds, then turned into engine times.
// Pure TypeScript. No React, no Web Audio. The measure starts must be sorted, as measureStartSeconds gives them.

/** One click. Times are in song seconds, so they may be negative (before the song). */
export interface Click {
  atS: number
  accent: boolean
}

/** The length of one bar in seconds, its beat step and beat count. A bar with no beats has step 0. */
interface BarBeats {
  startS: number
  stepS: number
  beats: number
}

const NO_BEATS = (startS: number): BarBeats => ({ startS, stepS: 0, beats: 0 })

/**
 * The beats of one bar (0-based). The bar runs from its own start to the next bar start, or to endS for
 * the last bar. A bar that does not exist (after the end of the song) has no beats.
 */
export function beatsOfBar(
  measureStartsS: readonly number[],
  beatsPerBar: readonly number[],
  endS: number,
  bar: number
): BarBeats {
  if (!Number.isInteger(bar) || bar < 0 || bar >= measureStartsS.length) return NO_BEATS(endS)
  const startS = measureStartsS[bar]
  const endOfBar = bar + 1 < measureStartsS.length ? measureStartsS[bar + 1] : endS
  const lengthS = endOfBar - startS
  const beats = beatsPerBar[bar]
  if (!(lengthS > 0) || !(beats > 0)) return NO_BEATS(startS)
  return { startS, stepS: lengthS / beats, beats }
}

/**
 * One bar of count-in clicks that ends one beat before the anchor bar starts. The clicks use the length and
 * beat count of the bar before the anchor (or of the anchor bar itself when it is bar 0), so a tempo change is
 * counted at the right speed. The first click is accented. Times may be negative.
 */
export function countInClicks(args: {
  anchorBar: number
  measureStartsS: readonly number[]
  beatsPerBar: readonly number[]
  endS: number
}): Click[] {
  const { anchorBar, measureStartsS, beatsPerBar, endS } = args
  const anchor = beatsOfBar(measureStartsS, beatsPerBar, endS, anchorBar)
  if (anchor.beats === 0) return []
  const reference = anchorBar > 0 ? beatsOfBar(measureStartsS, beatsPerBar, endS, anchorBar - 1) : anchor
  if (reference.beats === 0) return []
  const clicks: Click[] = []
  for (let i = 0; i < reference.beats; i++) {
    clicks.push({
      atS: anchor.startS - (reference.beats - i) * reference.stepS,
      accent: i === 0
    })
  }
  return clicks
}

/** Every beat whose time t is fromS <= t < toS, over every bar. Beat 1 of each bar is accented. */
export function metronomeClicks(args: {
  fromS: number
  toS: number
  measureStartsS: readonly number[]
  beatsPerBar: readonly number[]
  endS: number
}): Click[] {
  const { fromS, toS, measureStartsS, beatsPerBar, endS } = args
  const clicks: Click[] = []
  for (let bar = 0; bar < measureStartsS.length; bar++) {
    const info = beatsOfBar(measureStartsS, beatsPerBar, endS, bar)
    for (let i = 0; i < info.beats; i++) {
      const atS = info.startS + i * info.stepS
      if (atS >= fromS && atS < toS) clicks.push({ atS, accent: i === 0 })
    }
  }
  return clicks
}

/** The index of the bar that contains timeS. Before the first bar it is 0, after the last it is the last bar. */
export function barOf(measureStartsS: readonly number[], timeS: number): number {
  let found = 0
  for (let i = 0; i < measureStartsS.length; i++) {
    if (measureStartsS[i] <= timeS) found = i
  }
  return found
}

/**
 * Turns clicks into engine times: keeps the clicks at or after nowS (a rounding tolerance of 1e-6 s),
 * sets now to 0 and divides by the speed. Never negative. A speed that is not above zero gives no clicks.
 */
export function toEngineClicks(clicks: Click[], nowS: number, speed: number): { timeMs: number; accent: boolean }[] {
  if (!Number.isFinite(speed) || speed <= 0) return []
  return clicks
    .filter((c) => c.atS >= nowS - 1e-6)
    .map((c) => ({
      timeMs: Math.max(0, Math.round(((c.atS - nowS) / speed) * 1000)),
      accent: c.accent
    }))
    .sort((a, b) => a.timeMs - b.timeMs)
}
