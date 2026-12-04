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
