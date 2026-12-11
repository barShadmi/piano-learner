// Pure maths for the Progress screen: the database's counts (one row per song, day, mode and hands) put into cards. No screen code here.
import type { ProgressData, ProgressRow } from './history'

/** One day of practice in one setup (a mode with one hands choice). `tempo` is the speed, in percent, of that day's best run. */
export interface SetupDay {
  day: string
  runs: number
  bestPitch: number
  bestTiming?: number
  tempo: number
}

/** One mode with one hands choice of one song. Learn and Play along are never mixed, nor are the hands. */
export interface SetupProgress {
  mode: string
  hands: string
  /** For example "Play along, both hands". */
  title: string
  runs: number
  bestPitch: number
  /** The speed of the day with the most notes right (the faster when two tie). */
  bestTempo: number
  days: SetupDay[]
  trend: string
  /** The newest run of this setup that has a replay (a number for the Replay screen), or none. */
  lastRunId?: number
}

/** One song's progress. `firstDay` is the song's true first practice day, `latestDay` its most recent. */
export interface SongProgress {
  songId: string
  title: string
  runs: number
  firstDay: string
  latestDay: string
  setups: SetupProgress[]
}

export const GONE_SONG_TITLE = 'A deleted song'

const MINUTE_MS = 60_000
const DAY_MS = 24 * 60 * MINUTE_MS

const zoneFormats = new Map<string, Intl.DateTimeFormat | undefined>()

/**
 * The calendar day (YYYY-MM-DD) of a moment in a named time zone such as "Europe/Berlin", with the offset that zone had at that
 * moment (so a daylight-saving change never moves a day). Undefined when the zone is not one this computer knows.
 */
export function dayInZone(at: number, timeZone: string): string | undefined {
  if (!zoneFormats.has(timeZone)) {
    try {
      zoneFormats.set(timeZone, new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }))
    } catch {
      zoneFormats.set(timeZone, undefined)
    }
  }
  const format = zoneFormats.get(timeZone)
  if (format === undefined || !Number.isFinite(at)) return undefined
  const parts = Object.fromEntries(format.formatToParts(at).map((part) => [part.type, part.value]))
  return `${parts.year}-${parts.month}-${parts.day}`
}

/**
 * The local day of a moment, as YYYY-MM-DD. `offsetMinutes` is how many minutes local time is behind UTC, the same number as
 * `Date.getTimezoneOffset()` gives (so 300 for New York in winter, -120 for a zone two hours ahead). It defaults to this computer's.
 */
export function dayOf(at: number, offsetMinutes: number = new Date(at).getTimezoneOffset()): string {
  return new Date(at - offsetMinutes * MINUTE_MS).toISOString().slice(0, 10)
}

const MODE_LABELS: Record<string, string> = { watch: 'Play along', learn: 'Learn' }
const HANDS_LABELS: Record<string, string> = { both: 'both hands', right: 'right hand', left: 'left hand' }

/** "Play along" for `watch`, "Learn" for `learn`; any other mode keeps its own name. */
export function modeLabel(mode: string): string {
  return MODE_LABELS[mode] ?? mode
}

/** "both hands", "right hand" or "left hand". */
export function handsLabel(hands: string): string {
  return HANDS_LABELS[hands] ?? hands
}

const MAX_TREND_DAYS = 3
const NO_TREND = 'Not enough days yet to see a trend.'
const SAME_POINTS = 2

// The day with the most notes right, the faster one when two tie.
function bestOf(days: SetupDay[]): SetupDay {
  return days.reduce((best, d) => (d.bestPitch > best.bestPitch || (d.bestPitch === best.bestPitch && d.tempo > best.tempo) ? d : best))
}

/**
 * A plain sentence about the change, from the best of the first days (up to 3) to the best of the latest days (up to 3), oldest
 * first in `days`. Only runs at the same or a higher speed are compared: a faster speed is told as a speed step (never "Down"),
 * a slower one as not comparable.
 */
export function trendWords(days: SetupDay[]): string {
  if (days.length < 2) return NO_TREND
  const count = Math.min(MAX_TREND_DAYS, Math.floor(days.length / 2))
  const first = bestOf(days.slice(0, count))
  const last = bestOf(days.slice(-count))
  if (last.tempo > first.tempo) return `Up from ${first.tempo}% to ${last.tempo}% speed.`
  if (last.tempo < first.tempo) return `You've been playing slower lately (${last.tempo}%, before ${first.tempo}%), so there is no trend yet.`
  const change = last.bestPitch - first.bestPitch
  if (Math.abs(change) <= SAME_POINTS) {
    return `About the same at ${last.tempo}% speed since your first days.`
  }
  const points = Math.abs(change)
  return `${change > 0 ? 'Up' : 'Down'} ${points} ${points === 1 ? 'point' : 'points'} at ${last.tempo}% speed since your first days.`
}

function byDay(a: { day: string }, b: { day: string }): number {
  return a.day < b.day ? -1 : a.day > b.day ? 1 : 0
}

// The newest replayable run of a setup, as an object to spread, or nothing. The rows' days only go up with time, and the database
// already took the newest run (latest time, then highest id) inside each day, so the latest day that has one holds the newest.
function lastRunOf(rows: ProgressRow[]): { lastRunId?: number } {
  const withRun = [...rows].sort(byDay).filter((row) => typeof row.lastRunId === 'number')
  const last = withRun[withRun.length - 1]
  return last === undefined ? {} : { lastRunId: last.lastRunId }
}

/** One entry per song that has rows, the song practised most recently first; inside, one setup per mode and hands, the most recent first. */
export function perSong(data: ProgressData, songs: { id: string; title: string }[]): SongProgress[] {
  const bySong = new Map<string, Map<string, ProgressRow[]>>()
  for (const row of data.rows) {
    const setups = bySong.get(row.songId) ?? new Map<string, ProgressRow[]>()
    const key = `${row.mode}\u0000${row.hands}`
    setups.set(key, [...(setups.get(key) ?? []), row])
    bySong.set(row.songId, setups)
  }
  const cards = [...bySong.entries()].map(([songId, setupMap]) => {
    const setups: SetupProgress[] = [...setupMap.values()].map((rows) => {
      const days: SetupDay[] = [...rows].sort(byDay).map((row) => ({
        day: row.day,
        runs: row.runs,
        bestPitch: row.bestPitch,
        ...(row.bestTiming === undefined ? {} : { bestTiming: row.bestTiming }),
        tempo: row.tempoOfBest
      }))
      const best = bestOf(days)
      return {
        mode: rows[0].mode,
        hands: rows[0].hands,
        title: `${modeLabel(rows[0].mode)}, ${handsLabel(rows[0].hands)}`,
        runs: days.reduce((sum, d) => sum + d.runs, 0),
        bestPitch: best.bestPitch,
        bestTempo: best.tempo,
        days,
        trend: trendWords(days),
        ...lastRunOf(rows)
      }
    })
    const latestOf = (setup: SetupProgress): string => setup.days[setup.days.length - 1].day
    setups.sort((a, b) => (latestOf(a) < latestOf(b) ? 1 : latestOf(a) > latestOf(b) ? -1 : a.title < b.title ? -1 : 1))
    const firstOfRows = setups.map((setup) => setup.days[0].day).sort()[0]
    const given = data.firstDays.find((entry) => entry.songId === songId)?.day
    return {
      songId,
      title: songs.find((song) => song.id === songId)?.title ?? GONE_SONG_TITLE,
      runs: setups.reduce((sum, setup) => sum + setup.runs, 0),
      firstDay: given !== undefined && given < firstOfRows ? given : firstOfRows,
      latestDay: setups.map(latestOf).sort().reverse()[0],
      setups
    }
  })
  return cards.sort((a, b) => (a.latestDay < b.latestDay ? 1 : a.latestDay > b.latestDay ? -1 : a.title < b.title ? -1 : 1))
}

/** How many of the last 7 days (today and the 6 before) had a run, and how many runs there were in them. */
export function weekSummary(rows: ProgressRow[], nowMs: number, offsetMinutes?: number): { days: number; runs: number } {
  const today = dayOf(nowMs, offsetMinutes)
  const first = dayOf(nowMs - 6 * DAY_MS, offsetMinutes)
  const practised = new Set<string>()
  let count = 0
  for (const row of rows) {
    if (row.day < first || row.day > today) continue
    practised.add(row.day)
    count += row.runs
  }
  return { days: practised.size, runs: count }
}
