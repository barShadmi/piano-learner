// Today's 5 minutes: the practice run (days in a row, with one rest day allowed) and the three steps of the card.
// Pure TypeScript: no DOM, no Node APIs. Days are local YYYY-MM-DD strings.
import type { ProgressRow } from './history'
import { LESSONS } from './lessons'
import sampleJson from './song/samples/canon-opening.json'

const DAY_MS = 86_400_000
const DAY_SHAPE = /^\d{4}-\d{2}-\d{2}$/
/** A rest day in the run must be at least this many days after the previous rest day (one rest in any 7). */
const REST_SPACING = 7
/** A song is "struggling" when its best run in the last 14 days is below this many notes right (percent). */
const STRUGGLE_BELOW = 90
const FORTNIGHT = 14
const WEEK = 7
const PLAYED_MODES: readonly string[] = ['watch', 'learn']
/** The built-in sample song. It is played at '#/play' (no id), as the Library's Continue card does. */
const SAMPLE_SONG_ID: string = sampleJson.id

/** The computer's own calendar day (local time) as YYYY-MM-DD. */
export function localDay(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${String(date.getFullYear()).padStart(4, '0')}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/**
 * The day number of a local YYYY-MM-DD string (days since 1970-01-01, counted in whole days). Undefined when the text is not a real
 * calendar day, so "2026-02-30" and "2026-6-9" are rejected.
 */
export function dayNumber(day: string): number | undefined {
  if (!DAY_SHAPE.test(day)) return undefined
  const [year, month, date] = day.split('-').map(Number)
  const ms = Date.UTC(year, month - 1, date)
  const back = new Date(ms)
  if (back.getUTCFullYear() !== year || back.getUTCMonth() !== month - 1 || back.getUTCDate() !== date) return undefined
  return Math.round(ms / DAY_MS)
}

/**
 * The practice run. `days` are the days Bar did anything (a scored run, a finished lesson, a sight-reading line).
 *
 * Rules, as coded:
 * - Days after `today`, bad strings and repeats are ignored.
 * - A run is practice days in a row. A day with no practice between two practice days is a rest day, and the run keeps going over it.
 * - One rest day in any 7: two rest days less than 7 days apart end the run (they are counted from the newest end).
 *   Two rest days exactly 7 days apart are fine.
 * - Today is not a rest day until it is over, so today not being practised yet does not count against the run. Yesterday with no
 *   practice then counts as one rest day, so a run whose last practice was the day before yesterday still counts. Two or more
 *   rest days in a row at the end give 0.
 * - `current` is the number of practice days in the run. `thisWeek` is the distinct practice days from 6 days ago up to today.
 */
export function practiceRun(days: readonly string[], today: string): { current: number; thisWeek: number } {
  const todayNo = dayNumber(today)
  if (todayNo === undefined) return { current: 0, thisWeek: 0 }

  const practised = new Set<number>()
  for (const day of days) {
    const number = dayNumber(day)
    if (number !== undefined && number <= todayNo) practised.add(number)
  }
  const thisWeek = [...practised].filter((number) => number >= todayNo - (WEEK - 1)).length
  const newestFirst = [...practised].sort((a, b) => b - a)
  if (newestFirst.length === 0) return { current: 0, thisWeek }

  let previous = newestFirst[0]
  let lastRest: number | undefined
  if (previous < todayNo) {
    const gap = todayNo - previous - 1
    if (gap >= 2) return { current: 0, thisWeek }
    if (gap === 1) lastRest = todayNo - 1
  }

  let current = 1
  for (const day of newestFirst.slice(1)) {
    const gap = previous - day - 1
    if (gap >= 2) break
    if (gap === 1) {
      const rest = previous - 1
      if (lastRest !== undefined && lastRest - rest < REST_SPACING) break
      lastRest = rest
    }
    current++
    previous = day
  }
  return { current, thisWeek }
}

export interface Step {
  id: 'warm-up' | 'song' | 'lesson'
  title: string
  detail: string
  /** About how long the step takes. */
  minutes: number
  /** Where the step's button goes. */
  href: string
  /** True once Bar has done the step today. */
  done: boolean
}

export interface TodaysStepsInput {
  rows: readonly Pick<ProgressRow, 'songId' | 'day' | 'mode' | 'bestPitch'>[]
  today: string
  /** The sight-reading level Bar is on. */
  sightLevel: number
  /** The ids of the lessons marked done. */
  lessonsDone: ReadonlySet<string>
  /** Title of each song in the library. A song with no title is left out (for example a deleted song). */
  songTitles: ReadonlyMap<string, string>
  practicedToday: { sight: boolean; lesson: boolean; songId: string | undefined }
}

/**
 * The steps of the card, in order: a sight-reading warm-up, one song, one lesson.
 * - Warm-up: always there.
 * - Song: the song with the lowest best score under 90% in Play along or Learn runs of the last 14 days. If none, the song played most
 *   recently. Left out when there are no runs. If a song was already practised today, that song stays and is ticked.
 * - Lesson: the first lesson (in LESSONS order) not done yet. If a lesson was done today, the step is ticked. Left out when all are done.
 */
export function todaysSteps(input: TodaysStepsInput): Step[] {
  const steps: Step[] = [
    {
      id: 'warm-up',
      title: 'Warm up',
      detail: `A sight-reading line at level ${input.sightLevel}.`,
      minutes: 1,
      href: '#/sight-reading',
      done: input.practicedToday.sight
    }
  ]

  const song = songStep(input)
  if (song) steps.push(song)

  const lesson = lessonStep(input)
  if (lesson) steps.push(lesson)
  return steps
}

function songStep(input: TodaysStepsInput): Step | undefined {
  const todayNo = dayNumber(input.today)
  if (todayNo === undefined) return undefined
  const titled = (songId: string) => input.songTitles.has(songId)
  // Runs of real days up to today, for songs that still have a title.
  const known = input.rows.filter((row) => {
    const number = dayNumber(row.day)
    return number !== undefined && number <= todayNo && titled(row.songId)
  })

  const practisedToday = input.practicedToday.songId
  let songId: string | undefined = practisedToday !== undefined && titled(practisedToday) ? practisedToday : undefined
  const done = songId !== undefined

  if (songId === undefined) {
    // Best pitch of each song in the last 14 days, Play along and Learn only.
    const bestBySong = new Map<string, number>()
    for (const row of known) {
      const number = dayNumber(row.day) as number
      if (!PLAYED_MODES.includes(row.mode) || number <= todayNo - FORTNIGHT) continue
      bestBySong.set(row.songId, Math.max(bestBySong.get(row.songId) ?? -Infinity, row.bestPitch))
    }
    const struggling = [...bestBySong].filter(([, best]) => best < STRUGGLE_BELOW).sort(([a, x], [b, y]) => x - y || byId(a, b))
    if (struggling.length > 0) {
      songId = struggling[0][0]
    } else {
      // The most recently played song, from any run.
      let newest: { songId: string; number: number } | undefined
      for (const row of known) {
        const number = dayNumber(row.day) as number
        if (!newest || number > newest.number || (number === newest.number && byId(row.songId, newest.songId) < 0)) {
          newest = { songId: row.songId, number }
        }
      }
      songId = newest?.songId
    }
  }
  if (songId === undefined) return undefined

  const best = bestThisFortnight(known, songId, todayNo)
  const reason = best !== undefined && best < STRUGGLE_BELOW ? `Best this fortnight: ${best}% of notes right.` : 'Your most recent song.'
  return {
    id: 'song',
    title: 'Work on a song',
    detail: `${input.songTitles.get(songId)}. ${reason}`,
    minutes: 3,
    href: songId === SAMPLE_SONG_ID ? '#/play' : `#/play/${songId}`,
    done
  }
}

function bestThisFortnight(rows: Pick<ProgressRow, 'songId' | 'day' | 'mode' | 'bestPitch'>[], songId: string, todayNo: number): number | undefined {
  let best: number | undefined
  for (const row of rows) {
    const number = dayNumber(row.day) as number
    if (row.songId !== songId || !PLAYED_MODES.includes(row.mode) || number <= todayNo - FORTNIGHT) continue
    best = best === undefined ? row.bestPitch : Math.max(best, row.bestPitch)
  }
  return best
}

function byId(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function lessonStep(input: TodaysStepsInput): Step | undefined {
  if (input.practicedToday.lesson) {
    return { id: 'lesson', title: 'A lesson', detail: 'Done today.', minutes: 1, href: '#/lessons', done: true }
  }
  const next = LESSONS.find((lesson) => !input.lessonsDone.has(lesson.id))
  if (!next) return undefined
  return { id: 'lesson', title: 'A lesson', detail: `${next.title}. ${next.summary}`, minutes: 1, href: `#/lessons/${next.id}`, done: false }
}
