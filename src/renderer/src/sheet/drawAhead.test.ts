import { describe, expect, it } from 'vitest'
import { MAX_WINDOWS, pickSwap, planDraw, shouldDrawAhead } from './drawAhead'
import { windowsAfter } from './barWindow'

const w = (from: number, to: number) => ({ from, to })

describe('shouldDrawAhead', () => {
  it('draws at any time while the clock is not running (paused, or Learn waiting)', () => {
    expect(shouldDrawAhead(false, 0, 28)).toBe(true)
  })
  it('draws while running only from a few bars before the boundary', () => {
    expect(shouldDrawAhead(true, 3, 4)).toBe(false)
    expect(shouldDrawAhead(true, 4, 4)).toBe(true)
  })
})

describe('pickSwap', () => {
  it('finds the spare that holds the wanted window, or nothing', () => {
    const a = { drawn: w(4, 23) }
    const b = { drawn: w(12, 31) }
    const c = { drawn: undefined }
    expect(pickSwap([a, b, c], w(12, 31))).toBe(b)
    expect(pickSwap([a, b, c], w(20, 39))).toBeUndefined()
  })
})

describe('planDraw', () => {
  const ahead = windowsAfter(0, 80, 5)
  it('draws the next two windows into new spares while stopped, then nothing more', () => {
    expect(planDraw(ahead, [], 0, false)).toEqual({ window: w(4, 23), into: 0 })
    expect(planDraw(ahead, [w(4, 23)], 0, false)).toEqual({ window: w(12, 31), into: 1 })
    expect(planDraw(ahead, [w(4, 23), w(12, 31)], 0, false)).toBeUndefined()
  })
  it('keeps at most 3 windows: front plus MAX_WINDOWS - 1 spares', () => {
    expect(MAX_WINDOWS).toBe(3)
    // A third spare is never asked for, even when the held windows are not the wanted ones.
    const plan = planDraw(ahead, [w(0, 15), w(60, 79)], 0, false)
    expect(plan?.into).toBeLessThan(MAX_WINDOWS - 1)
  })
  it('recycles the spare that holds a window nobody wants (the one just left behind)', () => {
    const later = windowsAfter(8, 80, 5)
    expect(planDraw(later, [w(0, 15), w(12, 31)], 8, false)).toEqual({ window: w(20, 39), into: 0 })
  })
  it('while running draws only the next window, and only near the boundary', () => {
    expect(planDraw(ahead, [], 3, true)).toBeUndefined()
    expect(planDraw(ahead, [], 4, true)).toEqual({ window: w(4, 23), into: 0 })
    expect(planDraw(ahead, [w(4, 23)], 4, true)).toBeUndefined()
  })
})

describe('planDraw with a loop start window pinned', () => {
  const pin = { window: w(0, 15), drawFromBar: 25 }
  it('never recycles the spare that holds the pinned window', () => {
    const later = windowsAfter(24, 80, 5)
    const plan = planDraw(later, [w(0, 15), w(4, 23)], 24, false, pin)
    expect(plan).toEqual({ window: w(28, 47), into: 1 })
  })
  it('draws a pinned window that is not held: at once when stopped, near the loop end when running', () => {
    const ahead = windowsAfter(10, 80, 5)
    expect(planDraw(ahead, [], 10, false, pin)?.window).toEqual(w(0, 15))
    expect(planDraw(ahead, [], 10, true, pin)).toBeUndefined()
    expect(planDraw(ahead, [], 25, true, pin)?.window).toEqual(w(0, 15))
  })
  it('draws nothing more when the pinned and the next window are both held', () => {
    expect(planDraw(windowsAfter(3, 80, 5), [w(0, 15), w(4, 23)], 3, false, pin)).toBeUndefined()
  })
})
