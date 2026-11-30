import { describe, expect, it } from 'vitest'
import { rangeAround } from './range'

describe('rangeAround', () => {
  it('gives two octaves, from a C to a B, around a single middle C', () => {
    expect(rangeAround([60])).toEqual([48, 71])
  })
  it('keeps a five-finger position inside two octaves', () => {
    expect(rangeAround([60, 62, 64, 65, 67])).toEqual([48, 71])
    expect(rangeAround([48, 50, 52, 53, 55])).toEqual([36, 59])
  })
  it('grows to hold keys that are further apart', () => {
    const [low, high] = rangeAround([36, 72])
    expect(low).toBeLessThanOrEqual(36)
    expect(high).toBeGreaterThanOrEqual(72)
    expect(low % 12).toBe(0)
    expect((high + 1) % 12).toBe(0)
  })
  it('stays on the piano', () => {
    expect(rangeAround([21])[0]).toBe(21)
    const [low, high] = rangeAround([108])
    expect(low).toBeGreaterThanOrEqual(21)
    expect(high).toBeLessThanOrEqual(108)
  })
})
