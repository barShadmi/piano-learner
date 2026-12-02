// The shapes shared by the history database (main process), the preload and the screens.

/** One finished run, as the screen sends it. `score` is the run's score object (see score.ts), kept as JSON. */
export interface RunInput {
  songId: string
  mode: string
  hands: string
  tempoPercent: number
  score: unknown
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
