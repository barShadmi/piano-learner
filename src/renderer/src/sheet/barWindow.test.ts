import { describe, expect, it } from 'vitest'
import { barAtBeat, barWindow, firstStepOfBar, LONG_SONG_BARS, nextBarWindow, windowsAfter } from './barWindow'

describe('barWindow', () => {
  it('draws everything (no window) for a song of up to 24 bars', () => {
    expect(LONG_SONG_BARS).toBe(24)
    expect(barWindow(0, 24)).toBeUndefined()
    expect(barWindow(23, 24)).toBeUndefined()
    expect(barWindow(0, 1)).toBeUndefined()
  })

  it('gives a window for a song of 25 bars or more', () => {
    expect(barWindow(0, 25)).toBeDefined()
  })

  it('starts at the first bar, with 16 bars, at the beginning of a long song', () => {
    expect(barWindow(0, 40)).toEqual({ from: 0, to: 15 })
  })

  it('keeps 4 bars behind and moves in steps of 8 bars', () => {
    expect(barWindow(20, 40)).toEqual({ from: 12, to: 31 })
  })

  it('is the same window for every bar of one step, so the music is not drawn again on every bar', () => {
    const first = barWindow(16, 40)
    for (let bar = 16; bar < 24; bar++) expect(barWindow(bar, 40)).toEqual(first)
    expect(barWindow(24, 40)).not.toEqual(first)
  })

  it('stops at the last bar', () => {
    expect(barWindow(39, 40)).toEqual({ from: 28, to: 39 })
  })

  it('always holds the bar, at least 8 bars ahead of it where the song has them, and never more than 20 bars', () => {
    const total = 100
    for (let bar = 0; bar < total; bar++) {
      const w = barWindow(bar, total)!
      expect(w.from).toBeLessThanOrEqual(bar)
      expect(w.to).toBeGreaterThanOrEqual(Math.min(total - 1, bar + 8))
      expect(w.to - w.from + 1).toBeLessThanOrEqual(20)
    }
  })

  it('treats a bar outside the song as the nearest bar', () => {
    expect(barWindow(-3, 40)).toEqual(barWindow(0, 40))
    expect(barWindow(500, 40)).toEqual(barWindow(39, 40))
  })
})

describe('barAtBeat', () => {
  const starts = [0, 4, 8, 12]
  it('finds the bar that holds the beat', () => {
    expect(barAtBeat(starts, 0)).toBe(0)
    expect(barAtBeat(starts, 3.99)).toBe(0)
    expect(barAtBeat(starts, 4)).toBe(1)
    expect(barAtBeat(starts, 100)).toBe(3)
  })
  it('is the first bar before the song starts and for an empty list', () => {
    expect(barAtBeat(starts, -2)).toBe(0)
    expect(barAtBeat([], 5)).toBe(0)
  })
})

describe('firstStepOfBar', () => {
  const onsets = [0, 1, 2, 4, 5, 8]
  it('counts the onsets before the bar start: the cursor step the bar begins on', () => {
    expect(firstStepOfBar(onsets, 0)).toBe(0)
    expect(firstStepOfBar(onsets, 4)).toBe(3)
    expect(firstStepOfBar(onsets, 8)).toBe(5)
  })
  it('keeps the last step when the bar starts after every onset', () => {
    expect(firstStepOfBar(onsets, 20)).toBe(5)
    expect(firstStepOfBar([], 4)).toBe(0)
  })
})

describe('nextBarWindow', () => {
  it('is the window that starts at the next step, to draw from 4 bars before the window changes', () => {
    expect(nextBarWindow(2, 40)).toEqual({ window: { from: 4, to: 23 }, drawFromBar: 4 })
    expect(nextBarWindow(9, 40)).toEqual({ window: { from: 12, to: 31 }, drawFromBar: 12 })
  })

  it('is the same for every bar of one step', () => {
    expect(nextBarWindow(8, 40)).toEqual(nextBarWindow(15, 40))
  })

  it('is nothing for a short song and in the last window', () => {
    expect(nextBarWindow(3, 24)).toBeUndefined()
    expect(nextBarWindow(39, 40)).toBeUndefined()
    expect(nextBarWindow(33, 40)).toBeUndefined()
  })
})

describe('windowsAfter', () => {
  it('lists the windows that follow, nearest first, each with the bar to draw it from', () => {
    expect(windowsAfter(2, 40, 2)).toEqual([
      { window: { from: 4, to: 23 }, drawFromBar: 4 },
      { window: { from: 12, to: 31 }, drawFromBar: 12 }
    ])
  })

  it('stops at the last window, and the first one is nextBarWindow', () => {
    expect(windowsAfter(30, 40, 5)).toEqual([{ window: { from: 28, to: 39 }, drawFromBar: 28 }])
    expect(windowsAfter(2, 40, 1)[0]).toEqual(nextBarWindow(2, 40))
    expect(windowsAfter(3, 24, 2)).toEqual([])
  })

  it('stops at windows the cursor can reach: those that begin by a given last bar', () => {
    // A loop to bar 29: the window of bars 28 to 39 begins at bar 32 and is never reached.
    expect(windowsAfter(1, 40, 5, 29).map((a) => a.window)).toEqual([
      { from: 4, to: 23 },
      { from: 12, to: 31 },
      { from: 20, to: 39 }
    ])
    expect(windowsAfter(1, 40, 5, 7)).toEqual([])
  })
})
