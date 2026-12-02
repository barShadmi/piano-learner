// The clock of the piano's keys against the screen's clock. Pure: no React, no timers.

/** A key is never judged more than this long before it arrived (about the hit window), whatever its stamp says. */
export const MAX_AGE_S = 0.25
/** A key takes longer than this to arrive: never. A stamp further off than this is a bad stamp. */
export const MAX_TRANSIT_US = 5_000_000
const STEP_US = 300_000
/** A gap this close to the offset is "the same": it confirms a provisional offset. */
const CONFIRM_US = 20_000
const RUN = 3

/**
 * The smallest delivery gap seen (offset), and the runs of batches that were far above or far below it.
 * `provisional` means the offset came from a first batch or from a move down, so it may be too low (stamps from the
 * future): batches a little above it count towards setting it right, until one lands within 20 ms of it.
 */
export interface OffsetTrack {
  offset: number | undefined
  /** Batches in a row whose gap was more than STEP_US above the offset, and the smallest of those gaps. */
  high: number
  highMin: number
  /** Batches in a row whose gap was more than STEP_US below the offset, and the gap of those nearest the offset. */
  low: number
  lowMax: number
  provisional: boolean
  /** While provisional: batches in a row within the band but more than 20 ms above the offset, and the smallest gap. */
  above: number
  aboveMin: number
}

export const EMPTY_TRACK: OffsetTrack = { offset: undefined, high: 0, highMin: 0, low: 0, lowMax: 0, provisional: false, above: 0, aboveMin: 0 }

/**
 * The offset after one batch whose smallest gap is `gap`. The first batch calibrates it (provisionally). A key cannot
 * arrive before it was played, so a gap only a little below the offset lowers it; a big drop is a bad stamp and is ignored.
 * A gap above it is a slow batch and is ignored too, unless it stays above for RUN batches in a row: then the offset moves
 * towards it, at most STEP_US per batch. When it is more than 5 s off (a first batch with a bad stamp) it moves all the
 * way. The same rule, mirrored, recovers an offset that was set too high; a move down is provisional too. While the offset
 * is provisional, RUN batches in a row that are within the band but more than 20 ms above it set it to their smallest gap.
 */
export function nextOffset(track: OffsetTrack, gap: number): OffsetTrack {
  const o = track.offset
  if (o === undefined) return { ...EMPTY_TRACK, offset: gap, provisional: true }
  const d = gap - o
  if (d >= -STEP_US && d <= STEP_US) {
    if (track.provisional && d > CONFIRM_US) {
      const aboveMin = track.above === 0 ? gap : Math.min(track.aboveMin, gap)
      const above = track.above + 1
      if (above >= RUN) return { ...EMPTY_TRACK, offset: aboveMin, provisional: true }
      return { ...EMPTY_TRACK, offset: o, provisional: true, above, aboveMin }
    }
    return { ...EMPTY_TRACK, offset: Math.min(o, gap), provisional: false }
  }
  if (d > 0) {
    const highMin = track.high === 0 ? gap : Math.min(track.highMin, gap)
    const high = track.high + 1
    let offset = o
    if (high >= RUN) offset = highMin - o > MAX_TRANSIT_US ? highMin : Math.min(o + STEP_US, highMin)
    return { ...EMPTY_TRACK, offset, high, highMin, provisional: track.provisional }
  }
  // The gap nearest the offset (the largest) is the safe one to move to: a smaller one may be a worse stamp.
  const lowMax = track.low === 0 ? gap : Math.max(track.lowMax, gap)
  const low = track.low + 1
  let offset = o
  let provisional = track.provisional
  if (low >= RUN) {
    offset = o - lowMax > MAX_TRANSIT_US ? lowMax : Math.max(o - STEP_US, lowMax)
    provisional = true
  }
  return { ...EMPTY_TRACK, offset, low, lowMax, provisional }
}

export const usableStamp = (timeUs: number): boolean => Number.isFinite(timeUs) && timeUs > 0

/** How long ago a key was pressed, in seconds: 0 when the stamp or the offset cannot be trusted, never above MAX_AGE_S. */
export function keyAgeS(nowUs: number, offsetUs: number | undefined, timeUs: number): number {
  if (offsetUs === undefined || !usableStamp(timeUs)) return 0
  const transit = nowUs - offsetUs - timeUs
  // More than 5 s late is no delivery delay: the offset or the stamp is bad, so judge at arrival.
  if (!Number.isFinite(transit) || transit > MAX_TRANSIT_US) return 0
  return Math.min(Math.max(0, transit / 1e6), MAX_AGE_S)
}
