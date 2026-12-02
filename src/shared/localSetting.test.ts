import { describe, expect, it } from 'vitest'
import { readSetting, readText, removeText, writeSetting, writeText, type SettingStorage } from './localSetting'

function memory(start: Record<string, string> = {}): SettingStorage & { data: Record<string, string> } {
  const data = { ...start }
  return {
    data,
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => {
      data[key] = value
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

const asNumber = (value: unknown): number | undefined => (typeof value === 'number' ? value : undefined)

describe('readSetting', () => {
  it('gives the parsed value when the saved JSON is valid', () => {
    expect(readSetting(memory({ k: '42' }), 'k', asNumber)).toBe(42)
  })

  it('gives undefined when nothing is saved', () => {
    expect(readSetting(memory(), 'k', asNumber)).toBeUndefined()
  })

  it('gives undefined when the saved text is not JSON', () => {
    expect(readSetting(memory({ k: '{oops' }), 'k', asNumber)).toBeUndefined()
  })

  it('gives undefined when parse rejects the data', () => {
    expect(readSetting(memory({ k: '"text"' }), 'k', asNumber)).toBeUndefined()
  })

  it('gives undefined when the storage throws', () => {
    expect(readSetting(broken, 'k', asNumber)).toBeUndefined()
  })

  it('gives undefined when parse itself throws', () => {
    const boom = (): number => {
      throw new Error('bad')
    }
    expect(readSetting(memory({ k: '1' }), 'k', boom)).toBeUndefined()
  })
})

describe('writeSetting', () => {
  it('saves the value as JSON under the key', () => {
    const store = memory()
    writeSetting(store, 'k', { a: 1 })
    expect(store.data.k).toBe('{"a":1}')
  })

  it('does not throw when the storage throws', () => {
    expect(() => writeSetting(broken, 'k', 1)).not.toThrow()
  })
})

describe('readText and writeText', () => {
  it('save and read the plain text without JSON', () => {
    const store = memory()
    writeText(store, 'k', 'both')
    expect(store.data.k).toBe('both')
    expect(readText(store, 'k')).toBe('both')
  })

  it('give null or do nothing when the storage throws', () => {
    expect(readText(broken, 'k')).toBeNull()
    expect(() => writeText(broken, 'k', 'x')).not.toThrow()
  })
})

describe('removeText', () => {
  it('removes the key when the storage can remove', () => {
    const removed: string[] = []
    const store: SettingStorage = {
      ...memory({ k: 'v' }),
      removeItem: (key) => {
        removed.push(key)
      }
    }
    removeText(store, 'k')
    expect(removed).toEqual(['k'])
  })

  it('does nothing when the storage has no removeItem', () => {
    expect(() => removeText(memory({ k: 'v' }), 'k')).not.toThrow()
  })

  it('does not throw when the storage throws', () => {
    const throwing: SettingStorage = {
      ...broken,
      removeItem: () => {
        throw new Error('no storage')
      }
    }
    expect(() => removeText(throwing, 'k')).not.toThrow()
  })
})
