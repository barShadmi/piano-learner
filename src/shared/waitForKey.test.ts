import { describe, expect, it } from 'vitest'
import { createWaiter, stepsFor } from './waitForKey'
import type { MatchNote } from './matching'

function n(id: string, pitch: number, startS: number, durationS = 0.5): MatchNote {
  return { id, pitch, startS, durationS, hand: 'right' }
}

const none: ReadonlySet<number> = new Set<number>()

describe('stepsFor', () => {
  it('merges notes that start within 0.05 s of the first note of the step', () => {
    const steps = stepsFor([n('a', 60, 1), n('b', 64, 1.04), n('c', 67, 1.05)])
    expect(steps).toEqual([{ startS: 1, pitches: [60, 64, 67] }])
  })

  it('does not merge a note that starts more than 0.05 s after the first note', () => {
    const steps = stepsFor([n('a', 60, 1), n('b', 64, 1.06)])
    expect(steps).toEqual([
      { startS: 1, pitches: [60] },
      { startS: 1.06, pitches: [64] }
    ])
  })

  it('measures from the first note of the step, not from the previous note', () => {
    const steps = stepsFor([n('a', 60, 1), n('b', 62, 1.04), n('c', 64, 1.08)])
    expect(steps).toEqual([
      { startS: 1, pitches: [60, 62] },
      { startS: 1.08, pitches: [64] }
    ])
  })

  it('keeps each pitch once within a step', () => {
    const steps = stepsFor([n('a', 60, 1), n('b', 60, 1.02), n('c', 64, 1)])
    expect(steps).toEqual([{ startS: 1, pitches: [60, 64] }])
  })

  it('sorts notes by start before grouping', () => {
    const steps = stepsFor([n('b', 62, 2), n('a', 60, 1)])
    expect(steps).toEqual([
      { startS: 1, pitches: [60] },
      { startS: 2, pitches: [62] }
    ])
  })

  it('ignores notes that the matcher would ignore', () => {
    const steps = stepsFor([
      n('nan-start', 60, NaN),
      n('inf-start', 61, Infinity),
      n('low', 20, 1),
      n('high', 109, 1),
      n('fraction', 60.5, 1),
      n('nan-pitch', NaN, 1),
      n('bad-duration', 62, 1, NaN),
      n('ok', 64, 2)
    ])
    expect(steps).toEqual([{ startS: 2, pitches: [64] }])
  })

  it('accepts the ends of the 88 keys', () => {
    expect(stepsFor([n('a', 21, 1), n('b', 108, 2)])).toEqual([
      { startS: 1, pitches: [21] },
      { startS: 2, pitches: [108] }
    ])
  })

  it('returns no steps for no notes', () => {
    expect(stepsFor([])).toEqual([])
  })
})

describe('waiter holding', () => {
  it('holds at the first step after the lead-in and not before', () => {
    const w = createWaiter(stepsFor([n('a', 60, 2), n('b', 62, 3)]))
    w.reset(-2)
    expect(w.holdAt(-1.5, none)).toBeUndefined()
    expect(w.holdAt(1.99, none)).toBeUndefined()
    expect(w.holdAt(2, none)).toBe(2)
    expect(w.waitingFor()).toEqual([60])
  })

  it('keeps holding at the same step on later ticks', () => {
    const w = createWaiter(stepsFor([n('a', 60, 2)]))
    w.reset(0)
    expect(w.holdAt(2, none)).toBe(2)
    expect(w.holdAt(2.5, none)).toBe(2)
    expect(w.waitingFor()).toEqual([60])
  })

  it('does not hold when a step is already done and there is nothing left', () => {
    const w = createWaiter(stepsFor([n('a', 60, 1)]))
    w.reset(0)
    expect(w.holdAt(1, none)).toBe(1)
    expect(w.press(60)).toBe(true)
    expect(w.holdAt(5, none)).toBeUndefined()
    expect(w.done()).toBe(true)
  })
})

describe('waiter pressing', () => {
  it('completes a chord when its keys are pressed in any order', () => {
    const w = createWaiter(stepsFor([n('a', 60, 1), n('b', 64, 1), n('c', 67, 1)]))
    w.reset(0)
    expect(w.holdAt(1, none)).toBe(1)
    expect(w.press(67)).toBe(false)
    expect(w.waitingFor()).toEqual([60, 64])
    expect(w.press(60)).toBe(false)
    expect(w.waitingFor()).toEqual([64])
    expect(w.press(64)).toBe(true)
    expect(w.waitingFor()).toEqual([])
  })

  it('does nothing when a pitch that is not in the step is pressed', () => {
    const w = createWaiter(stepsFor([n('a', 60, 1), n('b', 64, 1)]))
    w.reset(0)
    w.holdAt(1, none)
    expect(w.press(62)).toBe(false)
    expect(w.waitingFor()).toEqual([60, 64])
    expect(w.progress()).toEqual({ step: 0, total: 1 })
  })

  it('does nothing when the same pitch is pressed twice', () => {
    const w = createWaiter(stepsFor([n('a', 60, 1), n('b', 64, 1)]))
    w.reset(0)
    w.holdAt(1, none)
    expect(w.press(60)).toBe(false)
    expect(w.press(60)).toBe(false)
    expect(w.waitingFor()).toEqual([64])
  })

  it('does nothing when a key is pressed while the song is not holding', () => {
    const w = createWaiter(stepsFor([n('a', 60, 1)]))
    w.reset(0)
    expect(w.press(60)).toBe(false)
    expect(w.waitingFor()).toEqual([])
    expect(w.done()).toBe(false)
    expect(w.holdAt(1, none)).toBe(1)
    expect(w.press(60)).toBe(true)
  })

  it('does nothing when a key is pressed before the song reaches the step', () => {
    const w = createWaiter(stepsFor([n('a', 60, 1), n('b', 62, 2)]))
    w.reset(0)
    w.holdAt(1, none)
    expect(w.press(60)).toBe(true)
    expect(w.press(62)).toBe(false)
    expect(w.holdAt(1.5, none)).toBeUndefined()
    expect(w.press(62)).toBe(false)
    expect(w.holdAt(2, none)).toBe(2)
    expect(w.press(62)).toBe(true)
  })
})

describe('waiter keys already down', () => {
  it('counts keys that were already held down when the song arrives', () => {
    const w = createWaiter(stepsFor([n('a', 60, 1), n('b', 62, 2)]))
    w.reset(0)
    expect(w.holdAt(1, new Set([60]))).toBeUndefined()
    expect(w.holdAt(1.5, none)).toBeUndefined()
    expect(w.holdAt(2, none)).toBe(2)
    expect(w.waitingFor()).toEqual([62])
  })

  it('counts only the held keys of a chord and waits for the rest', () => {
    const w = createWaiter(stepsFor([n('a', 60, 1), n('b', 64, 1)]))
    w.reset(0)
    expect(w.holdAt(1, new Set([64]))).toBe(1)
    expect(w.waitingFor()).toEqual([60])
    expect(w.press(60)).toBe(true)
  })

  it('passes several steps in one call when all their keys are already down', () => {
    const w = createWaiter(stepsFor([n('a', 60, 1), n('b', 62, 1.1), n('c', 64, 1.2)]))
    w.reset(0)
    expect(w.holdAt(1.2, new Set([60, 62]))).toBe(1.2)
    expect(w.progress()).toEqual({ step: 2, total: 3 })
    expect(w.waitingFor()).toEqual([64])
  })

  it('does not count a key still held from the previous step for a repeated pitch', () => {
    const w = createWaiter(stepsFor([n('a', 60, 1), n('b', 60, 1.5)]))
    w.reset(0)
    // C4 is held through the first note: it was pressed for step 1 and that step is done.
    expect(w.holdAt(1, new Set([60]))).toBeUndefined()
    expect(w.holdAt(1.5, new Set([60]))).toBe(1.5)
    expect(w.waitingFor()).toEqual([60])
    expect(w.holdAt(2, new Set([60]))).toBe(1.5)
    expect(w.press(60)).toBe(true)
    expect(w.done()).toBe(true)
  })

  it('still counts a different pitch held from the previous step', () => {
    const w = createWaiter(stepsFor([n('a', 60, 1), n('b', 62, 1.5), n('c', 64, 1.5)]))
    w.reset(0)
    expect(w.holdAt(1, new Set([60]))).toBeUndefined()
    // 62 was not in the previous step, so it counts on arrival; 60 is from the previous step and does not.
    expect(w.holdAt(1.5, new Set([60, 62]))).toBe(1.5)
    expect(w.waitingFor()).toEqual([64])
  })

  it('counts every held key after reset, since there is no previous step', () => {
    const w = createWaiter(stepsFor([n('a', 60, 1), n('b', 60, 1.5)]))
    w.reset(1.5)
    expect(w.holdAt(1.5, new Set([60]))).toBeUndefined()
    expect(w.done()).toBe(true)
  })

  it('does not count held keys for a step the song has not reached yet', () => {
    const w = createWaiter(stepsFor([n('a', 60, 1), n('b', 62, 2)]))
    w.reset(0)
    expect(w.holdAt(1, none)).toBe(1)
    expect(w.holdAt(1.5, new Set([62]))).toBe(1)
    expect(w.press(60)).toBe(true)
    expect(w.holdAt(2, none)).toBe(2)
    expect(w.waitingFor()).toEqual([62])
  })
})

describe('waiter progress and reset', () => {
  it('reports done after the last step is completed', () => {
    const w = createWaiter(stepsFor([n('a', 60, 1), n('b', 62, 2)]))
    w.reset(0)
    expect(w.done()).toBe(false)
    expect(w.progress()).toEqual({ step: 0, total: 2 })
    w.holdAt(1, none)
    w.press(60)
    expect(w.progress()).toEqual({ step: 1, total: 2 })
    w.holdAt(2, none)
    expect(w.press(62)).toBe(true)
    expect(w.done()).toBe(true)
    expect(w.progress()).toEqual({ step: 2, total: 2 })
    expect(w.waitingFor()).toEqual([])
  })

  it('starts at the first step at or after fromS minus 0.05 s', () => {
    const w = createWaiter(stepsFor([n('a', 60, 1), n('b', 62, 2), n('c', 64, 3)]))
    w.reset(2)
    expect(w.progress()).toEqual({ step: 1, total: 3 })
    w.reset(2.04)
    expect(w.progress()).toEqual({ step: 1, total: 3 })
    w.reset(2.06)
    expect(w.progress()).toEqual({ step: 2, total: 3 })
  })

  it('reset in mid-song forgets the keys pressed so far and any hold', () => {
    const w = createWaiter(stepsFor([n('a', 60, 1), n('b', 64, 1), n('c', 67, 2)]))
    w.reset(0)
    w.holdAt(1, none)
    expect(w.press(60)).toBe(false)
    w.reset(1)
    expect(w.waitingFor()).toEqual([])
    expect(w.holdAt(1, none)).toBe(1)
    expect(w.waitingFor()).toEqual([60, 64])
    expect(w.press(60)).toBe(false)
    expect(w.press(64)).toBe(true)
  })

  it('reset can move back to an earlier step', () => {
    const w = createWaiter(stepsFor([n('a', 60, 1), n('b', 62, 2)]))
    w.reset(0)
    w.holdAt(1, none)
    w.press(60)
    w.holdAt(2, none)
    w.reset(0)
    expect(w.progress()).toEqual({ step: 0, total: 2 })
    expect(w.holdAt(1, none)).toBe(1)
  })

  it('finishes quickly for 5000 notes', () => {
    const notes: MatchNote[] = []
    for (let i = 0; i < 5000; i++) notes.push(n(`n${i}`, 21 + (i % 88), i * 0.5))
    const w = createWaiter(stepsFor(notes))
    w.reset(0)
    const holds: Array<number | undefined> = []
    const presses: boolean[] = []
    const t0 = performance.now()
    for (let i = 0; i < 5000; i++) {
      const at = i * 0.5
      holds.push(w.holdAt(at, none))
      presses.push(w.press(21 + (i % 88)))
    }
    const elapsed = performance.now() - t0
    expect(holds.every((h, i) => h === i * 0.5)).toBe(true)
    expect(presses.every((p) => p)).toBe(true)
    expect(w.done()).toBe(true)
    expect(elapsed).toBeLessThan(50)
  })
})

describe('waiter early presses and expects', () => {
  it('counts a key pressed up to 0.3 s before the step and lets the song pass without a hold', () => {
    const w = createWaiter(stepsFor([n('a', 60, 1), n('b', 62, 2)]))
    w.reset(0)
    expect(w.press(60, 0.75)).toBe(true)
    expect(w.progress()).toEqual({ step: 1, total: 2 })
    expect(w.holdAt(1, none)).toBeUndefined()
    expect(w.holdAt(2, none)).toBe(2)
  })

  it('does not count a key pressed more than 0.3 s before the step', () => {
    const w = createWaiter(stepsFor([n('a', 60, 1)]))
    w.reset(0)
    expect(w.press(60, 0.6)).toBe(false)
    expect(w.holdAt(1, none)).toBe(1)
    expect(w.waitingFor()).toEqual([60])
  })

  it('completes a chord from early taps in any order', () => {
    const w = createWaiter(stepsFor([n('a', 60, 1), n('b', 64, 1)]))
    w.reset(0)
    expect(w.press(64, 0.8)).toBe(false)
    expect(w.press(60, 0.9)).toBe(true)
    expect(w.holdAt(1, none)).toBeUndefined()
    expect(w.done()).toBe(true)
  })

  it('keeps early taps of a chord when the song arrives, and waits for the rest', () => {
    const w = createWaiter(stepsFor([n('a', 60, 1), n('b', 64, 1)]))
    w.reset(0)
    w.press(60, 0.9)
    expect(w.holdAt(1, none)).toBe(1)
    expect(w.waitingFor()).toEqual([64])
  })

  it('expects the pitches of the current step, also after they were pressed', () => {
    const w = createWaiter(stepsFor([n('a', 60, 1), n('b', 64, 1), n('c', 67, 2)]))
    w.reset(0)
    expect(w.expects(60)).toBe(true)
    expect(w.expects(67)).toBe(false)
    w.press(60, 1)
    expect(w.expects(60)).toBe(true)
    w.press(64, 1)
    expect(w.expects(67)).toBe(true)
    expect(w.expects(60)).toBe(false)
  })

  it('expects nothing when the song is done', () => {
    const w = createWaiter(stepsFor([n('a', 60, 1)]))
    w.reset(0)
    w.press(60, 1)
    expect(w.expects(60)).toBe(false)
  })
})

describe('waiter early allowance', () => {
  it('counts a press up to earlyS before the step, 0.3 s by default', () => {
    const w = createWaiter(stepsFor([n('a', 60, 2)]))
    w.reset(0)
    expect(w.press(60, 1.69)).toBe(false)
    expect(w.press(60, 1.7)).toBe(true)
  })

  it('uses a smaller earlyS when given (fast songs)', () => {
    const w = createWaiter(stepsFor([n('a', 60, 2)]), { earlyS: 0.15 })
    w.reset(0)
    expect(w.press(60, 1.8)).toBe(false)
    expect(w.press(60, 1.85)).toBe(true)
  })

  it('setEarlyS changes the allowance without losing the place', () => {
    const w = createWaiter(stepsFor([n('a', 60, 2), n('b', 62, 4)]))
    w.reset(0)
    w.setEarlyS(0.1)
    expect(w.press(60, 1.85)).toBe(false)
    expect(w.press(60, 1.9)).toBe(true)
    expect(w.progress().step).toBe(1)
  })
})

describe('nextStartS', () => {
  it('is the start of the step the song waits for, and undefined when none is left', () => {
    const w = createWaiter([
      { startS: 1, pitches: [60] },
      { startS: 3, pitches: [62] }
    ])
    expect(w.nextStartS()).toBe(1)
    w.holdAt(1, new Set())
    w.press(60, 1)
    expect(w.nextStartS()).toBe(3)
    w.reset(2)
    expect(w.nextStartS()).toBe(3)
    w.holdAt(3, new Set([62]))
    expect(w.nextStartS()).toBeUndefined()
  })
})
