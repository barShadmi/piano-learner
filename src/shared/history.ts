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
