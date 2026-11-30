// What Bar sees while he practises: the falling notes, the sheet, or both, and saving the choice
// per song. Pure: no DOM, no Node APIs.

/** Falling notes only, the sheet only, or the sheet above the falling notes. */
export type PlayLayout = 'falling' | 'sheet' | 'both'

/** The part of localStorage we use. Any object with these two methods works. */
export interface LayoutStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export const DEFAULT_LAYOUT: PlayLayout = 'falling'

const LAYOUTS: readonly PlayLayout[] = ['falling', 'sheet', 'both']

const keyFor = (songId: string): string => `layout:${songId}`

/** The saved layout for a song. Missing or bad data gives the falling notes. */
export function loadLayout(storage: LayoutStorage, songId: string): PlayLayout {
  try {
    const raw = storage.getItem(keyFor(songId))
    return LAYOUTS.includes(raw as PlayLayout) ? (raw as PlayLayout) : DEFAULT_LAYOUT
  } catch {
    return DEFAULT_LAYOUT
  }
}

/** Save the layout for a song. Storage errors are ignored. */
export function saveLayout(storage: LayoutStorage, songId: string, layout: PlayLayout): void {
  try {
    storage.setItem(keyFor(songId), layout)
  } catch {
    // Saving is a convenience; the app works without it.
  }
}
