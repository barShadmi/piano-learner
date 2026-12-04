// Where each hand is over the keys at one moment of a song, and which finger is down. Pure: no DOM, no React.
// The notes must already have fingers (the screen gives it the suggested fingering from fingerSong).
import type { Finger, Hand } from './song/types'
import type { NoteTiming } from './timedNotes'

/** A hand looks at the notes that sound now or start within this many seconds. */
export const WINDOW_S = 0.6

const LOWEST_PITCH = 21
const HIGHEST_PITCH = 108
const FINGERS: readonly Finger[] = [1, 2, 3, 4, 5]
const BLACK = new Set([1, 3, 6, 8, 10])

export interface HandPose {
  hand: Hand
  /** The pitch under the thumb. */
  anchorPitch: number
  /** Always five fingers, thumb first. `pressed` is true while the finger's own note is sounding. */
  fingers: { finger: Finger; pitch: number; pressed: boolean }[]
  /** True when no note of this hand is near: the hand stays where it was and is drawn dimmed. */
  resting: boolean
}

export type HandPoses = { right?: HandPose; left?: HandPose }

const isBlack = (pitch: number): boolean => BLACK.has(((pitch % 12) + 12) % 12)
const clamp = (pitch: number): number => Math.max(LOWEST_PITCH, Math.min(HIGHEST_PITCH, pitch))

/** `steps` white keys up (or down when negative) from a pitch, kept on the 88 keys. A black key counts as the gap above it. */
function whiteSteps(pitch: number, steps: number): number {
  const way = steps < 0 ? -1 : 1
  let at = pitch
  for (let i = 0; i < Math.abs(steps); i++) {
    do {
      at += way
    } while (isBlack(at) && at >= LOWEST_PITCH && at <= HIGHEST_PITCH)
    if (at < LOWEST_PITCH || at > HIGHEST_PITCH) return clamp(at)
  }
  return clamp(at)
}

/** The note each finger plays in the window: a sounding note first, then the earliest start, then the lowest pitch. */
function noteByFinger(notes: readonly NoteTiming[], hand: Hand, atS: number): Map<Finger, { pitch: number; sounding: boolean }> {
  const near = notes
    .filter((n) => n.hand === hand && n.finger !== undefined && n.endS > atS && n.startS <= atS + WINDOW_S)
    .map((n) => ({ n, sounding: n.startS <= atS }))
    .sort((a, b) => Number(b.sounding) - Number(a.sounding) || a.n.startS - b.n.startS || a.n.pitch - b.n.pitch)
  const found = new Map<Finger, { pitch: number; sounding: boolean }>()
  for (const { n, sounding } of near) {
    if (!found.has(n.finger!)) found.set(n.finger!, { pitch: n.pitch, sounding })
  }
  return found
}

function poseOf(hand: Hand, known: Map<Finger, { pitch: number; sounding: boolean }>): HandPose {
  // The right thumb is the lowest finger, the left thumb the highest.
  const way = hand === 'right' ? 1 : -1
  const at = new Map<Finger, number>()
  for (const [finger, own] of known) at.set(finger, clamp(own.pitch))
  const taken = new Set(at.values())
  const ks = [...known.keys()].sort((x, y) => x - y)

  // Fingers between two known fingers go on the keys between their notes, white keys first, from the lower finger's side.
  for (let i = 0; i + 1 < ks.length; i++) {
    const a = ks[i]
    const b = ks[i + 1]
    if (b - a < 2) continue
    const pa = at.get(a)!
    const pb = at.get(b)!
    const step = pb > pa ? 1 : -1
    const between: number[] = []
    for (let pitch = pa + step; pitch !== pb && between.length < 100; pitch += step) between.push(pitch)
    const whites = between.filter((pitch) => !isBlack(pitch))
    const room = whites.length >= b - a - 1 ? whites : between
    for (let f = a + 1; f < b; f++) {
      const pitch = room.length > 0 ? room[Math.min(f - a - 1, room.length - 1)] : pa
      at.set(f as Finger, pitch)
      taken.add(pitch)
    }
  }

  // Fingers beyond the outermost known fingers step outwards on the white keys, skipping pitches already used.
  const outwards = (from: Finger, to: Finger, dir: number): void => {
    let pitch = at.get(from)!
    for (let f = from + dir; f >= 1 && f <= 5 && f !== to + dir; f += dir) {
      let next = whiteSteps(pitch, dir * way)
      while (taken.has(next) && next !== pitch && next > LOWEST_PITCH && next < HIGHEST_PITCH) next = whiteSteps(next, dir * way)
      at.set(f as Finger, next)
      taken.add(next)
      pitch = next
    }
  }
  outwards(ks[0], 1, -1)
  outwards(ks[ks.length - 1], 5, 1)

  const fingers = FINGERS.map((finger) => ({ finger, pitch: at.get(finger)!, pressed: known.get(finger)?.sounding ?? false }))
  return { hand, anchorPitch: fingers[0].pitch, fingers, resting: false }
}

function restOf(prev: HandPose): HandPose {
  return { ...prev, fingers: prev.fingers.map((f) => ({ ...f, pressed: false })), resting: true }
}

/**
 * The pose of each hand at `atS` seconds. A hand that has a note sounding or starting within WINDOW_S sits over those
 * notes. A hand with none stays at its pose in `prev` (dimmed), or is left out when there is no previous pose.
 */
export function handPoses(notes: readonly NoteTiming[], atS: number, prev?: HandPoses): HandPoses {
  const out: HandPoses = {}
  for (const hand of ['right', 'left'] as const) {
    const known = noteByFinger(notes, hand, atS)
    if (known.size > 0) out[hand] = poseOf(hand, known)
    else if (prev?.[hand]) out[hand] = restOf(prev[hand])
  }
  return out
}
