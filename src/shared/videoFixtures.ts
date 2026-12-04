// Notes as a video scan reports them, for tests of the video import (not used by the app).
import type { VideoNote } from './video'

/** A tune of 8 bars at `bpm` in C: four right hand quarter notes a bar (one black key, B flat, reached from above) and two left hand half notes. */
export function scanNotes(bpm = 100): VideoNote[] {
  const beat = 60 / bpm
  const out: VideoNote[] = []
  const white = [72, 74, 76, 77, 79, 77, 76, 74]
  for (let bar = 0; bar < 8; bar++) {
    const b = bar * 4
    const quarter = [0, 1, 2, 3].map((i) => (bar === 3 && i === 3 ? 70 : white[(bar * 4 + i) % 8]))
    quarter.forEach((pitch, i) => out.push({ pitch, startS: 2 + (b + i) * beat, endS: 2 + (b + i + 0.9) * beat, hand: 'right' }))
    out.push({ pitch: 48, startS: 2 + b * beat, endS: 2 + (b + 1.9) * beat, hand: 'left' })
    out.push({ pitch: 55, startS: 2 + (b + 2) * beat, endS: 2 + (b + 3.9) * beat, hand: 'left' })
  }
  return out
}

/** Forty notes whose starts sit on no beat, so the tempo is only a guess (the same notes every time). */
export function messyNotes(): VideoNote[] {
  let seed = 7
  const next = (): number => {
    seed = (seed * 1664525 + 1013904223) % 4294967296
    return seed / 4294967296
  }
  return Array.from({ length: 40 }, (_, i) => {
    const startS = i * 0.37 + next() * 0.3
    return { pitch: 60 + (i % 7), startS, endS: startS + 0.09, hand: i % 5 === 0 ? ('left' as const) : ('right' as const) }
  })
}
