import { describe, expect, it } from 'vitest'
import type { SettingStorage } from './localSetting'
import {
  engineHands,
  filterNotes,
  hasSavedHands,
  loadHands,
  practised,
  saveHands
} from './hands'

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

describe('practised', () => {
  it('practises both hands on Both', () => {
    expect(practised('right', 'both')).toBe(true)
    expect(practised('left', 'both')).toBe(true)
  })

  it('practises only the right hand on Right', () => {
    expect(practised('right', 'right')).toBe(true)
    expect(practised('left', 'right')).toBe(false)
  })

  it('practises only the left hand on Left', () => {
    expect(practised('left', 'left')).toBe(true)
    expect(practised('right', 'left')).toBe(false)
  })
})

describe('filterNotes', () => {
  const notes = [
    { id: 'r1', hand: 'right' as const, pitch: 60 },
    { id: 'l1', hand: 'left' as const, pitch: 48 },
    { id: 'r2', hand: 'right' as const, pitch: 64 }
  ]

  it('keeps every note on Both', () => {
    expect(filterNotes(notes, 'both')).toEqual(notes)
  })

  it('keeps only the right-hand notes on Right, in order', () => {
    expect(filterNotes(notes, 'right').map((n) => n.id)).toEqual(['r1', 'r2'])
  })

  it('keeps only the left-hand notes on Left', () => {
    expect(filterNotes(notes, 'left').map((n) => n.id)).toEqual(['l1'])
  })

  it('does not change the list it is given', () => {
    const copy = [...notes]
    filterNotes(notes, 'right')
    expect(notes).toEqual(copy)
  })
})

describe('engineHands', () => {
  it('plays both hands when Both is chosen, whatever the other-hand setting', () => {
    expect(engineHands('both', 'hear')).toBe('both')
    expect(engineHands('both', 'mute')).toBe('both')
  })

  it('plays both hands when the other hand is heard', () => {
    expect(engineHands('right', 'hear')).toBe('both')
    expect(engineHands('left', 'hear')).toBe('both')
  })

  it('plays only the practised hand when the other hand is muted', () => {
    expect(engineHands('right', 'mute')).toBe('right')
    expect(engineHands('left', 'mute')).toBe('left')
  })
})

describe('loadHands', () => {
  it('gives both and hear when nothing is stored', () => {
    expect(loadHands(memoryStorage(), 'song-1')).toEqual({ choice: 'both', other: 'hear' })
  })

  it('reads the value stored under hands:<songId>', () => {
    const storage = memoryStorage({
      'hands:song-1': JSON.stringify({ choice: 'left', other: 'mute' })
    })
    expect(loadHands(storage, 'song-1')).toEqual({ choice: 'left', other: 'mute' })
  })

  it('does not read another song\'s value', () => {
    const storage = memoryStorage({
      'hands:song-2': JSON.stringify({ choice: 'right', other: 'mute' })
    })
    expect(loadHands(storage, 'song-1')).toEqual({ choice: 'both', other: 'hear' })
  })

  it('gives the defaults for corrupt stored text', () => {
    const storage = memoryStorage({ 'hands:song-1': '{not json' })
    expect(loadHands(storage, 'song-1')).toEqual({ choice: 'both', other: 'hear' })
  })

  it('gives the defaults when the stored value is not an object', () => {
    const storage = memoryStorage({ 'hands:song-1': JSON.stringify('right') })
    expect(loadHands(storage, 'song-1')).toEqual({ choice: 'both', other: 'hear' })
  })

  it('gives the defaults when the choice is not a known value', () => {
    const storage = memoryStorage({
      'hands:song-1': JSON.stringify({ choice: 'middle', other: 'mute' })
    })
    expect(loadHands(storage, 'song-1')).toEqual({ choice: 'both', other: 'hear' })
  })

  it('gives the defaults when the other-hand value is not a known value', () => {
    const storage = memoryStorage({
      'hands:song-1': JSON.stringify({ choice: 'right', other: 'silent' })
    })
    expect(loadHands(storage, 'song-1')).toEqual({ choice: 'both', other: 'hear' })
  })

  it('gives the defaults as a whole when either field is bad, not just the bad one', () => {
    const storage = memoryStorage({
      'hands:song-1': JSON.stringify({ choice: 'right', other: 42 })
    })
    expect(loadHands(storage, 'song-1')).toEqual({ choice: 'both', other: 'hear' })
  })

  it('gives the defaults when storage throws', () => {
    expect(loadHands(brokenStorage, 'song-1')).toEqual({ choice: 'both', other: 'hear' })
  })
})

describe('saveHands', () => {
  it('writes the value under hands:<songId> as JSON', () => {
    const storage = memoryStorage()
    saveHands(storage, 'song-1', { choice: 'right', other: 'mute' })
    expect(storage.data.get('hands:song-1')).toBe(
      JSON.stringify({ choice: 'right', other: 'mute' })
    )
  })

  it('round-trips through loadHands', () => {
    const storage = memoryStorage()
    saveHands(storage, 'song-1', { choice: 'left', other: 'hear' })
    expect(loadHands(storage, 'song-1')).toEqual({ choice: 'left', other: 'hear' })
  })

  it('does not throw when storage throws', () => {
    expect(() => saveHands(brokenStorage, 'song-1', { choice: 'both', other: 'hear' })).not.toThrow()
  })
})

describe('hasSavedHands', () => {
  it('is true once hands were saved for the song, and only for that song', () => {
    const store = memoryStorage()
    expect(hasSavedHands(store, 'a')).toBe(false)
    saveHands(store, 'a', { choice: 'right', other: 'mute' })
    expect(hasSavedHands(store, 'a')).toBe(true)
    expect(hasSavedHands(store, 'b')).toBe(false)
  })

  it('is false when the storage cannot be read', () => {
    const broken: SettingStorage = {
      getItem: () => {
        throw new Error('no storage')
      },
      setItem: () => undefined
    }
    expect(hasSavedHands(broken, 'a')).toBe(false)
  })
})
