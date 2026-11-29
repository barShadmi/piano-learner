// What the main process and the screens say to each other while Claude makes simpler versions of a
// song: the plain texts, the progress events and the replies. Pure: no DOM, no Node APIs.
import { BAD_REQUEST } from './scans'
import type { SimplifyLevel } from './simplify'
import { isSongId } from './songs'

export const SIMPLIFY_SONG_NOT_FOUND = 'This song could not be found.'
export const SIMPLIFY_ALREADY_RUNNING =
  'Simpler versions are already being made. Stop that first, or wait until it is done.'
export const SIMPLIFY_NOTHING_TO_DO = 'This song already has both simpler versions.'
export const SIMPLIFY_NOT_STARTED = 'The simpler versions could not be started.'
export const SIMPLIFY_ORIGINAL_GONE =
  'The original of this song is gone, so simpler versions cannot be made.'
export const SIMPLIFY_SONG_GONE = 'The song was removed, so the simpler versions were not made.'
export const SIMPLIFY_TOO_LONG = 'This song is too long to simplify.'

/** How a level is named on the screen. */
export const SIMPLIFY_LEVEL_NAMES: Record<SimplifyLevel, string> = {
  melody: 'Melody',
  'melody-bass': 'Melody and bass'
}

/** Why a run ended. 'failed' means at least one level could not be made (the others were kept). */
export type SimplifyEndReason = 'done' | 'failed' | 'stopped' | 'limit' | 'not-signed-in' | 'error'

/** What the main process tells the window while Claude works. `position` counts from 1. */
export type SimplifyProgress =
  | { type: 'level'; songId: string; level: SimplifyLevel; position: number; total: number }
  | {
      type: 'result'
      songId: string
      level: SimplifyLevel
      status: 'saved' | 'skipped'
      /** Why a level was skipped, in plain words. */
      message?: string
    }
  | { type: 'end'; songId: string; reason: SimplifyEndReason; message: string }

/** How a run ended, kept so a screen that was away can still show it. */
export interface SimplifyLast {
  songId: string
  reason: SimplifyEndReason
  message: string
}

export type SimplifyStartReply =
  | { ok: true; /** The levels this run will make, in order. */ levels: SimplifyLevel[] }
  | { ok: false; error: string }

export type SimplifyStopReply = { ok: true }

export type SimplifyStatusReply =
  | { running: false; last?: SimplifyLast }
  | { running: true; songId: string; level: SimplifyLevel; position: number; total: number }

export type CheckedSimplifyStart = { ok: true; songId: string } | { ok: false; error: string }

/** Checks the request to start: an object with a song id (a UUID). Nothing else in it is used. */
export function checkSimplifyStart(input: unknown): CheckedSimplifyStart {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { ok: false, error: BAD_REQUEST }
  }
  const { songId } = input as { songId?: unknown }
  if (!isSongId(songId)) return { ok: false, error: SIMPLIFY_SONG_NOT_FOUND }
  return { ok: true, songId }
}
