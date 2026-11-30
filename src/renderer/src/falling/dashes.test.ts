import { describe, expect, it } from 'vitest'
import { dashedRectSegments } from './dashes'

const length = (s: readonly [number, number, number, number]): number => Math.hypot(s[2] - s[0], s[3] - s[1])

describe('dashedRectSegments', () => {
  it('lays dashes of the asked length around the whole edge, with the gaps between them', () => {
    const segs = dashedRectSegments(40, 20, 4, 2)
    const total = segs.reduce((sum, s) => sum + length(s), 0)
    // The edge is 120 long: 20 patterns of 6, each with 4 of dash.
    expect(total).toBeCloseTo(80, 5)
  })

  it('keeps every segment straight along an edge and inside the box', () => {
    for (const s of dashedRectSegments(33, 17, 4, 3)) {
      expect(s[0] === s[2] || s[1] === s[3]).toBe(true)
      for (const v of [s[0], s[2]]) expect(v).toBeGreaterThanOrEqual(0)
      for (const v of [s[0], s[2]]) expect(v).toBeLessThanOrEqual(33)
      for (const v of [s[1], s[3]]) expect(v).toBeGreaterThanOrEqual(0)
      for (const v of [s[1], s[3]]) expect(v).toBeLessThanOrEqual(17)
    }
  })

  it('starts at the top left corner and goes clockwise', () => {
    const [first] = dashedRectSegments(40, 20, 4, 2)
    expect(first).toEqual([0, 0, 4, 0])
  })

  it('splits a dash that turns a corner into two straight segments', () => {
    // The top edge is 10 long: the dash 8..12 turns the top right corner.
    const segs = dashedRectSegments(10, 10, 4, 4)
    expect(segs).toContainEqual([8, 0, 10, 0])
    expect(segs).toContainEqual([10, 0, 10, 2])
  })

  it('draws something for a very small note and nothing for an empty one', () => {
    expect(dashedRectSegments(6, 6, 4, 3).length).toBeGreaterThan(0)
    expect(dashedRectSegments(0, 0, 4, 3)).toEqual([])
  })
})
