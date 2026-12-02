import { describe, expect, it } from 'vitest'
import type { SettingStorage } from './localSetting'
import {
  clampLoop,
  defaultLoop,
  inSection,
  loadLoop,
  loopSpan,
  saveLoop,
  type LoopSetting
} from './loop'

/** A storage that keeps values in a Map, like localStorage would. */
function memoryStorage(initial: Record<string, string> = {}): SettingStorage & {
  data: Map<string, string>
} {
  const data = new Map(Object.entries(initial))
  return {
    data,
    getItem: (key) => (data.has(key) ? (data.get(key) as string) : null),
    setItem: (key, value) => {
      data.set(key, value)
    }
  }
}

/** A storage where every call throws, like a locked-down browser profile. */
const brokenStorage: SettingStorage = {
  getItem: () => {
    throw new Error('no storage')
  },
  setItem: () => {
    throw new Error('no storage')
  }
}

describe('defaultLoop', () => {
  it('is off and covers the whole song', () => {
    expect(defaultLoop(12)).toEqual({ on: false, fromBar: 1, toBar: 12 })
  })

  it('works for a one-bar song', () => {
    expect(defaultLoop(1)).toEqual({ on: false, fromBar: 1, toBar: 1 })
  })

  it('gives one bar for a song with no bars', () => {
    expect(defaultLoop(0)).toEqual({ on: false, fromBar: 1, toBar: 1 })
  })
})

describe('clampLoop', () => {
  it('keeps a valid range as it is', () => {
    const setting: LoopSetting = { on: true, fromBar: 5, toBar: 8 }
    expect(clampLoop(setting, 12)).toEqual({ on: true, fromBar: 5, toBar: 8 })
  })

  it('keeps the on flag', () => {
    expect(clampLoop({ on: false, fromBar: 2, toBar: 3 }, 12).on).toBe(false)
    expect(clampLoop({ on: true, fromBar: 2, toBar: 3 }, 12).on).toBe(true)
  })

  it('clamps toBar to the last bar', () => {
    expect(clampLoop({ on: true, fromBar: 10, toBar: 20 }, 12)).toEqual({
      on: true,
      fromBar: 10,
      toBar: 12
    })
  })

  it('clamps fromBar up to the first bar', () => {
    expect(clampLoop({ on: true, fromBar: -3, toBar: 2 }, 12)).toEqual({
      on: true,
      fromBar: 1,
      toBar: 2
    })
  })

  it('swaps the bars when fromBar is after toBar', () => {
    expect(clampLoop({ on: true, fromBar: 8, toBar: 5 }, 12)).toEqual({
      on: true,
      fromBar: 5,
      toBar: 8
    })
  })

  it('rounds fractional bars to whole bars', () => {
    expect(clampLoop({ on: true, fromBar: 2.4, toBar: 5.6 }, 12)).toEqual({
      on: true,
      fromBar: 2,
      toBar: 6
    })
  })

  it('gives the whole song when fromBar is not finite', () => {
    expect(clampLoop({ on: true, fromBar: Number.NaN, toBar: 4 }, 12)).toEqual({
      on: true,
      fromBar: 1,
      toBar: 12
    })
  })

  it('gives the whole song when toBar is not finite', () => {
    expect(clampLoop({ on: true, fromBar: 2, toBar: Number.POSITIVE_INFINITY }, 12)).toEqual({
      on: true,
      fromBar: 1,
      toBar: 12
    })
  })

  it('makes a one-bar loop on a one-bar song', () => {
    expect(clampLoop({ on: true, fromBar: 3, toBar: 9 }, 1)).toEqual({
      on: true,
      fromBar: 1,
      toBar: 1
    })
  })

  it('keeps a one-bar loop in the middle of a song', () => {
    expect(clampLoop({ on: true, fromBar: 4, toBar: 4 }, 12)).toEqual({
      on: true,
      fromBar: 4,
      toBar: 4
    })
  })

  it('keeps a one-bar loop on the last bar', () => {
    expect(clampLoop({ on: true, fromBar: 12, toBar: 12 }, 12)).toEqual({
      on: true,
      fromBar: 12,
      toBar: 12
    })
  })
})

describe('loopSpan', () => {
  // Four bars of two seconds each, and a song that ends at 8 seconds.
  const starts = [0, 2, 4, 6]
  const songEnd = 8

  it('runs from the start of fromBar to the start of the bar after toBar', () => {
    expect(loopSpan({ on: true, fromBar: 2, toBar: 3 }, starts, songEnd)).toEqual({
      startS: 2,
      endS: 6
    })
  })

  it('runs to the song end when the loop ends on the last bar', () => {
    expect(loopSpan({ on: true, fromBar: 4, toBar: 4 }, starts, songEnd)).toEqual({
      startS: 6,
      endS: 8
    })
  })

  it('covers the whole song for the default range', () => {
    expect(loopSpan(defaultLoop(4), starts, songEnd)).toEqual({ startS: 0, endS: 8 })
  })

  it('works for a song with one bar', () => {
    expect(loopSpan(defaultLoop(1), [0], 2)).toEqual({ startS: 0, endS: 2 })
  })

  it('uses the seconds given, so a tempo change inside the section is counted in seconds', () => {
    // Bars 2 and 3 are slower here: bar 2 takes 3 seconds, bar 3 takes 4.
    const slowStarts = [0, 2, 5, 9]
    expect(loopSpan({ on: true, fromBar: 2, toBar: 3 }, slowStarts, 13)).toEqual({
      startS: 2,
      endS: 9
    })
  })

  it('gives the song end for a song with no bars', () => {
    expect(loopSpan({ on: true, fromBar: 1, toBar: 1 }, [], 3)).toEqual({ startS: 0, endS: 3 })
  })

  it('never ends before it starts', () => {
    // The last bar starts after the given song end (trailing rest or bad length).
    expect(loopSpan({ on: true, fromBar: 2, toBar: 2 }, [0, 2], 1)).toEqual({
      startS: 2,
      endS: 2
    })
  })

  it('clamps a range that is too big for the song', () => {
    expect(loopSpan({ on: true, fromBar: 3, toBar: 40 }, starts, songEnd)).toEqual({
      startS: 4,
      endS: 8
    })
  })
})

describe('inSection', () => {
  const span = { startS: 2, endS: 4 }

  it('keeps notes that start inside the section and drops the rest', () => {
    const notes = [{ startS: 1 }, { startS: 2 }, { startS: 3 }, { startS: 4 }]
    expect(inSection(notes, span)).toEqual([{ startS: 2 }, { startS: 3 }])
  })

  it('keeps a note that starts a hair before the section start', () => {
    const notes = [{ startS: 2 - 5e-7 }]
    expect(inSection(notes, span)).toEqual(notes)
  })

  it('drops a note that starts clearly before the section start', () => {
    const notes = [{ startS: 2 - 1e-3 }]
    expect(inSection(notes, span)).toEqual([])
  })

  it('keeps the order and the other fields, and does not change the input', () => {
    const notes = [
      { startS: 3, id: 'c' },
      { startS: 2, id: 'b' }
    ]
    const copy = [...notes]
    expect(inSection(notes, span)).toEqual([
      { startS: 3, id: 'c' },
      { startS: 2, id: 'b' }
    ])
    expect(notes).toEqual(copy)
  })
})

describe('loadLoop and saveLoop', () => {
  it('gives the default when nothing is saved', () => {
    expect(loadLoop(memoryStorage(), 'song-1', 12)).toEqual({ on: false, fromBar: 1, toBar: 12 })
  })

  it('gives back what was saved', () => {
    const storage = memoryStorage()
    saveLoop(storage, 'song-1', { on: true, fromBar: 5, toBar: 8 })
    expect(loadLoop(storage, 'song-1', 12)).toEqual({ on: true, fromBar: 5, toBar: 8 })
  })

  it('stores the setting under the key loop:<songId>', () => {
    const storage = memoryStorage()
    saveLoop(storage, 'song-1', { on: true, fromBar: 5, toBar: 8 })
    expect(storage.data.has('loop:song-1')).toBe(true)
    expect(JSON.parse(storage.data.get('loop:song-1') as string)).toEqual({
      on: true,
      fromBar: 5,
      toBar: 8
    })
  })

  it('keeps each song apart', () => {
    const storage = memoryStorage()
    saveLoop(storage, 'song-1', { on: true, fromBar: 2, toBar: 3 })
    expect(loadLoop(storage, 'song-2', 12)).toEqual({ on: false, fromBar: 1, toBar: 12 })
  })

  it('clamps a saved range to the song length on load', () => {
    const storage = memoryStorage()
    saveLoop(storage, 'song-1', { on: true, fromBar: 10, toBar: 20 })
    expect(loadLoop(storage, 'song-1', 12)).toEqual({ on: true, fromBar: 10, toBar: 12 })
  })

  it('gives the default for bad JSON', () => {
    const storage = memoryStorage({ 'loop:song-1': '{not json' })
    expect(loadLoop(storage, 'song-1', 12)).toEqual({ on: false, fromBar: 1, toBar: 12 })
  })

  it('gives the default for data that is not an object', () => {
    const storage = memoryStorage({ 'loop:song-1': '5' })
    expect(loadLoop(storage, 'song-1', 12)).toEqual({ on: false, fromBar: 1, toBar: 12 })
  })

  it('gives the default for wrong types', () => {
    const storage = memoryStorage({
      'loop:song-1': JSON.stringify({ on: 'yes', fromBar: 2, toBar: 3 })
    })
    expect(loadLoop(storage, 'song-1', 12)).toEqual({ on: false, fromBar: 1, toBar: 12 })
  })

  it('gives the default when a field is missing', () => {
    const storage = memoryStorage({ 'loop:song-1': JSON.stringify({ on: true, fromBar: 2 }) })
    expect(loadLoop(storage, 'song-1', 12)).toEqual({ on: false, fromBar: 1, toBar: 12 })
  })

  it('gives the default for null data', () => {
    const storage = memoryStorage({ 'loop:song-1': 'null' })
    expect(loadLoop(storage, 'song-1', 12)).toEqual({ on: false, fromBar: 1, toBar: 12 })
  })

  it('gives the default when reading storage throws', () => {
    expect(loadLoop(brokenStorage, 'song-1', 12)).toEqual({ on: false, fromBar: 1, toBar: 12 })
  })

  it('ignores errors when saving', () => {
    expect(() => saveLoop(brokenStorage, 'song-1', { on: true, fromBar: 2, toBar: 3 })).not.toThrow()
  })
})
