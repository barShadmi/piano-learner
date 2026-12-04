// Pure layout for the 88-key keyboard. No React here.
// Units: one white key is 1 wide. The 52 white keys span x 0 to 52.
import { noteName as sharpName } from '../../../shared/noteName'

export type KeyLayout = {
  note: number
  black: boolean
  // Left edge, in white-key units.
  x: number
  width: number
}

// Black pitch classes: C♯ 1, D♯ 3, F♯ 6, G♯ 8, A♯ 10.
const BLACK_PITCH_CLASSES = new Set([1, 3, 6, 8, 10])

// Small offsets so black keys sit where a real piano has them.
// Negative moves left, positive moves right.
const BLACK_OFFSET: Record<number, number> = {
  1: -0.1, // C♯
  3: 0.1, // D♯
  6: -0.1, // F♯
  8: 0, // G♯
  10: 0.1 // A♯
}

const BLACK_WIDTH = 0.6

export function isBlack(note: number): boolean {
  return BLACK_PITCH_CLASSES.has(((note % 12) + 12) % 12)
}

/** "C♯4" for MIDI 61. One argument only, so `.map(noteName)` never passes an index as the flats switch of the shared function. */
export const noteName = (note: number): string => sharpName(note)

export function keyboardLayout(first = 21, last = 108): KeyLayout[] {
  const keys: KeyLayout[] = []
  // Number of white keys placed so far. The next white key gets this index.
  let whiteCount = 0
  for (let note = first; note <= last; note++) {
    if (isBlack(note)) {
      // Black keys sit on the boundary between the white key before (index whiteCount - 1)
      // and the white key after (index whiteCount).
      const boundary = whiteCount
      const offset = BLACK_OFFSET[((note % 12) + 12) % 12]
      keys.push({
        note,
        black: true,
        x: boundary - BLACK_WIDTH / 2 + offset,
        width: BLACK_WIDTH
      })
    } else {
      keys.push({ note, black: false, x: whiteCount, width: 1 })
      whiteCount++
    }
  }
  return keys
}

const BY_NOTE = new Map(keyboardLayout().map((k) => [k.note, k] as const))

/** The middle of a key, in white-key units from the left edge of the full keyboard. A pitch off the 88 keys gives the nearest end key. */
export function keyCentre(note: number): number {
  const k = BY_NOTE.get(Math.max(21, Math.min(108, note)))!
  return k.x + k.width / 2
}
