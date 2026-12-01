import { describe, expect, it } from 'vitest'
import { chooseLabel, gapsAbove, type Mark } from './label'

// A pretend font: every character is 0.5 of the font size wide.
const textWidth = (text: string, size: number): number => text.length * size * 0.5
const text = (m: Mark): string | undefined => (m.kind === 'label' ? m.text : undefined)
const sizes = { md: 16, sm: 12, inset: 4, textWidth }

describe('chooseLabel', () => {
  it('shows hand and finger at the larger size on a wide, tall note', () => {
    expect(chooseLabel('right', 3, 40, 60, sizes)).toEqual({
      kind: 'label',
      text: 'R3',
      size: 16
    })
  })
  it('gives the same finger a different text for each hand', () => {
    expect(text(chooseLabel('right', 3, 40, 60, sizes))).toBe('R3')
    expect(text(chooseLabel('left', 3, 40, 60, sizes))).toBe('L3')
  })
  it('shows only the hand letter when there is no finger', () => {
    expect(text(chooseLabel('left', undefined, 40, 60, sizes))).toBe('L')
  })
  it('drops to the smaller size before it drops the finger', () => {
    // R3 at 16 needs 16 px, at 12 needs 12 px.
    expect(chooseLabel('right', 3, 14, 60, sizes)).toEqual({
      kind: 'label',
      text: 'R3',
      size: 12
    })
  })
  describe('with the real digit width (0.62 em) and a thin edge stripe', () => {
    const real = { md: 15, sm: 13, inset: 4, textWidth: (t: string, size: number) => t.length * size * 0.62 }
    it('shows hand and finger in a 20 px lane (R3 at 15 px is 18.6 px wide)', () => {
      expect(chooseLabel('right', 3, 20, 60, real)).toEqual({ kind: 'label', text: 'R3', size: 15 })
    })
    it('shows the digit inside a 14 px lane (a black key at 1280 wide)', () => {
      // 14 - 2 px stripe = 12 px left: a 15 px digit is 9.3 px wide and fits.
      expect(chooseLabel('left', 3, 14, 60, real)).toEqual({ kind: 'label', text: '3', size: 15, stripe: 'left' })
    })
    it('shows the digit inside an 11 px lane (a black key at 1024 wide) at the smaller token size', () => {
      // 11 - 2 = 9 px left: 15 px (9.3) does not fit, 13 px (8.06) does.
      expect(chooseLabel('right', 3, 11, 60, real)).toEqual({ kind: 'label', text: '3', size: 13, stripe: 'right' })
    })
    it('puts the digit above the box, not at a made-up size, when even the smallest token does not fit inside', () => {
      // 9 - 2 = 7 px left: the smallest size (13 px) is 8.06 px wide.
      expect(chooseLabel('right', 3, 9, 60, real)).toEqual({ kind: 'stripe', side: 'right', digit: { text: '3', size: 13 } })
      expect(chooseLabel('right', 3, 6, 60, real)).toEqual({ kind: 'stripe', side: 'right' })
    })
    it('only ever returns a font size that is one of the two type token sizes', () => {
      const allowed = new Set([real.md, real.sm])
      for (const hand of ['right', 'left'] as const) {
        for (const finger of [undefined, 1, 2, 3, 4, 5] as const) {
          for (let w = 0; w <= 60; w++) {
            for (let h = 0; h <= 60; h += 2) {
              const m = chooseLabel(hand, finger, w, h, real)
              if (m.kind === 'label') expect(allowed.has(m.size)).toBe(true)
              else if (m.digit) expect(allowed.has(m.digit.size)).toBe(true)
            }
          }
        }
      }
    })
  })
  it('never shows the hand letter alone for a note that has a finger', () => {
    for (let w = 0; w <= 60; w += 1) {
      const m = chooseLabel('right', 3, w, 60, sizes)
      if (m.kind === 'label') expect(m.text === 'R' || m.text === 'L').toBe(false)
    }
  })
  it('puts a stripe on the right edge of a right-hand note too narrow for a letter', () => {
    expect(chooseLabel('right', 3, 5, 60, sizes)).toEqual({ kind: 'stripe', side: 'right' })
  })
  it('puts a stripe on the left edge of a left-hand note that is too short, e.g. 12 px tall, and the finger digit above it', () => {
    expect(chooseLabel('left', 3, 40, 12, sizes)).toEqual({ kind: 'stripe', side: 'left', digit: { text: '3', size: 12 } })
  })
  it('keeps the stripe alone for a short note with no finger', () => {
    expect(chooseLabel('left', undefined, 40, 13, sizes)).toEqual({ kind: 'stripe', side: 'left' })
  })
  it('puts no digit above a short note when it would not fit inside the lane width', () => {
    // A 12 px digit is 6 px wide in the pretend font.
    expect(chooseLabel('right', 2, 5, 13, sizes)).toEqual({ kind: 'stripe', side: 'right' })
  })
  it('puts no digit above a short note when the note above is too close for it', () => {
    // The digit needs 12 + 4 = 16 px above the note.
    expect(chooseLabel('right', 2, 40, 12, sizes, 15)).toEqual({ kind: 'stripe', side: 'right' })
    expect(chooseLabel('right', 2, 40, 12, sizes, 16)).toEqual({ kind: 'stripe', side: 'right', digit: { text: '2', size: 12 } })
  })
  it('never leaves the hand to colour alone, for any hand, finger and note size', () => {
    for (const hand of ['right', 'left'] as const) {
      for (const finger of [undefined, 1, 2, 3, 4, 5] as const) {
        for (let w = 0; w <= 60; w += 3) {
          for (let h = 0; h <= 60; h += 3) {
            const m = chooseLabel(hand, finger, w, h, sizes)
            if (m.kind === 'stripe') expect(m.side).toBe(hand)
            else if (m.stripe !== undefined) expect(m.stripe).toBe(hand)
            else expect(m.text.startsWith(hand === 'right' ? 'R' : 'L')).toBe(true)
          }
        }
      }
    }
  })
  it('uses the smaller size when the note is too short for the larger one', () => {
    expect(chooseLabel('left', undefined, 40, 17, sizes)).toEqual({
      kind: 'label',
      text: 'L',
      size: 12
    })
  })
})

describe('gapsAbove', () => {
  const n = (pitch: number, startS: number, endS: number) => ({ pitch, startS, endS })
  it('gives, per note, the seconds until the next note of the same pitch starts', () => {
    const notes = [n(60, 0, 0.5), n(62, 0.2, 0.4), n(60, 1, 1.5), n(60, 1.6, 2)]
    const gaps = Array.from(gapsAbove(notes))
    expect(gaps[0]).toBeCloseTo(0.5, 6)
    expect(gaps[1]).toBe(Infinity)
    expect(gaps[2]).toBeCloseTo(0.1, 6)
    expect(gaps[3]).toBe(Infinity)
  })
  it('never goes below zero for notes that overlap', () => {
    expect(Array.from(gapsAbove([n(60, 0, 2), n(60, 1, 3)]))).toEqual([0, Infinity])
  })
})
