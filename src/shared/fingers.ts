// Bar's own finger choices per song: a map from note id to finger (1..5), saved per song.
// Pure: no DOM, no Node APIs. The same style as hands.ts.

import type { Finger } from './song/types'

/** A map from note id to Bar's chosen finger. */
export type FingerMap = Record<string, Finger>

/** The part of localStorage we use. Any object with these two methods works. */
export interface FingersStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

const keyFor = (songId: string): string => `fingers:${songId}`

/** True for a whole number from 1 to 5. */
function isFinger(value: unknown): value is Finger {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5
}

/** Keep only the entries whose value is a finger. Returns a new object. */
function validEntries(source: Record<string, unknown>): FingerMap {
  const out: FingerMap = {}
  for (const [noteId, finger] of Object.entries(source)) {
    if (isFinger(finger)) out[noteId] = finger
  }
  return out
}

/** The saved fingers of a song. Missing or bad data gives an empty map; bad entries are dropped. */
export function loadFingers(storage: FingersStorage, songId: string): FingerMap {
  try {
    const raw = storage.getItem(keyFor(songId))
    if (raw === null) return {}
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
    return validEntries(parsed as Record<string, unknown>)
  } catch {
    return {}
  }
}

/** Save the fingers of a song. Only valid fingers are written. Storage errors are ignored. */
export function saveFingers(storage: FingersStorage, songId: string, map: FingerMap): void {
  try {
    storage.setItem(keyFor(songId), JSON.stringify(validEntries(map)))
  } catch {
    // Saving is a convenience; the app works without it.
  }
}

/** A new map with the finger of one note set. The map it is given is not changed. */
export function setFinger(map: FingerMap, noteId: string, finger: Finger): FingerMap {
  return Object.fromEntries([...Object.entries(map), [noteId, finger]])
}

/** A new map without the listed notes. The map it is given is not changed. */
export function clearFingers(map: FingerMap, noteIds: readonly string[]): FingerMap {
  const drop = new Set(noteIds)
  return Object.fromEntries(Object.entries(map).filter(([noteId]) => !drop.has(noteId)))
}
