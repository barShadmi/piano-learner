// Sheet cursor: works out which note step the sheet cursor should be on.
// Pure TypeScript. No React, no OpenSheetMusicDisplay, no sound.

import type { Song } from '../../../shared/song/types'
import { secondsToBeat } from '../../../shared/songTime'

/**
 * Index of the last onset at or before `beat`.
 * 0 before the first onset (and for an empty list); the last index after the end.
 * `onsets` must be sorted ascending.
 */
export function stepAtBeat(onsets: number[], beat: number): number {
  let lo = 0
  let hi = onsets.length - 1
  let found = 0
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (onsets[mid] <= beat) {
      found = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return found
}

/** The song beat that is `seconds` into the song, using the song's tempo changes. */
export function beatAtSeconds(song: Song, seconds: number): number {
  // NaN and negative times count as the start of the song.
  if (Number.isNaN(seconds) || seconds < 0) return 0
  return secondsToBeat(song.tempos, seconds)
}

/**
 * How to move the sheet cursor from step `current` to step `target`.
 * Forward: advance by the difference. Backward (seek or restart): reset to the
 * first step, then advance `target` times.
 */
export function planCursor(current: number, target: number): { reset: boolean; advance: number } {
  if (target >= current) {
    return { reset: false, advance: target - current }
  }
  return { reset: true, advance: target }
}
