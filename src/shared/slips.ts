// Which bars of a finished run had the most slips, and the words and button rule for them.
// Pure: no DOM, no Node APIs. Bar numbers are 1-based, as on the loop menu.

import type { LoopSetting } from './loop'
import type { NoteResult, WrongPress } from './matching'

/** The bars with the most slips: one bar (fromBar equals toBar) or two neighbours. */
export interface SlipBars {
  fromBar: number
  toBar: number
  /** Beats in each bar, when the song says so. Only used to describe a single bar in words. */
  beatsPerBar?: number
}

/** The 1-based bar a time falls in. Before the first bar gives 1, after the last gives the last. No bars gives 1. */
export function barOfTime(timeS: number, measureStartsS: readonly number[]): number {
  let bar = 1
  for (let i = 1; i < measureStartsS.length; i++) {
    if (timeS >= measureStartsS[i]) bar = i + 1
    else break
  }
  return bar
}

/**
 * The times of the slips of a run: the start of every missed or late note, and the time of every wrong key.
 * A note whose start is not known is left out.
 */
export function slipTimes(
  results: readonly Pick<NoteResult, 'id' | 'status' | 'timing'>[],
  startById: ReadonlyMap<string, number>,
  wrongKeys: readonly WrongPress[]
): number[] {
  const times: number[] = []
  for (const r of results) {
    if (r.status !== 'missed' && !(r.status === 'hit' && r.timing === 'late')) continue
    const startS = startById.get(r.id)
    if (startS !== undefined) times.push(startS)
  }
  for (const w of wrongKeys) times.push(w.atS)
  return times
}

/**
 * The bar with the most slips, when there is one worth looping: it needs at least two slips. When the top bars tie and two
 * of them sit next to each other, both are named (at most two bars). Undefined when there is no slip or no bar, when the top
 * count is one (one slip says nothing about where the trouble is), or when tied bars are apart (no single place to loop).
 */
export function slipBars(timesS: readonly number[], measureStartsS: readonly number[]): SlipBars | undefined {
  if (timesS.length === 0 || measureStartsS.length === 0) return undefined
  const counts = new Map<number, number>()
  for (const t of timesS) {
    const bar = barOfTime(t, measureStartsS)
    counts.set(bar, (counts.get(bar) ?? 0) + 1)
  }
  const most = Math.max(...counts.values())
  if (most < 2) return undefined
  const top = [...counts.entries()].filter(([, n]) => n === most).map(([bar]) => bar).sort((a, b) => a - b)
  if (top.length === 1) return { fromBar: top[0], toBar: top[0] }
  const first = top.find((bar) => top.includes(bar + 1))
  return first === undefined ? undefined : { fromBar: first, toBar: first + 1 }
}

function ordinal(n: number): string {
  const lastTwo = n % 100
  if (lastTwo >= 11 && lastTwo <= 13) return `${n}th`
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`
}

/**
 * "Most slips in bar 3." or "Most slips in bars 3 and 4." With the beats per bar known, one bar also says what a bar is:
 * "Most slips in bar 6 (the 6th group of 4 beats)." `short` leaves that out, for a row with little room.
 */
export function slipText(bars: SlipBars, short = false): string {
  if (bars.fromBar !== bars.toBar) return `Most slips in bars ${bars.fromBar} and ${bars.toBar}.`
  if (short || bars.beatsPerBar === undefined) return `Most slips in bar ${bars.fromBar}.`
  return `Most slips in bar ${bars.fromBar} (the ${ordinal(bars.fromBar)} group of ${bars.beatsPerBar} beats).`
}

/** The label of the button that loops the slip bars: "Loop bar 6" or "Loop bars 3 and 4". */
export function loopBarsLabel(bars: SlipBars): string {
  return bars.fromBar === bars.toBar ? `Loop bar ${bars.fromBar}` : `Loop bars ${bars.fromBar} and ${bars.toBar}`
}

/** The result card's loop button shows when there are slips, the loop is not already on exactly those bars, and they are not the whole song. */
export function loopTheseBarsShown(bars: SlipBars | undefined, loop: LoopSetting, barCount: number): boolean {
  if (bars === undefined) return false
  if (loop.on && loop.fromBar === bars.fromBar && loop.toBar === bars.toBar) return false
  return !(bars.fromBar === 1 && bars.toBar >= barCount)
}
