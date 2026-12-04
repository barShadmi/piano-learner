// The drawing numbers of a fingertip, and the fan that keeps tips from overlapping. Pure: no React, no DOM.
// All in white-key units (one white key is 1 wide, a board is 5.5 tall).

/** One fingertip is this wide. */
export const FINGER_WIDTH = 0.8
/** Black keys end at 62% of the board, so the tips start just below them. */
export const FINGER_TOP = 3.45
/** Every tip is this tall: it holds the finger number and still ends above the letter of a lit key. */
export const FINGER_HEIGHT = 0.7
/** The R or L letter of a lit white key starts about here (16 px above the bottom plus 13 px of text, on keys about 23 px wide). */
export const LETTER_TOP = 4.2

/**
 * Where to draw fingertips whose keys are at `centres`: no two tips closer than `width` plus `gap`, in the same left-to-right order.
 * Tips already apart stay on their key; a crowd (a black key beside a white one, two fingers on one key) is spread sideways
 * about its own middle.
 */
export function fanTips(centres: readonly number[], width: number, gap = 0): number[] {
  const step = width + gap
  const order = centres.map((x, i) => i).sort((a, b) => centres[a] - centres[b] || a - b)
  const placed = new Array<number>(centres.length)
  let previous = -Infinity
  for (const i of order) {
    previous = Math.max(centres[i], previous + step)
    placed[i] = previous
  }
  // Pushing only moves tips to the right, so shift all back by the average push to stay over the keys.
  const push = centres.reduce((sum, x, i) => sum + (placed[i] - x), 0) / Math.max(1, centres.length)
  return placed.map((x) => x - push)
}
