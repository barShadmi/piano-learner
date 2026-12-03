// The small pure rules behind the video calibration screen: key sizes, the guessed key boundaries,
// reading a note name, the colour under a click, and moving the keyboard box.
import { noteName } from '../../../shared/noteName'
import { HIGHEST_PITCH, LOWEST_PITCH, type Rgb } from '../../../shared/video'

export interface KeyPreset {
  keys: number
  first: number
  last: number
}

export const KEY_PRESETS: KeyPreset[] = [
  { keys: 88, first: 21, last: 108 },
  { keys: 76, first: 28, last: 103 },
  { keys: 61, first: 36, last: 96 },
  { keys: 49, first: 36, last: 84 }
]

export interface Box {
  left: number
  right: number
  top: number
  bottom: number
}

export type Edge = keyof Box

export interface GuessedKey {
  pitch: number
  black: boolean
  left: number
  right: number
}

const SEMITONE_OF_LETTER: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }

/** 'C4', 'c#4', 'C♯4' or 'Db3' as a MIDI number, or undefined when it is not a note name in 21..108 range of letters. */
export function parseNoteName(text: string): number | undefined {
  const match = /^([A-Ga-g])([#♯b♭]?)(-?\d)$/.exec(text.trim())
  if (match === null) return undefined
  let semitone = SEMITONE_OF_LETTER[match[1].toUpperCase()]
  if (match[2] === '#' || match[2] === '♯') semitone += 1
  else if (match[2] !== '') semitone -= 1
  return (Number(match[3]) + 1) * 12 + semitone
}

/** True when a pitch is in the range the video scan accepts. */
export function isScanPitch(pitch: number): boolean {
  return Number.isInteger(pitch) && pitch >= LOWEST_PITCH && pitch <= HIGHEST_PITCH
}

const BLACK_CLASSES = new Set([1, 3, 6, 8, 10])
export const isBlackPitch = (pitch: number): boolean => BLACK_CLASSES.has(((pitch % 12) + 12) % 12)

// How far a black key sits from the line between its two white keys, in white key widths.
// The same numbers as helper/keys.py: C# and F# lean left, D# and A# lean right, G# stays in the middle.
function blackShift(pitch: number): number {
  switch (((pitch % 12) + 12) % 12) {
    case 1:
      return -0.08
    case 3:
      return 0.08
    case 6:
      return -0.1
    case 10:
      return 0.1
    default:
      return 0
  }
}

const BLACK_WIDTH = 0.6

function whiteCount(first: number, last: number): number {
  let count = 0
  for (let pitch = first; pitch <= last; pitch++) if (!isBlackPitch(pitch)) count++
  return count
}

/** Where every key of the range probably is, across the box. White keys are equal; a black key sits on the boundary. */
export function guessKeys(box: Box, first: number, last: number): GuessedKey[] {
  const whites = Math.max(1, whiteCount(first, last))
  const white = (box.right - box.left) / whites
  const keys: GuessedKey[] = []
  let index = 0
  for (let pitch = first; pitch <= last; pitch++) {
    if (isBlackPitch(pitch)) {
      // The boundary is where the last white key ended. A black key first in the range starts at the box edge.
      const boundary = box.left + index * white
      const middle = boundary + blackShift(pitch) * white
      keys.push({ pitch, black: true, left: middle - (BLACK_WIDTH * white) / 2, right: middle + (BLACK_WIDTH * white) / 2 })
    } else {
      keys.push({ pitch, black: false, left: box.left + index * white, right: box.left + (index + 1) * white })
      index++
    }
  }
  return keys
}

/** A label like C4 for every C key, with the x position of the middle of that key. */
export function cLabels(box: Box, first: number, last: number): Array<{ text: string; x: number }> {
  return guessKeys(box, first, last)
    .filter((key) => !key.black && key.pitch % 12 === 0)
    .map((key) => ({ text: noteName(key.pitch), x: (key.left + key.right) / 2 }))
}

/** The mean colour of a square of `size` pixels around (x, y) in RGBA picture data. The square stays inside the picture. */
export function meanColour(data: Uint8ClampedArray, width: number, x: number, y: number, size = 5): Rgb {
  const height = Math.floor(data.length / 4 / width)
  const half = Math.floor(size / 2)
  const x0 = Math.max(0, Math.min(width - size, Math.round(x) - half))
  const y0 = Math.max(0, Math.min(height - size, Math.round(y) - half))
  const sum = [0, 0, 0]
  let count = 0
  for (let row = y0; row < Math.min(height, y0 + size); row++) {
    for (let col = x0; col < Math.min(width, x0 + size); col++) {
      const at = (row * width + col) * 4
      sum[0] += data[at]
      sum[1] += data[at + 1]
      sum[2] += data[at + 2]
      count++
    }
  }
  return [Math.round(sum[0] / count), Math.round(sum[1] / count), Math.round(sum[2] / count)]
}

const MIN_BOX = 8

/** Moves one edge of the box by `delta`, inside the picture and keeping the box at least 8 pixels big. */
export function moveEdge(box: Box, edge: Edge, delta: number, size: { width: number; height: number }): Box {
  const next = { ...box }
  const value = box[edge] + delta
  if (edge === 'left') next.left = Math.max(0, Math.min(box.right - MIN_BOX, value))
  else if (edge === 'right') next.right = Math.min(size.width, Math.max(box.left + MIN_BOX, value))
  else if (edge === 'top') next.top = Math.max(0, Math.min(box.bottom - MIN_BOX, value))
  else next.bottom = Math.min(size.height, Math.max(box.top + MIN_BOX, value))
  return next
}

/** A time in seconds as minutes and seconds, like 1:40. */
export function formatTime(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds))
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

/** The edge of the box closest to a point, for a click on the picture. */
export function nearestEdge(box: Box, x: number, y: number): Edge {
  const distances: Array<[Edge, number]> = [
    ['left', Math.abs(x - box.left)],
    ['right', Math.abs(x - box.right)],
    ['top', Math.abs(y - box.top)],
    ['bottom', Math.abs(y - box.bottom)]
  ]
  return distances.reduce((best, next) => (next[1] < best[1] ? next : best))[0]
}

/** The saved keyboard marks (video pixels) as a box on the picture, which is `scale` times the video size. */
export function boxFromCalibration(keyboard: Box, scale: number): Box {
  return {
    left: Math.round(keyboard.left * scale),
    right: Math.round(keyboard.right * scale),
    top: Math.round(keyboard.top * scale),
    bottom: Math.round(keyboard.bottom * scale)
  }
}

const COLOUR_STEP = 32

/** The colour that fills most of a picture (RGBA data), found on a coarse grid of colours and a sample of the pixels. */
export function mostCommonColour(data: Uint8ClampedArray): Rgb {
  const counts = new Map<number, { n: number; sum: [number, number, number] }>()
  const pixels = Math.floor(data.length / 4)
  const skip = Math.max(1, Math.floor(pixels / 20000))
  for (let p = 0; p < pixels; p += skip) {
    const at = p * 4
    const key =
      Math.floor(data[at] / COLOUR_STEP) * 64 + Math.floor(data[at + 1] / COLOUR_STEP) * 8 + Math.floor(data[at + 2] / COLOUR_STEP)
    const entry = counts.get(key) ?? { n: 0, sum: [0, 0, 0] }
    entry.n++
    entry.sum[0] += data[at]
    entry.sum[1] += data[at + 1]
    entry.sum[2] += data[at + 2]
    counts.set(key, entry)
  }
  let best: { n: number; sum: [number, number, number] } | undefined
  for (const entry of counts.values()) if (!best || entry.n > best.n) best = entry
  if (!best) return [0, 0, 0]
  return [Math.round(best.sum[0] / best.n), Math.round(best.sum[1] / best.n), Math.round(best.sum[2] / best.n)]
}

export type PickProblem = 'background' | 'white' | 'black' | 'other'

const NEAR_BACKGROUND = 40
const NEAR_OTHER_HAND = 60
const WHITE_FROM = 215
const BLACK_TO = 40

const distance = (a: Rgb, b: Rgb): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

/** What is wrong with a picked hand colour, or undefined when it can be used. */
export function checkHandPick(colour: Rgb, background: Rgb, otherHand: Rgb | undefined): PickProblem | undefined {
  if (colour.every((c) => c >= WHITE_FROM)) return 'white'
  if (colour.every((c) => c <= BLACK_TO)) return 'black'
  if (distance(colour, background) < NEAR_BACKGROUND) return 'background'
  if (otherHand && distance(colour, otherHand) < NEAR_OTHER_HAND) return 'other'
  return undefined
}
