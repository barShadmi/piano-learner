import { describe, expect, it } from 'vitest'
import { keyAgeS, nextOffset, type OffsetTrack } from './keyClock'

const EMPTY: OffsetTrack = { offset: undefined, high: 0, highMin: 0, low: 0, lowMax: 0, provisional: false, above: 0, aboveMin: 0 }
const US = 1_000_000
/** The true gap between the engine clock and performance.now. */
const TRUE_GAP = 40_000

const run = (gaps: number[]): OffsetTrack => gaps.reduce<OffsetTrack>((t, g) => nextOffset(t, g), EMPTY)
const normal = (n: number): number[] => Array.from({ length: n }, (_, i) => TRUE_GAP + (i % 3) * 2_000)

describe('nextOffset: an offset set from bad stamps is corrected', () => {
  it('3 batches 0.4, 1 and 2 s in the future, then 12 normal ones: the final offset is within 20 ms', () => {
    const t = run([TRUE_GAP - 0.4 * US, TRUE_GAP - 1 * US, TRUE_GAP - 2 * US, ...normal(12)])
    expect(Math.abs((t.offset as number) - TRUE_GAP)).toBeLessThan(20_000)
  })

  it('a first batch 1 s in the future, then 12 normal ones: the final offset is within 20 ms', () => {
    const t = run([TRUE_GAP - 1 * US, ...normal(12)])
    expect(Math.abs((t.offset as number) - TRUE_GAP)).toBeLessThan(20_000)
  })

  it('a good first batch stays put and is never provisional once a batch lands within 20 ms', () => {
    const t = run([TRUE_GAP, ...normal(5)])
    expect(t.offset).toBe(TRUE_GAP)
    expect(t.provisional).toBe(false)
  })

  it('while the offset is provisional, a slow batch or two does not move it', () => {
    const t = run([TRUE_GAP - 0.4 * US, TRUE_GAP + 50_000, TRUE_GAP + 60_000])
    expect(t.offset).toBe(TRUE_GAP - 0.4 * US)
  })

  it('a low run that is more than 5 s off moves to the gap nearest the offset (the largest), not the smallest', () => {
    const t = run([TRUE_GAP, TRUE_GAP - 6 * US, TRUE_GAP - 9 * US, TRUE_GAP - 7 * US])
    expect(t.offset).toBe(TRUE_GAP - 6 * US)
    expect(t.provisional).toBe(true)
  })
})

describe('keyAgeS', () => {
  it('is 0 without an offset or with a bad stamp, and never above 0.25 s', () => {
    expect(keyAgeS(10e6, undefined, 9e6)).toBe(0)
    expect(keyAgeS(10e6, 0, 0)).toBe(0)
    expect(keyAgeS(10e6, 0, 9.9e6)).toBeCloseTo(0.1, 6)
    expect(keyAgeS(10e6, 0, 9e6)).toBe(0.25)
  })
})
