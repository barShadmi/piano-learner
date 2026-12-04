import { describe, expect, it } from 'vitest'
import type { SettingStorage } from './localSetting'
import { isStorageKey } from './history'
import { HANDS_VIEW_KEY, loadHandsView, saveHandsView } from './handsView'

function memoryStorage(initial: Record<string, string> = {}): SettingStorage & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial))
  return {
    data,
    getItem: (key) => (data.has(key) ? (data.get(key) as string) : null),
    setItem: (key, value) => {
      data.set(key, value)
    }
  }
}
const broken: SettingStorage = {
  getItem: () => {
    throw new Error('no storage')
  },
  setItem: () => {
    throw new Error('no storage')
  }
}

describe('the hands view setting', () => {
  it('is on when nothing is saved', () => {
    expect(loadHandsView(memoryStorage())).toBe(true)
  })

  it('gives back what was saved', () => {
    const storage = memoryStorage()
    saveHandsView(storage, false)
    expect(loadHandsView(storage)).toBe(false)
    saveHandsView(storage, true)
    expect(loadHandsView(storage)).toBe(true)
  })

  it('is on for bad data', () => {
    expect(loadHandsView(memoryStorage({ [HANDS_VIEW_KEY]: 'maybe' }))).toBe(true)
  })

  it('does not throw, and is on, when the storage throws', () => {
    expect(() => saveHandsView(broken, false)).not.toThrow()
    expect(loadHandsView(broken)).toBe(true)
  })

  it('is saved under a key the database accepts', () => {
    expect(isStorageKey(HANDS_VIEW_KEY)).toBe(true)
  })
})
