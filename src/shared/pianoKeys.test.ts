import { describe, expect, it } from 'vitest'
import { isBlack } from './pianoKeys'

describe('isBlack', () => {
  it('is true for the five black keys of every octave and false for the white keys', () => {
    expect([60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71].map(isBlack)).toEqual([false, true, false, true, false, false, true, false, true, false, true, false])
    expect(isBlack(22)).toBe(true) // A♯0, the lowest black key
    expect(isBlack(21)).toBe(false)
  })
  it('works for a pitch below 0 too', () => {
    expect(isBlack(-11)).toBe(true) // C♯ an octave under 0
  })
})
