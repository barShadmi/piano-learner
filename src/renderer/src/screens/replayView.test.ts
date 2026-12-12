import { describe, expect, it } from 'vitest'
import { keyboardLayout } from '../keyboard/layout'
import {
  clockText,
  laneEvents,
  fitSpan,
  jumpTimeFor,
  keyStepFor,
  marksFor,
  movedText,
  noteLabel,
  noteBox,
  noteColumn,
  pitchSpan,
  placeChip,
  runLine,
  sliderText,
  syncScroll,
  windowOf,
  whiteKeyCount
} from './replayView'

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
  it('is whole octaves, from the C at or under the lowest note to the B at or over the highest', () => {
    expect(pitchSpan([{ pitch: 62 }, { pitch: 78 }])).toEqual({ low: 60, high: 83 })
    expect(pitchSpan([{ pitch: 60 }])).toEqual({ low: 60, high: 71 })
    expect(pitchSpan([{ pitch: 59 }, { pitch: 72 }])).toEqual({ low: 48, high: 83 })
  })
  it('stays on the 88 keys', () => {
    expect(pitchSpan([{ pitch: 21 }]).low).toBe(21)
    expect(pitchSpan([{ pitch: 108 }]).high).toBe(108)
  })
  it('has a span around middle C for no notes', () => {
    const span = pitchSpan([])
    expect(span.low).toBeLessThan(60)
    expect(span.high).toBeGreaterThan(60)
  })
})

describe('whiteKeyCount and fitSpan', () => {
  it('counts the white keys of a span', () => {
    expect(whiteKeyCount(60, 71)).toBe(7)
    expect(whiteKeyCount(36, 83)).toBe(28)
  })
  it('pads by one octave each side when that still leaves 16 px for every white key', () => {
    const fit = fitSpan({ low: 60, high: 71 }, 600)
    expect(fit).toEqual({ low: 48, high: 83, minWidthPx: undefined })
  })
  it('keeps the plain span when the padded one would be too narrow', () => {
    // 36 to 83 is 28 white keys: 448 px. Padded it is 42 white keys: 672 px, more than 600.
    expect(fitSpan({ low: 36, high: 83 }, 600)).toEqual({ low: 36, high: 83, minWidthPx: undefined })
  })
  it('asks for a wider lane (a sideways scroll) only when even the plain span has columns under 16 px', () => {
    expect(fitSpan({ low: 24, high: 107 }, 600)).toEqual({ low: 24, high: 107, minWidthPx: 49 * 16 })
  })
  it('does not pad past the 88 keys', () => {
    const fit = fitSpan({ low: 21, high: 35 }, 900)
    expect(fit.low).toBe(21)
    expect(fit.high).toBe(47)
  })
})

describe('windowOf', () => {
  const notes = [0, 1, 2, 3, 4, 5].map((startS) => ({ startS }))
  it('gives the notes that start from a time up to a time, found by halving', () => {
    expect(windowOf(notes, 1.5, 4)).toEqual([2, 5])
    expect(windowOf(notes, -5, 100)).toEqual([0, 6])
    expect(windowOf(notes, 9, 10)).toEqual([6, 6])
    expect(windowOf([], 0, 1)).toEqual([0, 0])
  })
})

describe('movedText', () => {
  it('says where a jump went, in words', () => {
    expect(movedText(2, 19)).toBe('Moved to 0:02 of 0:19')
  })
})

describe('runLine', () => {
  const at = new Date(2026, 11, 4, 10, 30).getTime()
  it('says the date, mode, hands, tempo and score in plain words', () => {
    const line = runLine({ at, mode: 'watch', hands: 'both', tempoPercent: 50, score: { pitchPercent: 90, mode: 'watch' } })
    expect(line).toBe('4 Dec 2026 · Play along · Both hands · Speed 50% · 90% notes right')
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
  const keys = keyboardLayout(60, 71)
  const key = (pitch: number) => keys.find((k) => k.note === pitch)!
  it('a white note is exactly its key, with a pixel to spare at each side', () => {
    expect(noteColumn(key(62), 30)).toEqual({ x: 31, width: 28 })
  })
  it('a black note is as wide as its (narrower) key', () => {
    const black = noteColumn(key(61), 30)
    expect(black.width).toBeCloseTo(0.6 * 30 - 2, 6)
    expect(black.x).toBeCloseTo(19, 6)
  })
})

describe('noteLabel', () => {
  // A letter is 8 px wide, a digit 8 px: "R" 8, "R2" 16.
  const width = (text: string): number => text.length * 8
  it('puts the hand letter and the finger inside a note that is tall and wide enough', () => {
    expect(noteLabel(width, 20, 30, 'right', 2)).toEqual({ where: 'inside', text: 'R2' })
  })
  it('keeps the finger number inside a narrower note (a black key) with a stripe on the hand edge, as the falling notes do', () => {
    expect(noteLabel(width, 12, 30, 'left', 3)).toEqual({ where: 'inside', text: '3', stripe: 'left' })
    expect(noteLabel(width, 12, 30, 'right', 2)).toEqual({ where: 'inside', text: '2', stripe: 'right' })
  })
  it('keeps only the letter inside a narrow note that has no finger', () => {
    expect(noteLabel(width, 12, 30, 'left', undefined)).toEqual({ where: 'inside', text: 'L' })
  })
  it('puts the whole label beside a note too narrow even for the digit', () => {
    expect(noteLabel(width, 9, 30, 'right', 2)).toEqual({ where: 'beside', text: 'R2' })
  })
  it('puts the label inside a note exactly as tall as the shortest note drawn (16 px)', () => {
    expect(noteLabel(width, 20, 16, 'right', 2)).toEqual({ where: 'inside', text: 'R2' })
  })
  it('puts the letter and finger beside a note that is too short or too narrow for it', () => {
    expect(noteLabel(width, 20, 10, 'right', 2)).toEqual({ where: 'beside', text: 'R2' })
    expect(noteLabel(width, 7, 30, 'left', undefined)).toEqual({ where: 'beside', text: 'L' })
  })
})

describe('placeChip', () => {
  const bounds = { width: 200, top: 4, bottom: 150 }
  const size = { w: 40, h: 20 }
  const anchor = { x: 80, y: 60, w: 16, h: 20 }
  it('puts the chip to the right of the note when that is free', () => {
    expect(placeChip(size, anchor, bounds, [])).toEqual({ x: 100, y: 60 })
  })
  it('tries the left side when a note is in the way on the right', () => {
    expect(placeChip(size, anchor, bounds, [{ x: 100, y: 50, w: 20, h: 60 }])).toEqual({ x: 36, y: 60 })
  })
  it('tries above when both sides are in the way', () => {
    const got = placeChip(size, anchor, bounds, [{ x: 100, y: 60, w: 20, h: 60 }, { x: 20, y: 60, w: 50, h: 60 }])
    expect(got).toEqual({ x: 80, y: 36 })
  })
  it('keeps a gap of 4 px from a note: a chip that would touch one goes to the next place', () => {
    // A note 3 px right of the chip's first place: too close, so the chip goes left.
    expect(placeChip(size, anchor, bounds, [{ x: 143, y: 50, w: 20, h: 60 }])).toEqual({ x: 36, y: 60 })
    // A note exactly 4 px away leaves the gap that is wanted.
    expect(placeChip(size, anchor, bounds, [{ x: 144, y: 50, w: 20, h: 60 }])).toEqual({ x: 100, y: 60 })
  })
  it('skips the chip when no place is free', () => {
    const wall = [{ x: 0, y: 0, w: 200, h: 150 }]
    expect(placeChip(size, anchor, bounds, wall)).toBeUndefined()
  })
  it('keeps the chip inside the lane: not above 4 px from the top, not over the edges', () => {
    expect(placeChip(size, { x: 80, y: -10, w: 16, h: 20 }, bounds, [])?.y).toBe(4)
    expect(placeChip(size, { x: 190, y: 60, w: 8, h: 20 }, bounds, [])).toEqual({ x: 146, y: 60 })
    const above = placeChip(size, { x: 80, y: 10, w: 16, h: 20 }, bounds, [{ x: 100, y: 0, w: 20, h: 100 }, { x: 20, y: 0, w: 50, h: 100 }])
    expect(above).toBeUndefined()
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

describe('marksFor (a Learn run waits for the key, so it has no timing words)', () => {
  const marks = [
    { kind: 'missed' as const, atS: 1, pitch: 60, words: 'You did not play C4 here.' },
    { kind: 'early' as const, atS: 2, pitch: 62, words: 'You played D4 0.3 seconds early.' },
    { kind: 'late' as const, atS: 3, pitch: 64, words: 'You played E4 0.4 seconds late.' },
    { kind: 'wrong' as const, atS: 4, pitch: 65, words: 'You played F4 where it was not asked.' }
  ]
  it('drops early and late for a Learn run', () => {
    expect(marksFor('learn', marks).map((m) => m.kind)).toEqual(['missed', 'wrong'])
  })
  it('keeps every mark for a Play along run', () => {
    expect(marksFor('watch', marks)).toHaveLength(4)
    expect(marksFor('play', marks)).toHaveLength(4)
  })
})

describe('laneEvents', () => {
  const note = (id: string, pitch: number, startS: number, endS: number) => ({ id, pitch, hand: 'right' as const, startS, endS })

  it('turns lane notes into note on and note off events in real milliseconds', () => {
    const plan = laneEvents([note('a', 60, 0.5, 1), note('b', 64, 1, 1.5)])
    expect(plan.leadS).toBe(0)
    expect(plan.events.map((e) => [e.timeMs, e.note, e.on])).toEqual([
      [500, 60, true],
      [1000, 60, false],
      [1000, 64, true],
      [1500, 64, false]
    ])
  })

  it('keeps a wrong key and an early or late press at the time it was pressed', () => {
    const plan = laneEvents([note('wrong-0', 62, 2.1, 2.3), note('a', 60, 2, 2.4)])
    expect(plan.events.find((e) => e.note === 62 && e.on)?.timeMs).toBe(2100)
    expect(plan.events.find((e) => e.note === 60 && e.on)?.timeMs).toBe(2000)
  })

  it('moves everything later by the lead when a key was pressed before the song started, so the gaps stay the same', () => {
    const plan = laneEvents([note('wrong-0', 62, -0.3, -0.1), note('a', 60, 0.2, 0.6)])
    expect(plan.leadS).toBeCloseTo(0.3)
    expect(plan.events.find((e) => e.note === 62 && e.on)?.timeMs).toBe(0)
    expect(plan.events.find((e) => e.note === 60 && e.on)?.timeMs).toBe(500)
  })

  it('has no events and no lead for an empty lane', () => {
    expect(laneEvents([])).toEqual({ events: [], leadS: 0, cut: false })
  })
})
