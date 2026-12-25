import { describe, expect, it } from 'vitest'
import type { ProgressRow } from './history'
import { LESSONS } from './lessons'
import { localDay, practiceRun, todaysSteps } from './dailyPlan'

// Rules from docs/plans/practice-habits/todays-five.md, written out again here so the tests check them on their own.
// Days are written as offsets from today: 0 is today, -1 is yesterday, and so on.
const TODAY = '2026-06-10'

/** The day string `offset` days from TODAY (negative = earlier). Test helper only. */
function dayAt(offset: number): string {
  return new Date(Date.UTC(2026, 5, 10 + offset)).toISOString().slice(0, 10)
}

/** Every day from `fromOffset` to `toOffset` (both included), except the offsets in `rests`. */
function daysFrom(fromOffset: number, toOffset: number, rests: number[] = []): string[] {
  const out: string[] = []
  for (let offset = fromOffset; offset <= toOffset; offset++) {
    if (!rests.includes(offset)) out.push(dayAt(offset))
  }
  return out
}

describe('practiceRun', () => {
  it('gives nothing for an empty list', () => {
    expect(practiceRun([], TODAY)).toEqual({ current: 0, thisWeek: 0 })
  })

  it('counts consecutive practice days ending today', () => {
    expect(practiceRun([dayAt(-2), dayAt(-1), dayAt(0)], TODAY)).toEqual({ current: 3, thisWeek: 3 })
  })

  it('counts one practice day, today', () => {
    expect(practiceRun([dayAt(0)], TODAY)).toEqual({ current: 1, thisWeek: 1 })
  })

  it('keeps the run when today is not practised yet but yesterday was', () => {
    expect(practiceRun([dayAt(-3), dayAt(-2), dayAt(-1)], TODAY)).toEqual({ current: 3, thisWeek: 3 })
  })

  it('keeps the run across one rest day (a gap of one day)', () => {
    // Practised at -2 and 0, rest at -1: the run is still two days.
    expect(practiceRun([dayAt(-2), dayAt(0)], TODAY)).toEqual({ current: 2, thisWeek: 2 })
  })

  it('keeps the run when the one rest day is yesterday and today is not practised yet', () => {
    // Practised at -2, rest at -1, today not yet: still a run of one.
    expect(practiceRun([dayAt(-2)], TODAY)).toEqual({ current: 1, thisWeek: 1 })
  })

  it('breaks on two rest days in a row', () => {
    // Practised at -3 and 0, rests at -2 and -1: only today counts in the run.
    expect(practiceRun([dayAt(-3), dayAt(0)], TODAY)).toEqual({ current: 1, thisWeek: 2 })
  })

  it('gives zero current when the last practice was three days ago', () => {
    expect(practiceRun([dayAt(-3)], TODAY)).toEqual({ current: 0, thisWeek: 1 })
  })

  it('breaks when two rest days are less than 7 days apart', () => {
    // Practised at -8, -6, -4, -2, 0. Rests at -7, -5, -3, -1: the rests at -3 and -1 are 2 apart, so the run stops there.
    const days = [dayAt(-8), dayAt(-6), dayAt(-4), dayAt(-2), dayAt(0)]
    expect(practiceRun(days, TODAY).current).toBe(2)
  })

  it('keeps the run when two rest days are exactly 7 days apart (one rest in any 7)', () => {
    // Every day from -17 to 0 is practised except -10 and -3, which are 7 apart: 18 days minus 2 rests = 16.
    const days = daysFrom(-17, 0, [-10, -3])
    expect(practiceRun(days, TODAY)).toEqual({ current: 16, thisWeek: 6 })
  })

  it('breaks when two rest days are 6 days apart', () => {
    // Every day from -10 to 0 is practised except -9 and -3, which are 6 apart: the run is -2..0 plus -4..-8, which is 8 days.
    const days = daysFrom(-10, 0, [-9, -3])
    expect(practiceRun(days, TODAY).current).toBe(8)
  })

  it('does not count a future day', () => {
    expect(practiceRun([dayAt(1)], TODAY)).toEqual({ current: 0, thisWeek: 0 })
  })

  it('counts a day once even when it is listed twice', () => {
    expect(practiceRun([dayAt(0), dayAt(0), dayAt(-1)], TODAY)).toEqual({ current: 2, thisWeek: 2 })
  })

  it('ignores strings that are not real days', () => {
    const bad = ['yesterday', '', '2026-6-9', '2026-13-01', '2026-02-30', '2026-06-09T00:00', ' 2026-06-09']
    expect(practiceRun([...bad, dayAt(0)], TODAY)).toEqual({ current: 1, thisWeek: 1 })
  })

  it('gives zero when today is not a real day', () => {
    expect(practiceRun([dayAt(0)], 'today')).toEqual({ current: 0, thisWeek: 0 })
  })

  it('counts this week as the distinct practice days of the last 7 days including today', () => {
    // Offset -6 is in the week, offset -7 is not. -6 is listed twice but counts once.
    expect(practiceRun([dayAt(-7), dayAt(-6), dayAt(-6), dayAt(0)], TODAY)).toEqual({ current: 1, thisWeek: 2 })
  })
})

describe('todaysSteps', () => {
  const titles = new Map([
    ['a', 'Song A'],
    ['b', 'Song B'],
    ['c', 'Song C']
  ])
  const nothingDone = { sight: false, lesson: false, songId: undefined }
  const noLessonsDone = new Set<string>()
  const allLessonsDone = new Set(LESSONS.map((lesson) => lesson.id))

  /** One saved run of a song at `offset` days from today. Mode 'watch' is Play along, 'learn' is Learn. */
  function run(songId: string, offset: number, bestPitch: number, mode = 'watch'): ProgressRow {
    return { songId, day: dayAt(offset), mode, hands: 'both', runs: 1, bestPitch, tempoOfBest: 100 }
  }

  function plan(
    overrides: Partial<{
      rows: ProgressRow[]
      sightLevel: number
      lessonsDone: ReadonlySet<string>
      songTitles: Map<string, string>
      practicedToday: { sight: boolean; lesson: boolean; songId: string | undefined }
    }> = {}
  ) {
    return todaysSteps({
      rows: [],
      today: TODAY,
      sightLevel: 2,
      lessonsDone: noLessonsDone,
      songTitles: titles,
      practicedToday: nothingDone,
      ...overrides
    })
  }

  it('gives the three steps in order, each with its minutes and link, none done', () => {
    const steps = plan({ rows: [run('b', -1, 70)] })
    expect(steps.map((step) => step.id)).toEqual(['warm-up', 'song', 'lesson'])
    expect(steps.map((step) => step.minutes)).toEqual([1, 3, 1])
    expect(steps.map((step) => step.href)).toEqual(['#/sight-reading', '#/play/b', '#/lessons/middle-c'])
    expect(steps.map((step) => step.done)).toEqual([false, false, false])
  })

  it('says which sight-reading level the warm-up is at', () => {
    expect(plan({ sightLevel: 4 })[0].detail).toContain('level 4')
  })

  it('picks the song with the lowest best score under 90 in the last 14 days', () => {
    const steps = plan({ rows: [run('a', -2, 80), run('b', -5, 70), run('c', -1, 95)] })
    expect(steps.find((step) => step.id === 'song')?.href).toBe('#/play/b')
  })

  it("uses each song's best run, so one good run means the song is not struggling", () => {
    // Song a: 50 and 95, so its best is 95 and it is not struggling. Song b's best of 80 is the one to work on.
    const steps = plan({ rows: [run('a', -1, 50), run('a', -2, 95), run('b', -3, 80)] })
    expect(steps.find((step) => step.id === 'song')?.href).toBe('#/play/b')
  })

  it('ignores runs older than 14 days when looking for a struggling song', () => {
    // Song a struggled 20 days ago only. Nothing struggles now, so the most recent song is c.
    const steps = plan({ rows: [run('a', -20, 40), run('c', -1, 95)] })
    expect(steps.find((step) => step.id === 'song')?.href).toBe('#/play/c')
  })

  it('counts Learn runs as well as Play along runs for struggling', () => {
    const steps = plan({ rows: [run('a', -1, 95), run('b', -2, 60, 'learn')] })
    expect(steps.find((step) => step.id === 'song')?.href).toBe('#/play/b')
  })

  it('picks the most recently played song when none is struggling', () => {
    const steps = plan({ rows: [run('a', -3, 95), run('b', -1, 99)] })
    expect(steps.find((step) => step.id === 'song')?.href).toBe('#/play/b')
  })

  it('leaves out songs that have no title (deleted songs)', () => {
    const steps = plan({ rows: [run('gone', -1, 40), run('a', -2, 80)] })
    expect(steps.find((step) => step.id === 'song')?.href).toBe('#/play/a')
  })

  it('sends the built-in sample song to #/play with no id, as the Library Continue card does', () => {
    const withSample = new Map([...titles, ['canon-opening', 'Canon opening']])
    const steps = plan({ rows: [run('canon-opening', -1, 80)], songTitles: withSample })
    expect(steps.find((step) => step.id === 'song')?.href).toBe('#/play')
  })

  it('leaves out the song step when there are no runs', () => {
    expect(plan({ rows: [] }).map((step) => step.id)).toEqual(['warm-up', 'lesson'])
  })

  it('gives the next lesson in order that is not done yet', () => {
    const steps = plan({ rows: [run('a', -1, 80)], lessonsDone: new Set(['middle-c']) })
    const lesson = steps.find((step) => step.id === 'lesson')
    expect(lesson?.href).toBe('#/lessons/finger-numbers')
    expect(lesson?.detail).toContain('Finger numbers')
  })

  it('leaves out the lesson step when every lesson is done', () => {
    const steps = plan({ rows: [run('a', -1, 80)], lessonsDone: allLessonsDone })
    expect(steps.map((step) => step.id)).toEqual(['warm-up', 'song'])
  })

  it('ticks the warm-up once a sight-reading line was done today', () => {
    const steps = plan({ rows: [run('a', -1, 80)], practicedToday: { sight: true, lesson: false, songId: undefined } })
    expect(steps.map((step) => step.done)).toEqual([true, false, false])
  })

  it('ticks the song step, and keeps that song, once a run of it was done today', () => {
    // Rules alone would pick song a (50 is the lowest). Song b was played today, so the step stays on b and is ticked.
    const steps = plan({ rows: [run('a', -2, 50), run('b', -1, 99)], practicedToday: { sight: false, lesson: false, songId: 'b' } })
    const song = steps.find((step) => step.id === 'song')
    expect(song?.href).toBe('#/play/b')
    expect(song?.done).toBe(true)
  })

  it('ticks the lesson step once a lesson was done today, even if the next lesson is still open', () => {
    const steps = plan({ rows: [run('a', -1, 80)], lessonsDone: new Set(['middle-c']), practicedToday: { sight: false, lesson: true, songId: undefined } })
    const lesson = steps.find((step) => step.id === 'lesson')
    expect(lesson?.done).toBe(true)
    expect(lesson?.href).toBe('#/lessons')
  })

  it('keeps a ticked lesson step when every lesson is done and one was done today', () => {
    const steps = plan({ rows: [], lessonsDone: allLessonsDone, practicedToday: { sight: false, lesson: true, songId: undefined } })
    expect(steps.find((step) => step.id === 'lesson')?.done).toBe(true)
  })

  it('uses calm words only: no streak, missed, lose, break, or exclamation marks', () => {
    const scenarios = [
      plan({ rows: [run('a', -1, 40), run('b', -2, 60)] }),
      plan({ rows: [], lessonsDone: allLessonsDone, practicedToday: { sight: true, lesson: true, songId: 'a' } }),
      plan({ rows: [run('a', -1, 99)], lessonsDone: new Set(['middle-c']), practicedToday: { sight: true, lesson: false, songId: 'a' } })
    ]
    const banned = /streak|missed|\blose|losing|\blost\b|break|!/i
    for (const steps of scenarios) {
      for (const step of steps) {
        expect(`${step.title} ${step.detail}`).not.toMatch(banned)
      }
    }
  })
})

describe('localDay', () => {
  it('writes the computer\'s own calendar day as YYYY-MM-DD, with leading zeros', () => {
    expect(localDay(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
    expect(localDay(new Date(2026, 11, 25, 0, 1))).toBe('2026-12-25')
  })
})
