import { describe, expect, it } from 'vitest'
import type { ProgressData, ProgressRow } from './history'
import { dayInZone, dayOf, handsLabel, modeLabel, perSong, trendWords, weekSummary, type SetupDay } from './progress'

const HOUR = 3_600_000
const DAY = 24 * HOUR
// 2025-03-10 12:00 UTC
const NOON = Date.UTC(2025, 2, 10, 12, 0, 0)

function row(day: string, bestPitch: number, extra: Partial<ProgressRow> = {}): ProgressRow {
  return { songId: 's1', day, mode: 'watch', hands: 'both', runs: 1, bestPitch, tempoOfBest: 100, ...extra }
}

function day(date: string, bestPitch: number, tempo = 100): SetupDay {
  return { day: date, runs: 1, bestPitch, tempo }
}

function data(rows: ProgressRow[], firstDays?: ProgressData['firstDays']): ProgressData {
  const firsts = new Map<string, string>()
  for (const r of rows) if (!firsts.has(r.songId) || r.day < firsts.get(r.songId)!) firsts.set(r.songId, r.day)
  return { rows, firstDays: firstDays ?? [...firsts].map(([songId, d]) => ({ songId, day: d })) }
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

describe('dayInZone', () => {
  it('gives the local day of a moment in a named zone, with that moment\'s own offset', () => {
    // Berlin changes to summer time on 30 March 2025: 23:30 UTC on the 29th is 00:30 there on the 30th (UTC+1), 22:30 UTC on the 30th is 00:30 on the 31st (UTC+2).
    expect(dayInZone(Date.UTC(2025, 2, 29, 23, 30), 'Europe/Berlin')).toBe('2025-03-30')
    expect(dayInZone(Date.UTC(2025, 2, 30, 22, 30), 'Europe/Berlin')).toBe('2025-03-31')
    // One winter offset (-60) would put the second moment on the 30th.
    expect(dayOf(Date.UTC(2025, 2, 30, 22, 30), -60)).toBe('2025-03-30')
  })

  it('gives undefined for a zone it does not know', () => {
    expect(dayInZone(NOON, 'Not/AZone')).toBeUndefined()
  })
})

describe('labels', () => {
  it('names the modes and hands in plain words', () => {
    expect(modeLabel('watch')).toBe('Play along')
    expect(modeLabel('learn')).toBe('Learn')
    expect(handsLabel('both')).toBe('both hands')
    expect(handsLabel('right')).toBe('right hand')
    expect(handsLabel('left')).toBe('left hand')
  })
})

describe('perSong', () => {
  const songs = [
    { id: 's1', title: 'Canon' },
    { id: 's2', title: 'Ode' }
  ]

  it('gives one setup per mode and hands, so Learn and Play along are never mixed', () => {
    const out = perSong(
      data([
        row('2025-03-10', 40),
        row('2025-03-10', 100, { mode: 'learn' }),
        row('2025-03-11', 70),
        row('2025-03-11', 50, { hands: 'right' })
      ]),
      songs
    )
    expect(out).toHaveLength(1)
    const titles = out[0].setups.map((s) => s.title)
    expect(titles).toEqual(expect.arrayContaining(['Play along, both hands', 'Learn, both hands', 'Play along, right hand']))
    expect(titles).toHaveLength(3)
    const playAlong = out[0].setups.find((s) => s.title === 'Play along, both hands')!
    expect(playAlong.days.map((d) => d.bestPitch)).toEqual([40, 70])
    expect(playAlong.bestPitch).toBe(70)
    expect(out[0].runs).toBe(4)
  })

  it('gives each setup the newest replayable run of its rows', () => {
    const out = perSong(data([row('2025-03-10', 40, { lastRunId: 4 }), row('2025-03-12', 50, { lastRunId: 9 }), row('2025-03-11', 60, { lastRunId: 7 }), row('2025-03-10', 30, { mode: 'learn' })]), songs)
    const [watch, learn] = out[0].setups
    expect(watch.lastRunId).toBe(9)
    expect(learn.lastRunId).toBeUndefined()
  })

  it('takes the run of the latest day as the newest, not the highest id (runs may be saved out of order)', () => {
    const out = perSong(data([row('2025-03-10', 40, { lastRunId: 8 }), row('2025-03-12', 50, { lastRunId: 3 }), row('2025-03-13', 50)]), songs)
    expect(out[0].setups[0].lastRunId).toBe(3)
  })

  it('keeps the speed of each day and the speed of the best day', () => {
    const out = perSong(data([row('2025-03-10', 90, { tempoOfBest: 60, runs: 3 }), row('2025-03-11', 70, { tempoOfBest: 80, bestTiming: 55 })]), songs)
    const setup = out[0].setups[0]
    expect(setup.days).toEqual([
      { day: '2025-03-10', runs: 3, bestPitch: 90, tempo: 60 },
      { day: '2025-03-11', runs: 1, bestPitch: 70, bestTiming: 55, tempo: 80 }
    ])
    expect(setup.bestPitch).toBe(90)
    expect(setup.bestTempo).toBe(60)
  })

  it('orders songs by the most recent day, and keeps the true first day it was given', () => {
    const out = perSong(
      data([row('2025-03-10', 40), row('2025-03-12', 20, { songId: 's2' })], [
        { songId: 's1', day: '2024-12-01' },
        { songId: 's2', day: '2025-03-12' }
      ]),
      songs
    )
    expect(out.map((s) => s.songId)).toEqual(['s2', 's1'])
    expect(out[1].firstDay).toBe('2024-12-01')
  })

  it('falls back to the first day of its rows when no first day was given', () => {
    const out = perSong({ rows: [row('2025-03-11', 40), row('2025-03-10', 20)], firstDays: [] }, songs)
    expect(out[0].firstDay).toBe('2025-03-10')
    expect(out[0].setups[0].days.map((d) => d.day)).toEqual(['2025-03-10', '2025-03-11'])
  })

  it('names a song that is no longer in the library "A deleted song"', () => {
    expect(perSong(data([row('2025-03-10', 50, { songId: 'missing' })]), songs)[0].title).toBe('A deleted song')
  })

  it('gives nothing for no rows', () => {
    expect(perSong({ rows: [], firstDays: [] }, songs)).toEqual([])
  })
})

describe('weekSummary', () => {
  it('counts practice days and runs in the last 7 days', () => {
    const now = NOON + 6 * DAY
    const rows = [
      row('2025-03-09', 50),
      row('2025-03-10', 50, { runs: 2 }),
      row('2025-03-10', 90, { mode: 'learn' }),
      row('2025-03-13', 70),
      row('2025-03-16', 80, { runs: 3 })
    ]
    // The 7 days are 2025-03-10 to 2025-03-16: the 9th is out.
    expect(weekSummary(rows, now, 0)).toEqual({ days: 3, runs: 7 })
  })

  it('does not count the future', () => {
    expect(weekSummary([row('2025-03-11', 50)], NOON, 0)).toEqual({ days: 0, runs: 0 })
  })
})

describe('trendWords', () => {
  it('asks for more days under 2', () => {
    expect(trendWords([])).toBe('Not enough days yet to see a trend.')
    expect(trendWords([day('2025-03-10', 50)])).toBe('Not enough days yet to see a trend.')
  })

  it('says up, down or about the same at the same speed', () => {
    expect(trendWords([day('2025-03-10', 50), day('2025-03-11', 62)])).toBe('Up 12 points at 100% speed since your first days.')
    expect(trendWords([day('2025-03-10', 80), day('2025-03-11', 75)])).toBe('Down 5 points at 100% speed since your first days.')
    expect(trendWords([day('2025-03-10', 80), day('2025-03-11', 82)])).toBe('About the same at 100% speed since your first days.')
    expect(trendWords([day('2025-03-10', 80), day('2025-03-11', 78)])).toBe('About the same at 100% speed since your first days.')
    expect(trendWords([day('2025-03-10', 80), day('2025-03-11', 81)])).toBe('About the same at 100% speed since your first days.')
  })

  it('never says Down when the speed went up: it says the speed went up', () => {
    const days = [day('2025-03-10', 90, 60), day('2025-03-11', 92, 60), day('2025-03-12', 70, 80), day('2025-03-13', 75, 80)]
    expect(trendWords(days)).toBe('Up from 60% to 80% speed.')
  })

  it('does not compare a slower latest speed with a faster start', () => {
    const days = [day('2025-03-10', 70, 100), day('2025-03-11', 90, 50)]
    expect(trendWords(days)).toBe("You've been playing slower lately (50%, before 100%), so there is no trend yet.")
  })

  it('compares the best of the last 3 days with the best of the first 3', () => {
    const days = [
      day('2025-03-01', 30),
      day('2025-03-02', 50),
      day('2025-03-03', 40),
      day('2025-03-04', 60),
      day('2025-03-05', 70),
      day('2025-03-06', 90),
      day('2025-03-07', 85)
    ]
    // first 3 best 50, last 3 best 90
    expect(trendWords(days)).toBe('Up 40 points at 100% speed since your first days.')
  })

  it('calls a change of 1 point about the same, and of 3 points up', () => {
    expect(trendWords([day('2025-03-10', 50), day('2025-03-11', 53)])).toBe('Up 3 points at 100% speed since your first days.')
    expect(trendWords([day('2025-03-10', 50), day('2025-03-11', 51)])).toBe('About the same at 100% speed since your first days.')
  })
})
