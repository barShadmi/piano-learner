// Decides whether each black key is written as a sharp or a flat.
// The key decides when it has sharps or flats; in a key with none, the direction of the line does.
// Pure TypeScript: no screen code and no Node APIs.
import type { Note } from './song'

export type Spelling = 'sharp' | 'flat'

const BLACK = [1, 3, 6, 8, 10]

/** The first pitch before (or after) index i that differs from pitch, looking at the notes of one hand in order. */
function neighbour(pitches: number[], i: number, step: 1 | -1): number | undefined {
  for (let j = i + step; j >= 0 && j < pitches.length; j += step) if (pitches[j] !== pitches[i]) return pitches[j]
  return undefined
}

/** Maps note id to 'sharp' or 'flat' for every black-key note. White keys are left out. */
export function spellBlackKeys(notes: Note[], keyFifths: number): Record<string, Spelling> {
  const out: Record<string, Spelling> = {}
  if (keyFifths !== 0) {
    const side: Spelling = keyFifths < 0 ? 'flat' : 'sharp'
    for (const n of notes) if (BLACK.includes(n.pitch % 12)) out[n.id] = side
    return out
  }
  for (const hand of ['left', 'right'] as const) {
    const own = notes.filter((n) => n.hand === hand).sort((a, b) => a.start - b.start || a.pitch - b.pitch)
    const pitches = own.map((n) => n.pitch)
    own.forEach((n, i) => {
      if (!BLACK.includes(n.pitch % 12)) return
      const before = neighbour(pitches, i, -1)
      const after = neighbour(pitches, i, 1)
      // Where it goes decides when the next note is a semitone or a tone away: up is a sharp, down is a flat.
      // Otherwise the way it was reached decides, and with nothing before it, a sharp.
      if (after !== undefined && Math.abs(after - n.pitch) <= 2) out[n.id] = after > n.pitch ? 'sharp' : 'flat'
      else if (before !== undefined) out[n.id] = before < n.pitch ? 'sharp' : 'flat'
      else out[n.id] = 'sharp'
    })
  }
  return out
}
