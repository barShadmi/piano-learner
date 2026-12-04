// Where each hand is over the keys at one moment of a song, and which finger is down. Pure: no DOM, no React.
// The notes must already have fingers (the screen gives it the suggested fingering from fingerSong).
import { isBlack } from './pianoKeys'
import type { Finger, Hand } from './song/types'
import type { NoteTiming } from './timedNotes'

/** A hand looks at the notes that sound now or start within this many seconds. */
export const WINDOW_S = 0.6

const LOWEST_PITCH = 21
const HIGHEST_PITCH = 108
const FINGERS: readonly Finger[] = [1, 2, 3, 4, 5]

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

// A song's notes in start order, with its longest note, worked out once per notes array (the array is not changed while it is played).
interface Index {
  sorted: readonly NoteTiming[]
  maxLength: number
}
const indexes = new WeakMap<readonly NoteTiming[], Index>()

function indexOf(notes: readonly NoteTiming[]): Index {
  const known = indexes.get(notes)
  if (known) return known
  let ordered = true
  let maxLength = 0
  for (let i = 0; i < notes.length; i++) {
    if (i > 0 && notes[i].startS < notes[i - 1].startS) ordered = false
    maxLength = Math.max(maxLength, notes[i].endS - notes[i].startS)
  }
  const made: Index = { sorted: ordered ? notes : [...notes].sort((a, b) => a.startS - b.startS), maxLength }
  indexes.set(notes, made)
  return made
}

/** The first index whose note starts after `s` (binary search on the start-ordered notes). */
function firstStartingAfter(notes: readonly NoteTiming[], s: number): number {
  let low = 0
  let high = notes.length
  while (low < high) {
    const mid = (low + high) >> 1
    if (notes[mid].startS > s) high = mid
    else low = mid + 1
  }
  return low
}

/** The first index whose note starts at `s` or later. */
function firstStartingFrom(notes: readonly NoteTiming[], s: number): number {
  let low = 0
  let high = notes.length
  while (low < high) {
    const mid = (low + high) >> 1
    if (notes[mid].startS >= s) high = mid
    else low = mid + 1
  }
  return low
}

/** The notes that sound at `atS` or start within WINDOW_S: only the part of the song that can matter is read. */
function windowOf(notes: readonly NoteTiming[], atS: number): NoteTiming[] {
  const { sorted, maxLength } = indexOf(notes)
  const from = firstStartingFrom(sorted, atS - maxLength)
  const to = firstStartingAfter(sorted, atS + WINDOW_S)
  const near: NoteTiming[] = []
  for (let i = from; i < to; i++) if (sorted[i].endS > atS) near.push(sorted[i])
  return near
}

/** The note each finger plays in the window: a sounding note first, then the earliest start, then the lowest pitch. */
function noteByFinger(near: readonly NoteTiming[], hand: Hand, atS: number): Map<Finger, { pitch: number; sounding: boolean }> {
  const ranked = near
    .filter((n) => n.hand === hand && n.finger !== undefined)
    .map((n) => ({ n, sounding: n.startS <= atS }))
    .sort((a, b) => Number(b.sounding) - Number(a.sounding) || a.n.startS - b.n.startS || a.n.pitch - b.n.pitch)
  const found = new Map<Finger, { pitch: number; sounding: boolean }>()
  for (const { n, sounding } of ranked) {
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
    // Keys a known finger (or an earlier one) already has are not free.
    const free = between.filter((pitch) => !taken.has(pitch))
    const whites = free.filter((pitch) => !isBlack(pitch))
    const need = b - a - 1
    const room = whites.length >= need ? whites : free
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
  const near = windowOf(notes, atS)
  for (const hand of ['right', 'left'] as const) {
    const known = noteByFinger(near, hand, atS)
    if (known.size > 0) out[hand] = poseOf(hand, known)
    else if (prev?.[hand]) out[hand] = restOf(prev[hand])
  }
  return out
}
