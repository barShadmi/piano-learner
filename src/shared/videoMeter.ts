// Bar length, pickup and key for notes already placed in beats.
// Pure TypeScript: no screen code and no Node APIs.
import type { Note } from './song'

/** A non-zero bar offset or a 3/4 meter must beat the plain choice by this factor. */
const OFFSET_MARGIN = 1.25
const METER_MARGIN = 1.3
/** Each accidental in a key must save more than this share of the notes to be worth it. */
const KEY_COST = 0.02

/** How much a note says "a bar starts here": left hand and long notes count more. */
function downbeatWeight(n: Note): number {
  return 1 + (n.hand === 'left' ? 2 : 0) + (n.duration >= 2 ? 1 : 0)
}

/**
 * Picks the bar length (3 or 4 beats) and how many beats of pickup come before the first bar,
 * from where the left-hand and long notes start. When in doubt: 4/4 with no pickup.
 */
export function chooseMeter(notes: Note[], forced?: 3 | 4): { beats: 3 | 4; offset: number } {
  const total = notes.reduce((sum, n) => sum + downbeatWeight(n), 0)
  if (notes.length < 6) return { beats: forced ?? 4, offset: 0 }
  const fit = (beats: number): { offset: number; lift: number } => {
    const scores = Array.from({ length: beats }, (_, offset) =>
      notes.reduce((sum, n) => ((n.start + offset) % beats === 0 ? sum + downbeatWeight(n) : sum), 0)
    )
    let best = 0
    for (let o = 1; o < beats; o++) if (scores[o] > scores[best] * OFFSET_MARGIN) best = o
    return { offset: best, lift: (scores[best] * beats) / total }
  }
  if (forced !== undefined) return { beats: forced, offset: fit(forced).offset }
  const four = fit(4)
  const three = fit(3)
  return three.lift > four.lift * METER_MARGIN ? { beats: 3, offset: three.offset } : { beats: 4, offset: four.offset }
}

/** The key (sharps positive, flats negative) whose scale holds the most of the notes, simple keys first. */
export function guessKey(notes: Note[]): number {
  if (notes.length === 0) return 0
  let best = 0
  let bestCost = Infinity
  for (let fifths = -5; fifths <= 6; fifths++) {
    const tonic = (((fifths * 7) % 12) + 12) % 12
    const out = notes.filter((n) => !MAJOR_STEPS.includes((n.pitch - tonic + 120) % 12)).length
    const cost = out / notes.length + KEY_COST * Math.abs(fifths)
    if (cost < bestCost - 1e-9) {
      bestCost = cost
      best = fifths
    }
  }
  return best
}
const MAJOR_STEPS = [0, 2, 4, 5, 7, 9, 11]
