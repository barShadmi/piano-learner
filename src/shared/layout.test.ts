import { describe, expect, it } from 'vitest'
import type { SettingStorage } from './localSetting'
import { DEFAULT_LAYOUT, loadLayout, saveLayout } from './layout'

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

describe('DEFAULT_LAYOUT', () => {
  it('is the falling notes', () => {
    expect(DEFAULT_LAYOUT).toBe('falling')
  })
})

describe('loadLayout', () => {
  it('gives falling when nothing is saved', () => {
    expect(loadLayout(memoryStorage(), 'song-1')).toBe('falling')
  })

  it('gives back each saved value', () => {
    for (const value of ['falling', 'sheet', 'both'] as const) {
      const storage = memoryStorage({ 'layout:song-1': value })
      expect(loadLayout(storage, 'song-1')).toBe(value)
    }
  })

  it('keeps songs apart', () => {
    const storage = memoryStorage({ 'layout:a': 'both' })
    expect(loadLayout(storage, 'a')).toBe('both')
    expect(loadLayout(storage, 'b')).toBe('falling')
  })

  it('gives falling for an unknown value', () => {
    expect(loadLayout(memoryStorage({ 'layout:s': 'sideways' }), 's')).toBe('falling')
    expect(loadLayout(memoryStorage({ 'layout:s': 'Both' }), 's')).toBe('falling')
    expect(loadLayout(memoryStorage({ 'layout:s': '' }), 's')).toBe('falling')
  })

  it('gives falling for JSON or other bad strings', () => {
    expect(loadLayout(memoryStorage({ 'layout:s': '"both"' }), 's')).toBe('falling')
    expect(loadLayout(memoryStorage({ 'layout:s': '{"a":1}' }), 's')).toBe('falling')
    expect(loadLayout(memoryStorage({ 'layout:s': '{not json' }), 's')).toBe('falling')
    expect(loadLayout(memoryStorage({ 'layout:s': 'null' }), 's')).toBe('falling')
  })

  it('gives falling when the storage throws', () => {
    expect(loadLayout(brokenStorage, 's')).toBe('falling')
  })
})

describe('saveLayout', () => {
  it('writes the plain value under layout:<songId>', () => {
    const storage = memoryStorage()
    saveLayout(storage, 'song-1', 'both')
    expect(storage.data.get('layout:song-1')).toBe('both')
  })

  it('round-trips each value', () => {
    for (const value of ['falling', 'sheet', 'both'] as const) {
      const storage = memoryStorage()
      saveLayout(storage, 's', value)
      expect(loadLayout(storage, 's')).toBe(value)
    }
  })

  it('does not throw when the storage throws', () => {
    expect(() => saveLayout(brokenStorage, 's', 'sheet')).not.toThrow()
  })
})
