// Pure maths for the Progress screen: saved runs grouped by day and by song. No screen code here.
import type { HistoryRun } from './history'

/** One day of practice (of one song, or of all songs). `day` is YYYY-MM-DD in the local time zone. */
export type Day = {
  day: string
  runs: number
  bestPitch: number
  bestTiming?: number
}

/** One song's progress. `change` is the best of the latest day minus the best of the first day. */
export interface SongProgress {
  songId: string
  title: string
  runs: number
  firstPitch: number
  latestPitch: number
  bestPitch: number
  change: number
  days: Day[]
}

export const GONE_SONG_TITLE = 'A song that is gone'

const MINUTE_MS = 60_000
const DAY_MS = 24 * 60 * MINUTE_MS

/**
 * The local day of a moment, as YYYY-MM-DD. `offsetMinutes` is how many minutes local time is behind UTC, the same number as
 * `Date.getTimezoneOffset()` gives (so 300 for New York in winter, -120 for a zone two hours ahead). It defaults to this computer's.
 */
export function dayOf(at: number, offsetMinutes: number = new Date(at).getTimezoneOffset()): string {
  return new Date(at - offsetMinutes * MINUTE_MS).toISOString().slice(0, 10)
}

interface ReadScore {
  pitch: number
  timing?: number
}

// A run's score, or undefined when it is not an object with numeric pitchPercent, total and hit.
function readScore(score: unknown): ReadScore | undefined {
  if (typeof score !== 'object' || score === null) return undefined
  const s = score as Record<string, unknown>
  if (typeof s.pitchPercent !== 'number' || typeof s.total !== 'number' || typeof s.hit !== 'number') return undefined
  return typeof s.timingPercent === 'number' ? { pitch: s.pitchPercent, timing: s.timingPercent } : { pitch: s.pitchPercent }
}

/** Runs grouped by local day, oldest day first. Runs with an unreadable score are skipped. */
export function perDay(runs: HistoryRun[], offsetMinutes?: number): Day[] {
  const days = new Map<string, Day>()
  for (const run of runs) {
    const score = readScore(run.score)
    if (score === undefined) continue
    const key = dayOf(run.at, offsetMinutes)
    const day = days.get(key) ?? { day: key, runs: 0, bestPitch: score.pitch }
    day.runs += 1
    day.bestPitch = Math.max(day.bestPitch, score.pitch)
    if (score.timing !== undefined) day.bestTiming = Math.max(day.bestTiming ?? score.timing, score.timing)
    days.set(key, day)
  }
  return [...days.values()].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
}

/** One entry per song that has readable runs, the song with the most recent run first. */
export function perSong(runs: HistoryRun[], songs: { id: string; title: string }[], offsetMinutes?: number): SongProgress[] {
  const bySong = new Map<string, { runs: HistoryRun[]; latest: number }>()
  for (const run of runs) {
    if (readScore(run.score) === undefined) continue
    const entry = bySong.get(run.songId) ?? { runs: [], latest: run.at }
    entry.runs.push(run)
    entry.latest = Math.max(entry.latest, run.at)
    bySong.set(run.songId, entry)
  }
  return [...bySong.entries()]
    .sort((a, b) => b[1].latest - a[1].latest)
    .map(([songId, entry]) => {
      const days = perDay(entry.runs, offsetMinutes)
      const firstPitch = days[0].bestPitch
      const latestPitch = days[days.length - 1].bestPitch
      return {
        songId,
        title: songs.find((song) => song.id === songId)?.title ?? GONE_SONG_TITLE,
        runs: days.reduce((sum, day) => sum + day.runs, 0),
        firstPitch,
        latestPitch,
        bestPitch: Math.max(...days.map((day) => day.bestPitch)),
        change: latestPitch - firstPitch,
        days
      }
    })
}

/** How many of the last 7 days (today and the 6 before) had a run, and how many runs there were in them. */
export function weekSummary(runs: HistoryRun[], nowMs: number, offsetMinutes?: number): { days: number; runs: number } {
  const today = dayOf(nowMs, offsetMinutes)
  const first = dayOf(nowMs - 6 * DAY_MS, offsetMinutes)
  const practised = new Set<string>()
  let count = 0
  for (const run of runs) {
    if (readScore(run.score) === undefined) continue
    const day = dayOf(run.at, offsetMinutes)
    if (day < first || day > today) continue
    practised.add(day)
    count += 1
  }
  return { days: practised.size, runs: count }
}

/** A plain sentence about the change since the first day. */
export function trendWords(change: number, days: number): string {
  if (days < 2) return 'Not enough days yet to see a trend.'
  if (Math.abs(change) <= 2) return 'About the same since your first day.'
  const points = Math.abs(change)
  return `${change > 0 ? 'Up' : 'Down'} ${points} ${points === 1 ? 'point' : 'points'} since your first day.`
}
