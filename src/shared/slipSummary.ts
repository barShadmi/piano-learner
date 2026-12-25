// Where Bar slips most on a song, over several saved runs. Pure: no DOM, no Node APIs.
// Reuses the bar maths of slips.ts. Bar numbers are 1-based, as on the loop menu.

import type { RunDetail } from './history'
import { barOfTime } from './slips'

/** One bar that is often a trouble spot. `runs` is in how many runs it slipped, `totalRuns` out of how many runs were looked at. */
export interface BarSlips {
  bar: number
  /** Missed notes and wrong presses in the bar, added over all the runs. */
  slips: number
  runs: number
  totalRuns: number
  text: string
  /** The bar and the one after it (just the bar when it is the last). */
  loop: { fromBar: number; toBar: number }
}

const MAX_BARS = 3
const MIN_SLIPS = 2
const MIN_RUNS = 2

/**
 * The worst up to three bars over the runs, most slips first (ties: earlier bar first). Only bars with at least two slips.
 * Nothing for fewer than two runs, no bars, or no slips. A missed note whose start is not known is left out.
 */
export function slipSummary(
  details: readonly RunDetail[],
  startById: ReadonlyMap<string, number>,
  measureStartsS: readonly number[]
): BarSlips[] {
  if (details.length < MIN_RUNS || measureStartsS.length === 0) return []
  const slips = new Map<number, number>()
  const runsWith = new Map<number, number>()
  for (const detail of details) {
    const inThisRun = new Map<number, number>()
    const add = (timeS: number): void => {
      const bar = barOfTime(timeS, measureStartsS)
      inThisRun.set(bar, (inThisRun.get(bar) ?? 0) + 1)
    }
    for (const note of detail.notes) {
      if (note.s !== 'missed') continue
      const startS = startById.get(note.id)
      if (startS !== undefined) add(startS)
    }
    for (const w of detail.wrong) add(w.t)
    for (const [bar, n] of inThisRun) {
      slips.set(bar, (slips.get(bar) ?? 0) + n)
      runsWith.set(bar, (runsWith.get(bar) ?? 0) + 1)
    }
  }
  const barCount = measureStartsS.length
  return [...slips.entries()]
    .filter(([, n]) => n >= MIN_SLIPS)
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, MAX_BARS)
    .map(([bar, n]) => ({
      bar,
      slips: n,
      runs: runsWith.get(bar) ?? 0,
      totalRuns: details.length,
      text: `Bar ${bar}: a slip in ${runsWith.get(bar) ?? 0} of your last ${details.length} runs`,
      loop: { fromBar: bar, toBar: bar < barCount ? bar + 1 : bar }
    }))
}
