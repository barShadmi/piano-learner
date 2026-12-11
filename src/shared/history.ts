// The shapes shared by the history database (main process), the preload and the screens.

/** What happened to each note of a run and every wrong key, for the replay. Times are song seconds. */
export interface RunDetail {
  notes: { id: string; s: 'hit' | 'missed'; d?: number /* delta seconds, negative = early */ }[]
  wrong: { p: number /* pitch */; t: number /* song seconds */ }[]
}

/** One finished run, as the screen sends it. `score` is the run's score object (see score.ts), kept as JSON. */
export interface RunInput {
  songId: string
  mode: string
  hands: string
  tempoPercent: number
  score: unknown
  detail?: RunDetail
}

/** One saved run, newest first in a list. `at` is milliseconds since 1970. */
export interface HistoryRun {
  id: number
  songId: string
  mode: string
  hands: string
  tempoPercent: number
  at: number
  score: unknown
}

/** `detailDropped` is true when a detail was sent but could not be kept (too big or damaged); a run saved before replays has neither. */
export type HistoryRunDetail = HistoryRun & { detail?: RunDetail; detailDropped?: true }

/**
 * What the Progress screen reads: one row per song, local day, mode and hands, worked out by the database over every saved run
 * (no cap). `bestTiming` is missing when no run of the row has timing (Learn has none). `tempoOfBest` is the speed, in percent,
 * of the run with the most notes right (the faster one when two tie).
 */
export interface ProgressRow {
  songId: string
  /** YYYY-MM-DD in the local time zone of the offset that was asked for. */
  day: string
  mode: string
  hands: string
  runs: number
  bestPitch: number
  bestTiming?: number
  tempoOfBest: number
  /** The newest run of the row that has a replay, for the "Replay your last run" link. Missing when none has. */
  lastRunId?: number
}

/** `firstDays` holds each song's first practice day over all its saved runs, whatever the mode. */
export interface ProgressData {
  rows: ProgressRow[]
  firstDays: { songId: string; day: string }[]
}

/** Every saved setting, key to text. */
export type StorageSnapshot = Record<string, string>

/** The starts a saved setting's key may have: the lessons and meta notes, then the per-song settings and best runs. */
export const STORAGE_KEY_PREFIXES: readonly string[] = [
  'pianoLearner.',
  'meta.',
  'score:',
  'tempo:',
  'hands:',
  'loop:',
  'layout:',
  'fingers:'
]

/** True for a key that can be saved: text of 1 to 200 characters, no NUL character, starting with a known prefix. */
export function isStorageKey(key: unknown): key is string {
  return (
    typeof key === 'string' &&
    key.length >= 1 &&
    key.length <= 200 &&
    !key.includes('\u0000') &&
    STORAGE_KEY_PREFIXES.some((prefix) => key.startsWith(prefix))
  )
}
