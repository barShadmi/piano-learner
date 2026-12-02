import { describe, expect, it } from 'vitest'
import { DEFAULT_WINDOW_S, type MatchNote } from './matching'
import type { LoopSetting } from './loop'
import { beginPointS, engineStart, isLeadInKey, isOtherHandKey, learnRestartOffsetS, loopLeadStartS, nextTempoAfterRun, onceMoreText, practiceStartS, songWindowS, stepUpText } from './practice'

describe('engineStart', () => {
  it('waits for the rest of the lead-in when the clock is before 0', () => {
    expect(engineStart(-2)).toEqual({ kind: 'wait', waitMs: 2000 })
    expect(engineStart(-0.5)).toEqual({ kind: 'wait', waitMs: 500 })
  })
  it('starts at once from the clock position when it is 0 or later', () => {
    expect(engineStart(0)).toEqual({ kind: 'now', fromMs: 0 })
    expect(engineStart(12.5)).toEqual({ kind: 'now', fromMs: 12500 })
  })
})

describe('engineStart at a slower tempo', () => {
  it('divides the lead-in wait by the speed', () => {
    expect(engineStart(-2, 0.5)).toEqual({ kind: 'wait', waitMs: 4000 })
    expect(engineStart(-0.5, 0.25)).toEqual({ kind: 'wait', waitMs: 2000 })
  })
  it('starts the engine song at the song position divided by the speed', () => {
    expect(engineStart(12.5, 0.5)).toEqual({ kind: 'now', fromMs: 25000 })
    expect(engineStart(1, 0.25)).toEqual({ kind: 'now', fromMs: 4000 })
  })
  it('is the same as before at full speed', () => {
    expect(engineStart(-2, 1)).toEqual(engineStart(-2))
  })
})

describe('nextTempoAfterRun', () => {
  const good = { total: 20, hit: 19, wrong: 0, onTime: 19 }
  const base = { percent: 60, auto: true, changedByHand: false, mode: 'learn' as const, summary: good, streak: 2 }
  it('steps up after a good Watch or Learn run', () => {
    expect(nextTempoAfterRun(base)).toBe(70)
    expect(nextTempoAfterRun({ ...base, mode: 'watch' })).toBe(70)
  })
  it('never steps up in Listen', () => {
    expect(nextTempoAfterRun({ ...base, mode: 'listen' })).toBeUndefined()
  })
  it('never steps up when Bar changed the tempo during the run', () => {
    expect(nextTempoAfterRun({ ...base, changedByHand: true })).toBeUndefined()
  })
  it('never steps up when the box is off, at 100, or after a poor run', () => {
    expect(nextTempoAfterRun({ ...base, auto: false })).toBeUndefined()
    expect(nextTempoAfterRun({ ...base, percent: 100 })).toBeUndefined()
    expect(nextTempoAfterRun({ ...base, summary: { total: 20, hit: 10, wrong: 0 } })).toBeUndefined()
  })
  it('does nothing when no mode has run', () => {
    expect(nextTempoAfterRun({ ...base, mode: undefined })).toBeUndefined()
  })
})

describe('stepUpText', () => {
  it('names the next tempo', () => {
    expect(stepUpText(70)).toBe('Two clean runs. Speed is now 70%.')
  })
  it('says round for a round of a loop', () => {
    expect(stepUpText(70, 'round')).toBe('Two clean rounds. Speed is now 70%.')
  })
})

describe('loopLeadStartS', () => {
  const notes = [{ startS: 4.8 }, { startS: 5.4 }]
  it('starts one second before a section that is not at the start of the song', () => {
    expect(loopLeadStartS(4.8, notes, 2, -2)).toBeCloseTo(3.8)
  })
  it('starts at the normal lead-in before the first practised note when the section starts with the song', () => {
    expect(loopLeadStartS(0, [{ startS: 0.5 }, { startS: 1 }], 2, -2)).toBeCloseTo(-1.5)
  })
  it('uses the fallback when the section at the song start has no practised notes', () => {
    expect(loopLeadStartS(0, [], 2, -2)).toBe(-2)
  })
})

describe('practiceStartS', () => {
  const notes = [{ startS: 9.6 }, { startS: 12 }]
  it('is the first practised note minus the lead-in', () => {
    expect(practiceStartS(notes, 2, 0)).toBe(7.6)
  })
  it('uses the first note in time even when the list is not sorted', () => {
    expect(practiceStartS([{ startS: 12 }, { startS: 9.6 }], 2, 0)).toBe(7.6)
  })
  it('falls back when there are no practised notes', () => {
    expect(practiceStartS([], 2, -2)).toBe(-2)
  })
})


// One hand practised: the notes of the other hand are not asked, and its keys are not wrong keys.
const RIGHT_ONLY: MatchNote[] = [{ id: 'r', pitch: 60, startS: 1, durationS: 0.5, hand: 'right' }]
const LEFT_OTHER: MatchNote[] = [
  { id: 'l', pitch: 48, startS: 1, durationS: 0.5, hand: 'left' },
  { id: 'u', pitch: 60, startS: 3, durationS: 0.5, hand: 'left' }
]

describe('isOtherHandKey', () => {
  it('is true when only the other hand has the pitch within the matcher window of the press', () => {
    expect(isOtherHandKey(RIGHT_ONLY, LEFT_OTHER, 48, 1.2)).toBe(true)
    expect(isOtherHandKey(RIGHT_ONLY, LEFT_OTHER, 48, 1.3)).toBe(true)
  })

  it('is false when the other hand has no such pitch, or it is too far in time', () => {
    expect(isOtherHandKey(RIGHT_ONLY, LEFT_OTHER, 50, 1)).toBe(false)
    expect(isOtherHandKey(RIGHT_ONLY, LEFT_OTHER, 48, 1.6)).toBe(false)
    expect(isOtherHandKey(RIGHT_ONLY, LEFT_OTHER, 48, 0.6)).toBe(false)
  })

  it('is false when the practised hand has the pitch at that time too (a shared pitch is matched normally)', () => {
    const shared: MatchNote[] = [{ id: 'x', pitch: 60, startS: 3.1, durationS: 0.5, hand: 'right' }]
    expect(isOtherHandKey(shared, LEFT_OTHER, 60, 3)).toBe(false)
    expect(isOtherHandKey(RIGHT_ONLY, LEFT_OTHER, 60, 3)).toBe(true)
  })

  it('is false when there are no notes of the other hand', () => {
    expect(isOtherHandKey(RIGHT_ONLY, [], 48, 1)).toBe(false)
  })
})


describe('isLeadInKey', () => {
  const steps = [{ startS: 2, pitches: [60] }, { startS: 3, pitches: [62] }]
  it('is true before the first waited note is within the window', () => {
    expect(isLeadInKey(steps, 0.5, 0.3)).toBe(true)
    expect(isLeadInKey(steps, 1.69, 0.3)).toBe(true)
  })
  it('is false from the window before the first note on, so a slip next to the note still counts', () => {
    expect(isLeadInKey(steps, 1.7, 0.3)).toBe(false)
    expect(isLeadInKey(steps, 2, 0.3)).toBe(false)
    expect(isLeadInKey(steps, 2.5, 0.3)).toBe(false)
  })
  it('is false when there are no steps', () => {
    expect(isLeadInKey([], 0, 0.3)).toBe(false)
  })
})

describe('learnRestartOffsetS at the default window', () => {
  it('is how much longer the matcher keeps notes than the waiter: 0.25 s', () => {
    expect(learnRestartOffsetS(DEFAULT_WINDOW_S)).toBeCloseTo(0.25, 12)
  })
})

describe('learnRestartOffsetS at the boundary', () => {
  it('keeps a note exactly 0.05 s before the restart point, as the old 0.25 did', () => {
    for (const now of [0, 1, 2.5, 7.6, 12.35, 31.7]) {
      const keepFrom = now + learnRestartOffsetS(DEFAULT_WINDOW_S) - DEFAULT_WINDOW_S
      const oldKeepFrom = now + 0.25 - DEFAULT_WINDOW_S
      expect(now - 0.05 >= keepFrom).toBe(now - 0.05 >= oldKeepFrom)
      expect(Math.abs(keepFrom - oldKeepFrom)).toBeLessThan(1e-12)
    }
  })
})

describe('beginPointS', () => {
  const note = (id: string, hand: 'right' | 'left', startS: number): MatchNote => ({ id, pitch: 60, startS, durationS: 0.5, hand })
  const notes = [note('l', 'left', 1), note('r1', 'right', 5), note('r2', 'right', 9)]
  const off: LoopSetting = { on: false, fromBar: 1, toBar: 2 }
  const starts = [0, 4, 8]

  it('is the first note of the practised hand minus the lead-in when the loop is off', () => {
    expect(beginPointS(notes, 'right', off, starts, 12, 2, -2)).toBe(3)
    expect(beginPointS(notes, 'both', off, starts, 12, 2, -2)).toBe(-1)
  })

  it('falls back when the practised hand has no notes', () => {
    expect(beginPointS([note('l', 'left', 1)], 'right', off, starts, 12, 2, -2)).toBe(-2)
  })

  it('is one second before a loop section that does not start the song', () => {
    expect(beginPointS(notes, 'right', { on: true, fromBar: 2, toBar: 3 }, starts, 12, 2, -2)).toBe(3)
  })

  it('uses the lead-in before the first practised note of a section that starts with the song', () => {
    expect(beginPointS(notes, 'left', { on: true, fromBar: 1, toBar: 1 }, starts, 12, 2, -2)).toBe(-1)
  })
})

describe('nextTempoAfterRun with a streak of clean rounds', () => {
  const clean = { total: 20, hit: 20, wrong: 0, onTime: 20 }
  const base = { percent: 60, auto: true, changedByHand: false, mode: 'learn' as const, summary: clean }

  it('does not step up after the first clean round', () => {
    expect(nextTempoAfterRun({ ...base, streak: 1 })).toBeUndefined()
  })
  it('steps up after the second', () => {
    expect(nextTempoAfterRun({ ...base, streak: 2 })).toBe(70)
  })
  it('needs the Play along timing too', () => {
    expect(nextTempoAfterRun({ ...base, mode: 'watch', streak: 2, summary: { ...clean, onTime: 5 } })).toBeUndefined()
    expect(nextTempoAfterRun({ ...base, mode: 'watch', streak: 2 })).toBe(70)
  })
})

describe('onceMoreText', () => {
  it('names the tempo to repeat', () => {
    expect(onceMoreText(60)).toBe('Clean run. One more clean run at 60% speed, then it goes faster.')
  })
  it('says round for a round of a loop', () => {
    expect(onceMoreText(50, 'round')).toBe('Clean round. One more clean round at 50% speed, then it goes faster.')
  })
})

describe('window-aware helpers', () => {
  it('learnRestartOffsetS follows the window and equals the old constant at 0.3', () => {
    expect(learnRestartOffsetS(0.3)).toBeCloseTo(learnRestartOffsetS(DEFAULT_WINDOW_S), 12)
    expect(learnRestartOffsetS(0.15)).toBeCloseTo(0.1, 12)
  })
  it('isOtherHandKey uses the given window', () => {
    const right: MatchNote[] = []
    const left: MatchNote[] = [{ id: 'l', pitch: 48, startS: 1, durationS: 0.5, hand: 'left' }]
    expect(isOtherHandKey(right, left, 48, 1.2, 0.15)).toBe(false)
    expect(isOtherHandKey(right, left, 48, 1.1, 0.15)).toBe(true)
    expect(isOtherHandKey(right, left, 48, 1.2)).toBe(true)
  })
})

describe('songWindowS', () => {
  it('is half a beat of the written tempo, in song seconds, whatever the speed Bar plays at', () => {
    // 240 bpm: a beat is 0.25 s of song, so the window is 0.125 s (the matcher measures song seconds).
    expect(songWindowS(240)).toBeCloseTo(0.125, 12)
  })
  it('is the default 0.3 s for a slow song, no tempo or a bad tempo', () => {
    expect(songWindowS(100)).toBe(0.3)
    expect(songWindowS(undefined)).toBe(0.3)
    expect(songWindowS(0)).toBe(0.3)
    expect(songWindowS(-5)).toBe(0.3)
  })
  it('is never under 0.1 s', () => {
    expect(songWindowS(900)).toBe(0.1)
  })
})
