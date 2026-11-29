import { describe, expect, it } from 'vitest'
import { TILT_STEP, cleanInline, grayToRgba, tiltFor, tiltWords } from './cleanPages'

describe('tiltFor', () => {
  it('adds the offset to the found angle', () => {
    expect(tiltFor(3, 0.5)).toBe(3.5)
    expect(tiltFor(-2, -1)).toBe(-3)
    expect(tiltFor(0, 0)).toBe(0)
  })

  it('has no floating point crumbs after many 0.5 steps', () => {
    expect(tiltFor(0.1, 3 * TILT_STEP)).toBe(1.6)
  })

  it('stays between -10 and +10 degrees', () => {
    expect(tiltFor(9.8, 5)).toBe(10)
    expect(tiltFor(-9.8, -5)).toBe(-10)
  })
})

describe('tiltWords', () => {
  it('says the tilt in plain words, not by a sign alone', () => {
    expect(tiltWords(0)).toBe('Tilt: automatic')
    expect(tiltWords(1)).toBe('Tilt: 1° to the right')
    expect(tiltWords(-0.5)).toBe('Tilt: 0.5° to the left')
  })
})

describe('grayToRgba', () => {
  it('turns each grey pixel into an opaque grey colour pixel', () => {
    const out = grayToRgba({ width: 2, height: 1, data: Uint8ClampedArray.from([10, 250]) })
    expect(Array.from(out.data)).toEqual([10, 10, 10, 255, 250, 250, 250, 255])
    expect([out.width, out.height]).toEqual([2, 1])
  })
})

describe('cleanInline', () => {
  it('cleans a page and gives back the same kind of result as cleanPage', async () => {
    const rgba = { width: 8, height: 8, data: new Uint8ClampedArray(8 * 8 * 4).fill(255) }
    const result = await cleanInline(rgba, undefined)
    expect(result.gray.data.length).toBe(result.gray.width * result.gray.height)
    expect(result.confident).toBe(false)
    expect(result.angle).toBe(0)
  })

  it('uses the tilt it is given', async () => {
    const rgba = { width: 8, height: 8, data: new Uint8ClampedArray(8 * 8 * 4).fill(255) }
    expect((await cleanInline(rgba, 2)).angle).toBe(2)
  })
})
