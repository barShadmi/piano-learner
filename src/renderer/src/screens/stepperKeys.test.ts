import { describe, expect, it } from 'vitest'
import { speedKeyTarget, stepperKeyTarget } from './stepperKeys'

describe('stepperKeyTarget', () => {
  it('left and down go back, right and up go forward, Home the first, End the last', () => {
    expect(stepperKeyTarget('ArrowLeft', 3, 8)).toBe(2)
    expect(stepperKeyTarget('ArrowDown', 3, 8)).toBe(2)
    expect(stepperKeyTarget('ArrowRight', 3, 8)).toBe(4)
    expect(stepperKeyTarget('ArrowUp', 3, 8)).toBe(4)
    expect(stepperKeyTarget('Home', 3, 8)).toBe(1)
    expect(stepperKeyTarget('End', 3, 8)).toBe(8)
  })

  it('gives nothing at an end, or for another key', () => {
    expect(stepperKeyTarget('ArrowLeft', 1, 8)).toBeUndefined()
    expect(stepperKeyTarget('ArrowRight', 8, 8)).toBeUndefined()
    expect(stepperKeyTarget('Home', 1, 8)).toBeUndefined()
    expect(stepperKeyTarget('End', 8, 8)).toBeUndefined()
    expect(stepperKeyTarget('a', 3, 8)).toBeUndefined()
  })
})

describe('speedKeyTarget', () => {
  it('steps through the speed steps: left and down are slower, right and up are faster', () => {
    expect(speedKeyTarget('ArrowRight', 50)).toBe(60)
    expect(speedKeyTarget('ArrowUp', 50)).toBe(60)
    expect(speedKeyTarget('ArrowLeft', 50)).toBe(40)
    expect(speedKeyTarget('ArrowDown', 50)).toBe(40)
  })

  it('Home is the slowest step and End the fastest', () => {
    expect(speedKeyTarget('Home', 70)).toBe(25)
    expect(speedKeyTarget('End', 70)).toBe(100)
  })

  it('does nothing at the ends, or for another key', () => {
    expect(speedKeyTarget('ArrowLeft', 25)).toBeUndefined()
    expect(speedKeyTarget('ArrowRight', 100)).toBeUndefined()
    expect(speedKeyTarget('Home', 25)).toBeUndefined()
    expect(speedKeyTarget('Enter', 50)).toBeUndefined()
  })

  it('snaps a speed that is between steps first, like the buttons do', () => {
    expect(speedKeyTarget('ArrowRight', 56)).toBe(70)
  })
})
