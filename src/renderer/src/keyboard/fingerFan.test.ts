import { describe, expect, it } from 'vitest'
import { fanTips } from './fingerFan'

const W = 0.8
const gaps = (xs: number[]): number[] => [...xs].sort((a, b) => a - b).map((x, i, all) => (i === 0 ? Infinity : x - all[i - 1]))

describe('fanTips', () => {
  it('leaves tips that are already one tip width apart where they are', () => {
    expect(fanTips([10.5, 11.5, 12.5], W)).toEqual([10.5, 11.5, 12.5])
  })

  it('moves a white key and a black key that sit close together so no two tips overlap', () => {
    // D and the black key before it are 0.6 apart: less than a tip width.
    const out = fanTips([10.4, 11.0, 12.5], W)
    for (const g of gaps(out)) expect(g).toBeGreaterThanOrEqual(W - 1e-9)
  })

  it('separates two fingers that share a key by at least one tip width', () => {
    const out = fanTips([5.5, 5.5], W)
    expect(Math.abs(out[1] - out[0])).toBeGreaterThanOrEqual(W - 1e-9)
  })

  it('keeps the left-to-right order of the fingers and returns one place for each', () => {
    const out = fanTips([3, 2.9, 2.8, 2.7, 2.6], W)
    expect(out).toHaveLength(5)
    for (let i = 1; i < out.length; i++) expect(out[i - 1] - out[i]).toBeGreaterThanOrEqual(W - 1e-9)
  })

  it('moves the group about as far left as right, so it stays over its keys', () => {
    const before = [10.5, 10.5, 10.5]
    const out = fanTips(before, W)
    const mean = out.reduce((a, b) => a + b, 0) / out.length
    expect(mean).toBeCloseTo(10.5, 6)
  })

  it('keeps a gap between tips when asked: tips one width apart are pushed to width plus gap', () => {
    const out = fanTips([10.5, 11.3, 12.1], W, 0.2)
    for (const g of gaps(out).slice(1)) expect(g).toBeGreaterThanOrEqual(W + 0.2 - 1e-9)
    expect(out[1] - out[0]).toBeCloseTo(1.0, 6)
  })

  it('has no gap by default', () => {
    expect(fanTips([10.5, 11.3], W)).toEqual([10.5, 11.3])
  })
})
