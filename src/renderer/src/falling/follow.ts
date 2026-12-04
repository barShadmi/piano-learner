// Keeps the song clock close to the engine's song position while Listen mode plays.
// Pure TypeScript. No sound happens here.

/** The most the clock may be away from the engine before it is moved, in seconds. */
export const DRIFT_THRESHOLD_S = 0.02

/**
 * The clock position (in seconds) to move to, or undefined to leave the clock alone.
 * `engineMs` is where the engine says the song is, in milliseconds, or null when it plays nothing.
 * `speed` is the tempo as a fraction: the engine plays a slowed song in stretched time, so its position
 * is multiplied by the speed to get song time.
 * `loop` is the section (song seconds) the engine repeats on its own. Its position then wraps, so the distance to the
 * clock is measured the short way round the section: a clock a few ms past the wrap and an engine a few ms before it
 * are close, not a whole section apart. Otherwise a wrap seen from two sides would drag the clock across the section
 * (and past its end, which counts one more round).
 */
export function correction(
  clockS: number,
  engineMs: number | null,
  thresholdS: number = DRIFT_THRESHOLD_S,
  speed: number = 1,
  loop?: { startS: number; endS: number }
): number | undefined {
  if (engineMs === null) return undefined
  const engineS = (engineMs / 1000) * speed
  const length = loop === undefined ? 0 : loop.endS - loop.startS
  if (loop !== undefined && length > 0) {
    // The shortest signed way from the clock to the engine, around the section.
    let diff = (engineS - clockS) % length
    if (diff > length / 2) diff -= length
    else if (diff < -length / 2) diff += length
    return Math.abs(diff) > thresholdS ? clockS + diff : undefined
  }
  return Math.abs(clockS - engineS) > thresholdS ? engineS : undefined
}
