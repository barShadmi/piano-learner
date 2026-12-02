import { describe, expect, it } from 'vitest'
import type { SettingStorage } from './localSetting'
import {
  clearFingers,
  loadFingers,
  saveFingers,
  setFinger,
  type FingerMap
} from './fingers'
import type { Finger } from './song/types'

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

describe('loadFingers', () => {
  it('gives an empty map when nothing is stored', () => {
    expect(loadFingers(memoryStorage(), 'song-1')).toEqual({})
  })

  it('reads the value stored under fingers:<songId>', () => {
    const storage = memoryStorage({
      'fingers:song-1': JSON.stringify({ 'r0': 1, 'r1': 3 })
    })
    expect(loadFingers(storage, 'song-1')).toEqual({ r0: 1, r1: 3 })
  })

  it('does not read another song\'s fingers', () => {
    const storage = memoryStorage({
      'fingers:song-2': JSON.stringify({ r0: 4 })
    })
    expect(loadFingers(storage, 'song-1')).toEqual({})
  })

  it('gives an empty map for corrupt stored text', () => {
    const storage = memoryStorage({ 'fingers:song-1': '{not json' })
    expect(loadFingers(storage, 'song-1')).toEqual({})
  })

  it('gives an empty map when the stored value is not an object', () => {
    expect(loadFingers(memoryStorage({ 'fingers:song-1': JSON.stringify('3') }), 'song-1')).toEqual({})
    expect(loadFingers(memoryStorage({ 'fingers:song-1': JSON.stringify(3) }), 'song-1')).toEqual({})
    expect(loadFingers(memoryStorage({ 'fingers:song-1': 'null' }), 'song-1')).toEqual({})
  })

  it('gives an empty map when the stored value is an array', () => {
    const storage = memoryStorage({ 'fingers:song-1': JSON.stringify([1, 2, 3]) })
    expect(loadFingers(storage, 'song-1')).toEqual({})
  })

  it('drops entries whose finger is not a whole number from 1 to 5, and keeps the rest', () => {
    const storage = memoryStorage({
      'fingers:song-1': JSON.stringify({
        ok1: 1,
        ok5: 5,
        zero: 0,
        six: 6,
        half: 2.5,
        text: '3',
        nothing: null,
        nested: { a: 1 }
      })
    })
    expect(loadFingers(storage, 'song-1')).toEqual({ ok1: 1, ok5: 5 })
  })

  it('gives an empty map when storage throws', () => {
    expect(loadFingers(brokenStorage, 'song-1')).toEqual({})
  })
})

describe('saveFingers', () => {
  it('writes the map under fingers:<songId> as JSON', () => {
    const storage = memoryStorage()
    saveFingers(storage, 'song-1', { r0: 2, r1: 4 })
    expect(storage.data.get('fingers:song-1')).toBe(JSON.stringify({ r0: 2, r1: 4 }))
  })

  it('writes only valid fingers', () => {
    const storage = memoryStorage()
    saveFingers(storage, 'song-1', { r0: 2, bad: 9 as Finger, half: 1.5 as Finger })
    expect(storage.data.get('fingers:song-1')).toBe(JSON.stringify({ r0: 2 }))
  })

  it('round-trips through loadFingers', () => {
    const storage = memoryStorage()
    saveFingers(storage, 'song-1', { r0: 5, l3: 1 })
    expect(loadFingers(storage, 'song-1')).toEqual({ r0: 5, l3: 1 })
  })

  it('does not throw when storage throws', () => {
    expect(() => saveFingers(brokenStorage, 'song-1', { r0: 1 })).not.toThrow()
  })
})

describe('setFinger', () => {
  it('adds a finger for a note', () => {
    expect(setFinger({}, 'r0', 3)).toEqual({ r0: 3 })
  })

  it('replaces the finger of a note that already has one', () => {
    expect(setFinger({ r0: 1, r1: 2 }, 'r0', 4)).toEqual({ r0: 4, r1: 2 })
  })

  it('returns a new map and does not change the one it is given', () => {
    const before: FingerMap = { r0: 1 }
    const after = setFinger(before, 'r1', 2)
    expect(after).not.toBe(before)
    expect(before).toEqual({ r0: 1 })
  })
})

describe('clearFingers', () => {
  it('removes the listed notes', () => {
    expect(clearFingers({ r0: 1, r1: 2, r2: 3 }, ['r0', 'r2'])).toEqual({ r1: 2 })
  })

  it('leaves the map as it is when the list is empty', () => {
    expect(clearFingers({ r0: 1 }, [])).toEqual({ r0: 1 })
  })

  it('ignores ids that are not in the map', () => {
    expect(clearFingers({ r0: 1 }, ['nope'])).toEqual({ r0: 1 })
  })

  it('returns a new map and does not change the one it is given', () => {
    const before: FingerMap = { r0: 1, r1: 2 }
    const after = clearFingers(before, ['r0'])
    expect(after).not.toBe(before)
    expect(before).toEqual({ r0: 1, r1: 2 })
  })
})
