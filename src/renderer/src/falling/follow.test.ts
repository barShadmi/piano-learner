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

  describe('with a loop range (the engine wraps on its own)', () => {
    const loop = { startS: 1.4, endS: 4.8 }

    it('leaves the clock alone when it just wrapped and the engine is a few ms from its own wrap', () => {
      // Seen the plain way this is a 3.4 s gap and would drag the clock to the end of the section, which counts a second round.
      expect(correction(1.41, 4795, undefined, 1, loop)).toBeUndefined()
    })

    it('leaves the clock alone when the engine just wrapped and the clock is a few ms from its end', () => {
      expect(correction(4.79, 1405, undefined, 1, loop)).toBeUndefined()
    })

    it('moves the clock past the section end when the engine has wrapped and the clock is more than 20 ms before it', () => {
      // The engine is 0.04 s ahead across the wrap: the clock goes to end + 0.04, and the end of the round fires once.
      expect(correction(4.79, 1430, undefined, 1, loop)).toBeCloseTo(4.83, 10)
    })

    it('moves the clock before the section start when it wrapped early', () => {
      expect(correction(1.45, 4770, undefined, 1, loop)).toBeCloseTo(1.37, 10)
    })

    it('still moves the clock to a position inside the section that is really different', () => {
      expect(correction(2, 2500, undefined, 1, loop)).toBeCloseTo(2.5, 10)
    })

    it('reads the engine position in stretched time', () => {
      // At 50% the engine position 2800 ms is song second 1.4, the loop start (2810 ms is 1.405).
      expect(correction(4.79, 2810, undefined, 0.5, loop)).toBeUndefined()
    })
  })
})
