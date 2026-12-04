import { describe, expect, it } from 'vitest'
import type { HistoryRun } from './history'
import { dayOf, perDay, perSong, trendWords, weekSummary } from './progress'

const HOUR = 3_600_000
const DAY = 24 * HOUR
// 2025-03-10 12:00 UTC
const NOON = Date.UTC(2025, 2, 10, 12, 0, 0)

function run(at: number, pitch: number, timing?: number, songId = 's1', id = at): HistoryRun {
  const score: Record<string, unknown> = {
    pitchPercent: pitch,
    total: 10,
    hit: Math.round(pitch / 10)
  }
  if (timing !== undefined) score.timingPercent = timing
  return {
    id,
    songId,
    mode: 'watch',
    hands: 'both',
    tempoPercent: 100,
    at,
    score
  }
}

describe('dayOf', () => {
  it('gives the UTC day when the offset is 0', () => {
    expect(dayOf(NOON, 0)).toBe('2025-03-10')
  })

  it('moves to the local day: 23:30 UTC is already tomorrow in a zone 120 minutes ahead (offset -120)', () => {
    const late = Date.UTC(2025, 2, 10, 23, 30)
    expect(dayOf(late, -120)).toBe('2025-03-11')
    expect(dayOf(late, 0)).toBe('2025-03-10')
  })

  it('moves back a day for a zone behind UTC (offset 300)', () => {
    expect(dayOf(Date.UTC(2025, 2, 10, 2, 0), 300)).toBe('2025-03-09')
  })
})

describe('perDay', () => {
  it('groups runs by day, oldest first, with the best scores', () => {
    const days = perDay([run(NOON + DAY, 90, 80), run(NOON + 1000, 40, 50), run(NOON + 2000, 70)])
    expect(days).toEqual([
      { day: dayOf(NOON), runs: 2, bestPitch: 70, bestTiming: 50 },
      { day: dayOf(NOON + DAY), runs: 1, bestPitch: 90, bestTiming: 80 }
    ])
  })

  it('leaves bestTiming out when no run of the day has timing', () => {
    expect(perDay([run(NOON, 60)])).toEqual([{ day: dayOf(NOON), runs: 1, bestPitch: 60 }])
  })

  it('skips runs whose score has an unknown shape', () => {
    const bad: HistoryRun[] = [
      { ...run(NOON, 50), score: null },
      { ...run(NOON, 50), score: 'x' },
      { ...run(NOON, 50), score: { pitchPercent: '50', total: 10, hit: 5 } },
      { ...run(NOON, 50), score: { pitchPercent: 50, total: 10 } }
    ]
    expect(perDay([...bad, run(NOON, 30)])).toEqual([{ day: dayOf(NOON), runs: 1, bestPitch: 30 }])
  })
})

describe('perSong', () => {
  const songs = [
    { id: 's1', title: 'Canon' },
    { id: 's2', title: 'Ode' }
  ]

  it('orders songs by most recent run first and measures the change from first to latest day', () => {
    const runs = [run(NOON, 40, undefined, 's1'), run(NOON + DAY, 70, undefined, 's1'), run(NOON + 2 * DAY, 20, undefined, 's2')]
    const out = perSong(runs, songs)
    expect(out.map((s) => s.songId)).toEqual(['s2', 's1'])
    expect(out[1]).toMatchObject({
      title: 'Canon',
      runs: 2,
      firstPitch: 40,
      latestPitch: 70,
      bestPitch: 70,
      change: 30
    })
    expect(out[1].days).toHaveLength(2)
  })

  it('works with runs given newest first, as the database lists them', () => {
    const out = perSong([run(NOON + DAY, 70), run(NOON, 40)], songs)
    expect(out[0]).toMatchObject({
      firstPitch: 40,
      latestPitch: 70,
      change: 30
    })
  })

  it('uses the best run of a day for the first and the latest day', () => {
    const out = perSong([run(NOON, 10), run(NOON + 1000, 50), run(NOON + DAY, 30), run(NOON + DAY + 1000, 20)], songs)
    expect(out[0]).toMatchObject({
      firstPitch: 50,
      latestPitch: 30,
      bestPitch: 50,
      change: -20
    })
  })

  it('keeps runs of a song that is gone under a plain title', () => {
    const out = perSong([run(NOON, 50, undefined, 'missing')], songs)
    expect(out[0].title).toBe('A song that is gone')
  })

  it('gives nothing for no runs, and ignores runs with a bad score', () => {
    expect(perSong([], songs)).toEqual([])
    expect(perSong([{ ...run(NOON, 5), score: null }], songs)).toEqual([])
  })
})

describe('weekSummary', () => {
  it('counts practice days and runs in the last 7 days', () => {
    const now = NOON + 6 * DAY
    const runs = [run(NOON - DAY, 50), run(NOON, 50), run(NOON + 1000, 60), run(NOON + 3 * DAY, 70), run(now, 80)]
    expect(weekSummary(runs, now, 0)).toEqual({ days: 3, runs: 4 })
  })

  it('does not count the future or runs with a bad score', () => {
    expect(weekSummary([run(NOON + DAY, 50), { ...run(NOON, 1), score: 3 }], NOON, 0)).toEqual({ days: 0, runs: 0 })
  })
})

describe('trendWords', () => {
  it('asks for more days under 2', () => {
    expect(trendWords(30, 1)).toBe('Not enough days yet to see a trend.')
    expect(trendWords(0, 0)).toBe('Not enough days yet to see a trend.')
  })

  it('says up, down or about the same in plain words', () => {
    expect(trendWords(12, 3)).toBe('Up 12 points since your first day.')
    expect(trendWords(-5, 3)).toBe('Down 5 points since your first day.')
    expect(trendWords(2, 2)).toBe('About the same since your first day.')
    expect(trendWords(-2, 2)).toBe('About the same since your first day.')
    expect(trendWords(3, 2)).toBe('Up 3 points since your first day.')
  })

  it('calls a change of 1 point about the same', () => {
    expect(trendWords(1, 5)).toBe('About the same since your first day.')
  })
})
