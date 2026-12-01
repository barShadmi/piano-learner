import { describe, expect, it } from 'vitest'
import { barOfTime, loopBarsLabel, loopTheseBarsShown, slipBars, slipText, slipTimes } from './slips'

// Four bars of 2 seconds each: bar 1 starts at 0, bar 2 at 2, bar 3 at 4, bar 4 at 6.
const STARTS = [0, 2, 4, 6]

describe('barOfTime', () => {
  it('gives the 1-based bar a time falls in, and clamps to the first and last bar', () => {
    expect(barOfTime(0, STARTS)).toBe(1)
    expect(barOfTime(1.99, STARTS)).toBe(1)
    expect(barOfTime(2, STARTS)).toBe(2)
    expect(barOfTime(7.5, STARTS)).toBe(4)
    expect(barOfTime(-1, STARTS)).toBe(1)
    expect(barOfTime(99, STARTS)).toBe(4)
  })
})

describe('slipBars', () => {
  it('names the one bar with the most slips', () => {
    expect(slipBars([4.1, 4.5, 5, 0.5], STARTS)).toEqual({ fromBar: 3, toBar: 3 })
  })

  it('joins two neighbouring bars that tie', () => {
    expect(slipBars([2.1, 2.5, 4.1, 4.5, 0.2], STARTS)).toEqual({ fromBar: 2, toBar: 3 })
  })

  it('names no bar when the tied bars are not neighbours', () => {
    expect(slipBars([0.5, 0.7, 6.5, 6.7], STARTS)).toBeUndefined()
  })

  it('names no bar when the most slips in any bar is one', () => {
    expect(slipBars([0.5, 6.5], STARTS)).toBeUndefined()
    expect(slipBars([0.5], STARTS)).toBeUndefined()
  })

  it('names at most two bars when three in a row tie', () => {
    expect(slipBars([0.5, 0.6, 2.5, 2.6, 4.5, 4.6], STARTS)).toEqual({ fromBar: 1, toBar: 2 })
  })

  it('gives undefined when there are no slips or no bars', () => {
    expect(slipBars([], STARTS)).toBeUndefined()
    expect(slipBars([1], [])).toBeUndefined()
  })
})

describe('slipText', () => {
  it('says bar for one and bars for two', () => {
    expect(slipText({ fromBar: 3, toBar: 3 })).toBe('Most slips in bar 3.')
    expect(slipText({ fromBar: 3, toBar: 4 })).toBe('Most slips in bars 3 and 4.')
  })
})

describe('slipText with the beats of a bar', () => {
  it('adds which group of beats the bar is when the beats per bar are known', () => {
    expect(slipText({ fromBar: 6, toBar: 6, beatsPerBar: 4 })).toBe('Most slips in bar 6 (the 6th group of 4 beats).')
    expect(slipText({ fromBar: 1, toBar: 1, beatsPerBar: 3 })).toBe('Most slips in bar 1 (the 1st group of 3 beats).')
    expect(slipText({ fromBar: 2, toBar: 2, beatsPerBar: 4 })).toBe('Most slips in bar 2 (the 2nd group of 4 beats).')
    expect(slipText({ fromBar: 3, toBar: 3, beatsPerBar: 4 })).toBe('Most slips in bar 3 (the 3rd group of 4 beats).')
    expect(slipText({ fromBar: 12, toBar: 12, beatsPerBar: 4 })).toBe('Most slips in bar 12 (the 12th group of 4 beats).')
    expect(slipText({ fromBar: 21, toBar: 21, beatsPerBar: 4 })).toBe('Most slips in bar 21 (the 21st group of 4 beats).')
  })
  it('says plain bar when the beats per bar are not known, and for two bars', () => {
    expect(slipText({ fromBar: 6, toBar: 6 })).toBe('Most slips in bar 6.')
    expect(slipText({ fromBar: 3, toBar: 4, beatsPerBar: 4 })).toBe('Most slips in bars 3 and 4.')
  })
  it('the short wording leaves the beats out', () => {
    expect(slipText({ fromBar: 6, toBar: 6, beatsPerBar: 4 }, true)).toBe('Most slips in bar 6.')
  })
})

describe('loopBarsLabel', () => {
  it('names the bars the button loops', () => {
    expect(loopBarsLabel({ fromBar: 6, toBar: 6 })).toBe('Loop bar 6')
    expect(loopBarsLabel({ fromBar: 3, toBar: 4 })).toBe('Loop bars 3 and 4')
  })
})

describe('slipTimes', () => {
  it('collects missed and late notes by their start and every wrong key by its time', () => {
    const starts = new Map([
      ['a', 0.5],
      ['b', 2.5],
      ['c', 4.5],
      ['d', 6.5]
    ])
    const results = [
      { id: 'a', status: 'hit' as const, timing: 'on-time' as const },
      { id: 'b', status: 'missed' as const },
      { id: 'c', status: 'hit' as const, timing: 'late' as const },
      { id: 'd', status: 'hit' as const, timing: 'early' as const }
    ]
    expect(slipTimes(results, starts, [{ pitch: 60, atS: 1 }])).toEqual([2.5, 4.5, 1])
  })

  it('skips a note whose start is unknown', () => {
    expect(slipTimes([{ id: 'x', status: 'missed' }], new Map(), [])).toEqual([])
  })
})

describe('loopTheseBarsShown', () => {
  const bars = { fromBar: 2, toBar: 3 }
  it('shows the button when there are slips and no loop is on those bars', () => {
    expect(loopTheseBarsShown(bars, { on: false, fromBar: 1, toBar: 4 }, 4)).toBe(true)
    expect(loopTheseBarsShown(bars, { on: true, fromBar: 1, toBar: 3 }, 4)).toBe(true)
  })

  it('hides it with no slips', () => {
    expect(loopTheseBarsShown(undefined, { on: false, fromBar: 1, toBar: 4 }, 4)).toBe(false)
  })

  it('hides it when the loop is already on exactly those bars', () => {
    expect(loopTheseBarsShown(bars, { on: true, fromBar: 2, toBar: 3 }, 4)).toBe(false)
  })

  it('hides it when the bars are the whole song', () => {
    expect(loopTheseBarsShown({ fromBar: 1, toBar: 4 }, { on: false, fromBar: 1, toBar: 4 }, 4)).toBe(false)
  })
})
