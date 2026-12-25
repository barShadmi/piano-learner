import { describe, expect, it } from 'vitest'
import type { RunDetail } from './history'
import { slipSummary } from './slipSummary'

// Four bars of 2 seconds: bar 1 at 0, bar 2 at 2, bar 3 at 4, bar 4 at 6. Notes a..d sit one in each bar.
const STARTS = [0, 2, 4, 6]
const START_BY_ID = new Map([['a', 0.5], ['b', 2.5], ['c', 4.5], ['d', 6.5]])

const run = (missed: string[], wrong: number[] = []): RunDetail => ({
  notes: ['a', 'b', 'c', 'd'].map((id) => ({ id, s: missed.includes(id) ? ('missed' as const) : ('hit' as const) })),
  wrong: wrong.map((t) => ({ p: 60, t }))
})

describe('slipSummary', () => {
  it('adds up missed notes over several runs and says in how many runs the bar slipped', () => {
    const out = slipSummary([run(['c']), run(['c']), run([])], START_BY_ID, STARTS)
    expect(out).toEqual([
      {
        bar: 3,
        slips: 2,
        runs: 2,
        totalRuns: 3,
        text: 'Bar 3: a slip in 2 of your last 3 runs',
        loop: { fromBar: 3, toBar: 4 }
      }
    ])
  })

  it('counts wrong presses by the bar their time falls in', () => {
    const out = slipSummary([run([], [2.1]), run([], [3.9])], START_BY_ID, STARTS)
    expect(out.map((s) => [s.bar, s.slips, s.runs])).toEqual([[2, 2, 2]])
  })

  it('ignores a bar with a single slip, and gives nothing for fewer than 2 runs', () => {
    expect(slipSummary([run(['a']), run(['b'])], START_BY_ID, STARTS)).toEqual([])
    expect(slipSummary([run(['a', 'a'])], START_BY_ID, STARTS)).toEqual([])
    expect(slipSummary([], START_BY_ID, STARTS)).toEqual([])
  })

  it('gives the worst three bars, ties with the earlier bar first, and loops the last bar on its own', () => {
    const out = slipSummary(
      [run(['a', 'b', 'c', 'd']), run(['a', 'b', 'c', 'd'], [6.1, 6.2])],
      START_BY_ID,
      STARTS
    )
    expect(out.map((s) => s.bar)).toEqual([4, 1, 2])
    expect(out[0].loop).toEqual({ fromBar: 4, toBar: 4 })
    expect(out[1].loop).toEqual({ fromBar: 1, toBar: 2 })
  })

  it('leaves out notes whose start is not known and gives nothing when there are no bars', () => {
    expect(slipSummary([run(['zz']), run(['zz'])], START_BY_ID, STARTS)).toEqual([])
    expect(slipSummary([run(['c']), run(['c'])], START_BY_ID, [])).toEqual([])
  })
})
