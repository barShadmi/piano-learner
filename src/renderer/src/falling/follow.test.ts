import { describe, expect, it } from 'vitest'
import { correction } from './follow'

describe('correction', () => {
  it('asks for no change when the engine says nothing is playing', () => {
    expect(correction(1.5, null)).toBeUndefined()
  })

  it('asks for no change when the clock is within 20 ms of the engine', () => {
    expect(correction(1.505, 1500)).toBeUndefined()
    expect(correction(1.495, 1500)).toBeUndefined()
  })

  it('moves the clock to the engine position when it is more than 20 ms ahead', () => {
    expect(correction(1.53, 1500)).toBeCloseTo(1.5, 10)
  })

  it('moves the clock to the engine position when it is more than 20 ms behind', () => {
    expect(correction(1.4, 1530)).toBeCloseTo(1.53, 10)
  })

  it('uses a threshold given by the caller', () => {
    expect(correction(1.53, 1500, 0.05)).toBeUndefined()
    expect(correction(1.6, 1500, 0.05)).toBeCloseTo(1.5, 10)
  })

  it('turns the engine position into song time when the song is slowed down', () => {
    // At 50% the engine has played 3 s of real time, which is 1.5 s of the song.
    expect(correction(1.4, 3000, 0.02, 0.5)).toBeCloseTo(1.5, 10)
    expect(correction(1.5, 3000, 0.02, 0.5)).toBeUndefined()
    // At 25% the engine position 4 s is song second 1.
    expect(correction(0.5, 4000, 0.02, 0.25)).toBeCloseTo(1, 10)
  })

  it('does not move the clock when it already matches the slowed engine', () => {
    expect(correction(1, 4000, undefined, 0.25)).toBeUndefined()
  })
})
