import { describe, expect, it } from 'vitest'
import { clockText, jumpTimeFor, keyStepFor, laneMinWidth, noteBox, noteColumn, syncScroll, pitchSpan, runLine, sliderText } from './replayView'

describe('clockText and sliderText', () => {
  it('writes minutes and seconds', () => {
    expect(clockText(0)).toBe('0:00')
    expect(clockText(65.9)).toBe('1:05')
    expect(clockText(130)).toBe('2:10')
  })
  it('says the time of the total', () => {
    expect(sliderText(65, 130)).toBe('1:05 of 2:10')
  })
  it('never goes below zero or above the total', () => {
    expect(sliderText(-3, 130)).toBe('0:00 of 2:10')
    expect(sliderText(500, 130)).toBe('2:10 of 2:10')
  })
})

describe('keyStepFor', () => {
  it('moves one second with the arrows and five with the page keys', () => {
    expect(keyStepFor('ArrowRight', 10, 100)).toBe(11)
    expect(keyStepFor('ArrowUp', 10, 100)).toBe(11)
    expect(keyStepFor('ArrowLeft', 10, 100)).toBe(9)
    expect(keyStepFor('ArrowDown', 10, 100)).toBe(9)
    expect(keyStepFor('PageUp', 10, 100)).toBe(15)
    expect(keyStepFor('PageDown', 10, 100)).toBe(5)
  })
  it('Home and End go to the ends, and the ends are not passed', () => {
    expect(keyStepFor('Home', 10, 100)).toBe(0)
    expect(keyStepFor('End', 10, 100)).toBe(100)
    expect(keyStepFor('ArrowLeft', 0.4, 100)).toBe(0)
    expect(keyStepFor('ArrowRight', 99.5, 100)).toBe(100)
  })
  it('gives nothing for other keys', () => {
    expect(keyStepFor('a', 10, 100)).toBeUndefined()
  })
})

describe('jumpTimeFor', () => {
  it('lands one second before the mark, so the note is seen coming', () => {
    expect(jumpTimeFor(12, 100)).toBe(11)
  })
  it('stays inside the replay', () => {
    expect(jumpTimeFor(0.4, 100)).toBe(0)
    expect(jumpTimeFor(500, 100)).toBe(100)
  })
})

describe('pitchSpan', () => {
  it('covers every note with a key to spare on each side', () => {
    expect(pitchSpan([{ pitch: 60 }, { pitch: 72 }])).toEqual({ low: 59, high: 73 })
  })
  it('is at least an octave and a bit wide, and stays inside 0 to 127', () => {
    const span = pitchSpan([{ pitch: 60 }])
    expect(span.high - span.low).toBeGreaterThanOrEqual(12)
    expect(pitchSpan([{ pitch: 0 }]).low).toBe(0)
    expect(pitchSpan([{ pitch: 127 }]).high).toBe(127)
  })
  it('has a middle-C span for no notes', () => {
    const span = pitchSpan([])
    expect(span.low).toBeLessThan(60)
    expect(span.high).toBeGreaterThan(60)
  })
})

describe('runLine', () => {
  const at = new Date(2026, 11, 4, 10, 30).getTime()
  it('says the date, mode, hands, tempo and score in plain words', () => {
    const line = runLine({ at, mode: 'watch', hands: 'both', tempoPercent: 50, score: { pitchPercent: 90, mode: 'watch' } })
    expect(line).toBe('4 Dec 2026 · Play along · Both hands · Speed 50% · 90% right')
  })
  it('names Learn and a single hand, and says right first time for Learn', () => {
    const line = runLine({ at, mode: 'learn', hands: 'left', tempoPercent: 100, score: { pitchPercent: 75, mode: 'learn' } })
    expect(line).toBe('4 Dec 2026 · Learn · Left hand · Speed 100% · 75% right first time')
  })
  it('leaves the score out when it cannot be read', () => {
    expect(runLine({ at, mode: 'watch', hands: 'right', tempoPercent: 100, score: null })).toBe('4 Dec 2026 · Play along · Right hand · Speed 100%')
  })
})

describe('noteBox', () => {
  // The hit line is at y 300 and 3 seconds fill it: 100 px per second.
  it('puts a note that starts now with its bottom edge on the hit line', () => {
    expect(noteBox(10, 11, 10, 300, 100)).toEqual({ top: 200, bottom: 300 })
  })
  it('puts a note that starts in two seconds two hundred pixels higher', () => {
    expect(noteBox(12, 13, 10, 300, 100)).toEqual({ top: 0, bottom: 100 })
  })
  it('cuts a note that has reached the line at the line, and one that is over at nothing', () => {
    expect(noteBox(9.5, 10.5, 10, 300, 100)).toEqual({ top: 250, bottom: 300 })
    expect(noteBox(8, 9, 10, 300, 100)).toBeUndefined()
  })
  it('gives nothing for a note still above the top', () => {
    expect(noteBox(14, 15, 10, 300, 100)).toBeUndefined()
  })
  it('keeps a very short note tall enough for its label', () => {
    const box = noteBox(10, 10.01, 10, 300, 100)!
    expect(box.bottom - box.top).toBeGreaterThanOrEqual(16)
  })
})

describe('lane columns', () => {
  it('a note is exactly one key column wide, with a pixel to spare at each side, over its own key', () => {
    expect(noteColumn(62, 60, 30)).toEqual({ x: 61, width: 28 })
  })
  it('a lane is wide enough for a column of at least 16 px, so a hand letter fits', () => {
    expect(laneMinWidth(20)).toBe(320)
    expect(laneMinWidth(61)).toBe(976)
  })
})

describe('syncScroll', () => {
  const box = (left: number): HTMLElement => ({ scrollLeft: left }) as HTMLElement
  it('sets every other lane to the scrolled lane\'s place', () => {
    const a = box(40)
    const b = box(0)
    const c = box(5)
    syncScroll(a, [a, b, c])
    expect([a.scrollLeft, b.scrollLeft, c.scrollLeft]).toEqual([40, 40, 40])
  })
  it('does not write to a lane that is already there, so the scroll events it causes stop at once', () => {
    const writes: number[] = []
    const a = box(40)
    const b = { get scrollLeft() { return 40 }, set scrollLeft(v: number) { writes.push(v) } } as HTMLElement
    syncScroll(a, [a, b])
    expect(writes).toEqual([])
  })
})
