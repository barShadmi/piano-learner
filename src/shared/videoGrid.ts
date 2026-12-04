// Finds the beat grid in note start times and groups chords.
// Pure TypeScript: no screen code and no Node APIs.
import type { Hand } from './song'
import type { VideoNote } from './video'

/** Notes of one hand that start this close together (seconds) are one chord. */
const CHORD_WINDOW_S = 0.055

export interface Cluster {
  hand: Hand
  time: number
  members: VideoNote[]
}

/** Groups notes of one hand whose starts are almost the same, so a chord is quantised as one. */
export function clusterChords(notes: VideoNote[]): Cluster[] {
  const clusters: Cluster[] = []
  for (const hand of ['left', 'right'] as const) {
    const own = notes.filter((n) => n.hand === hand).sort((a, b) => a.startS - b.startS)
    let current: VideoNote[] = []
    const flush = (): void => {
      if (current.length === 0) return
      const time = current.reduce((sum, n) => sum + n.startS, 0) / current.length
      clusters.push({ hand, time, members: current })
      current = []
    }
    for (const n of own) {
      if (current.length > 0 && n.startS - current[0].startS > CHORD_WINDOW_S) flush()
      current.push(n)
    }
    flush()
  }
  return clusters.sort((a, b) => a.time - b.time)
}

export interface Fit {
  /** Time of a grid line, seconds */
  phase: number
  /** Mean distance to the nearest grid line, as a share of the grid step (0..0.5) */
  error: number
}

/** Best grid of the given step for these times: the typical phase, and how far notes are off it. */
export function fitGrid(times: number[], step: number): Fit {
  let sin = 0
  let cos = 0
  for (const t of times) {
    const a = (2 * Math.PI * t) / step
    sin += Math.sin(a)
    cos += Math.cos(a)
  }
  const phase = ((Math.atan2(sin, cos) / (2 * Math.PI)) * step + step) % step
  let total = 0
  for (const t of times) {
    const k = Math.round((t - phase) / step)
    total += Math.abs(t - phase - k * step) / step
  }
  return { phase, error: total / times.length }
}
