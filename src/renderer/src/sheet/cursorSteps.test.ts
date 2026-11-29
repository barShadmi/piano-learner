import { describe, expect, it } from 'vitest'
import type { Song, TempoChange } from '../../../shared/song/types'
import { beatAtSeconds, planCursor, stepAtBeat } from './cursorSteps'

function makeSong(tempos: TempoChange[]): Song {
  return {
    formatVersion: 1,
    id: 'test',
    title: 'Test',
    keyFifths: 0,
    measures: [],
    tempos,
    notes: [],
    source: { kind: 'midi', fileName: 'test.mid' }
  }
}

describe('stepAtBeat', () => {
  const onsets = [0, 1, 2, 4, 6]

  it('is 0 before the first onset and for an empty list', () => {
    expect(stepAtBeat([2, 3], 0)).toBe(0)
    expect(stepAtBeat([], 5)).toBe(0)
  })

  it('is the index of the onset a beat is exactly on', () => {
    expect(stepAtBeat(onsets, 0)).toBe(0)
    expect(stepAtBeat(onsets, 2)).toBe(2)
    expect(stepAtBeat(onsets, 6)).toBe(4)
  })

  it('is the last onset at or before a beat between onsets', () => {
    expect(stepAtBeat(onsets, 1.5)).toBe(1)
    expect(stepAtBeat(onsets, 3.99)).toBe(2)
    expect(stepAtBeat(onsets, 5)).toBe(3)
  })

  it('stays on the last onset after the end of the song', () => {
    expect(stepAtBeat(onsets, 100)).toBe(4)
  })

  it('finds the right step in a long list (binary search)', () => {
    const many = Array.from({ length: 1000 }, (_, i) => i * 0.5)
    expect(stepAtBeat(many, 250.25)).toBe(500)
    expect(stepAtBeat(many, 499.5)).toBe(999)
  })
})

describe('beatAtSeconds', () => {
  it('converts seconds to beats at one tempo (120 bpm: 2 beats per second)', () => {
    const song = makeSong([{ start: 0, bpm: 120 }])
    expect(beatAtSeconds(song, 0)).toBeCloseTo(0, 10)
    expect(beatAtSeconds(song, 2)).toBeCloseTo(4, 10)
  })

  it('uses the tempo change: 120 bpm to beat 4, then 60 bpm', () => {
    const song = makeSong([
      { start: 0, bpm: 120 },
      { start: 4, bpm: 60 }
    ])
    expect(beatAtSeconds(song, 2)).toBeCloseTo(4, 10)
    expect(beatAtSeconds(song, 3)).toBeCloseTo(5, 10)
  })

  it('treats a song with no tempo as 120 bpm', () => {
    expect(beatAtSeconds(makeSong([]), 2)).toBeCloseTo(4, 10)
  })

  it('returns beat 0 for negative seconds', () => {
    const song = makeSong([
      { start: 0, bpm: 120 },
      { start: 4, bpm: 60 }
    ])
    expect(beatAtSeconds(song, -1)).toBe(0)
  })

  it('returns beat 0 for NaN seconds', () => {
    const song = makeSong([
      { start: 0, bpm: 120 },
      { start: 4, bpm: 60 }
    ])
    expect(beatAtSeconds(song, Number.NaN)).toBe(0)
  })
})

describe('planCursor', () => {
  it('moves forward by the difference without a reset', () => {
    expect(planCursor(2, 5)).toEqual({ reset: false, advance: 3 })
  })

  it('does nothing when the target is the current step', () => {
    expect(planCursor(3, 3)).toEqual({ reset: false, advance: 0 })
  })

  it('resets to the start and advances to the target when moving backward (seek or restart)', () => {
    expect(planCursor(5, 2)).toEqual({ reset: true, advance: 2 })
  })

  it('resets and stays at the start when seeking back to step 0', () => {
    expect(planCursor(4, 0)).toEqual({ reset: true, advance: 0 })
  })

  it('never advances more steps than the target index', () => {
    const plan = planCursor(0, 7)
    expect(plan.advance).toBeLessThanOrEqual(7)
  })
})
