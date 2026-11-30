import { describe, expect, it } from 'vitest'
import { markBox } from './markBox'

const sizes = { md: 15, inset: 4 }
const MARK_MIN = 8

describe('markBox', () => {
  it('uses the full size and the normal inset on a tall note', () => {
    expect(markBox(40, 60, 0, sizes, MARK_MIN)).toEqual({ size: 15, pad: 4 })
  })

  it('keeps the room a label takes under the mark', () => {
    // Label 13 px + inset 4 = 17 reserved; 60 - 17 - 8 = 35, so the full size still fits.
    expect(markBox(40, 60, 17, sizes, MARK_MIN)).toEqual({ size: 15, pad: 4 })
    // 30 - 17 - 8 = 5 is under the minimum, so the padding shrinks: 30 - 17 - 2 = 11.
    expect(markBox(40, 30, 17, sizes, MARK_MIN)).toEqual({ size: 11, pad: 1 })
    // The label leaves no room at all.
    expect(markBox(40, 20, 17, sizes, MARK_MIN)).toBeUndefined()
  })

  it('shrinks the mark and the padding on a short note with no label', () => {
    // 14 px tall: with the full inset only 6 px is left (under 8), with 1 px of padding 12 px is left.
    expect(markBox(40, 14, 0, sizes, MARK_MIN)).toEqual({ size: 12, pad: 1 })
  })

  it('still draws a small mark on a very short note, down to the inset size', () => {
    expect(markBox(40, 6, 0, sizes, MARK_MIN)).toEqual({ size: 4, pad: 1 })
  })

  it('gives undefined when even the smallest mark does not fit', () => {
    expect(markBox(40, 5, 0, sizes, MARK_MIN)).toBeUndefined()
    expect(markBox(4, 40, 0, sizes, MARK_MIN)).toBeUndefined()
  })

  it('is limited by the width of a thin note', () => {
    expect(markBox(10, 60, 0, sizes, MARK_MIN)).toEqual({ size: 8, pad: 1 })
  })
})
