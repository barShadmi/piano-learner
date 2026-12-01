// Picks the text and size of the label on a falling note. Pure TypeScript, so it is unit tested.
// The hand is always in the text (R or L), so the hand is never shown by colour alone.
import type { Finger, Hand } from '../../../shared/song/types'

export type LabelSizes = {
  /** Larger font size in px (the --text-md token). */
  md: number
  /** Smaller font size in px (the --text-sm token). It is the floor. */
  sm: number
  /** Gap from the note's bottom edge in px (the --space-1 token). */
  inset: number
  /** How wide a text is at a font size, in px. */
  textWidth: (text: string, size: number) => number
}

export type Mark =
  // `stripe` is set when the text is the finger digit alone (hand and finger did not fit the lane): the hand is then shown
  // by an edge stripe on its own side, and the digit sits in the room left beside the stripe.
  | { kind: 'label'; text: string; size: number; stripe?: Hand }
  // Too small for any text: an edge stripe shows the hand (right edge for right, left edge for left).
  // A short note with a finger also shows the finger digit just above its box (the hand stays in the stripe).
  | { kind: 'stripe'; side: Hand; digit?: { text: string; size: number } }

// Built once so choosing a label never makes a new string.
const FULL: Record<Hand, readonly string[]> = {
  right: ['R', 'R1', 'R2', 'R3', 'R4', 'R5'],
  left: ['L', 'L1', 'L2', 'L3', 'L4', 'L5']
}

/** The thin hand stripe beside a digit-alone label: it lies on the box edge, so the digit keeps the rest of the width.
 *  A 2 px line width, like the hit mark's line: there is no hairline token, and it is not a spacing. */
export const DIGIT_STRIPE_PX = 2

/** How far from its own edge a hand stripe reaches into a note `width` px wide (the stripe and the gap before it). */
export function stripeBand(width: number, inset: number): number {
  return Math.min(inset, width / 3) * 1.5
}

/**
 * Tries, in order: hand and finger at the larger size, then at the smaller size. A note with a finger whose lane is too
 * narrow for that shows the finger digit alone inside the box, with the hand edge stripe beside it. A note with no finger
 * shows the hand letter alone (larger, then smaller size). Otherwise an edge stripe, so the hand is never colour alone.
 * A stripe note that has a finger also gets its digit above the box, when the digit fits the lane width and `roomAbove`
 * (the free px between this note's top and the note above it in the same lane) holds the digit and its gap.
 */
export function chooseLabel(
  hand: Hand,
  finger: Finger | undefined,
  width: number,
  height: number,
  sizes: LabelSizes,
  roomAbove: number = Number.POSITIVE_INFINITY
): Mark {
  const letter = FULL[hand][0]
  const full = finger === undefined ? letter : FULL[hand][finger]
  const sizeList = [sizes.md, sizes.sm]
  for (const size of sizeList) {
    if (size + sizes.inset <= height && sizes.textWidth(full, size) <= width) return { kind: 'label', text: full, size }
  }
  if (finger !== undefined) {
    const digit = String(finger)
    const free = width - DIGIT_STRIPE_PX
    // Only the two type token sizes: if the smaller one does not fit inside, the digit goes above the box instead.
    for (const size of sizeList) {
      if (size + sizes.inset <= height && sizes.textWidth(digit, size) <= free) return { kind: 'label', text: digit, size, stripe: hand }
    }
    if (sizes.sm + sizes.inset <= roomAbove && sizes.textWidth(digit, sizes.sm) <= width) {
      return { kind: 'stripe', side: hand, digit: { text: digit, size: sizes.sm } }
    }
  }
  return { kind: 'stripe', side: hand }
}

/** For each note (in start order): the seconds between its end and the start of the next note of the same pitch. Infinity for the last of a pitch. */
export function gapsAbove(notes: readonly { pitch: number; startS: number; endS: number }[]): Float64Array {
  const gaps = new Float64Array(notes.length)
  const nextStart = new Map<number, number>()
  for (let i = notes.length - 1; i >= 0; i--) {
    const n = notes[i]
    const next = nextStart.get(n.pitch)
    gaps[i] = next === undefined ? Number.POSITIVE_INFINITY : Math.max(0, next - n.endS)
    nextStart.set(n.pitch, n.startS)
  }
  return gaps
}
