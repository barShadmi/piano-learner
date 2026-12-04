// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearDone, markDone, readDone } from './progress'

const KEY = 'pianoLearner.lessons.v1'

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('readDone', () => {
  it('reads as empty when nothing is saved', () => {
    expect(readDone()).toEqual(new Set())
  })

  it('reads as empty when the saved value is corrupt', () => {
    localStorage.setItem(KEY, 'not json {')
    expect(readDone()).toEqual(new Set())
    localStorage.setItem(KEY, '{"middle-c":true}')
    expect(readDone()).toEqual(new Set())
    localStorage.setItem(KEY, '"middle-c"')
    expect(readDone()).toEqual(new Set())
  })

  it('keeps only known lesson ids from the saved value', () => {
    localStorage.setItem(KEY, JSON.stringify(['middle-c', 7, null, 'nope', 'two-staffs']))
    expect(readDone()).toEqual(new Set(['middle-c', 'two-staffs']))
  })

  it('reads as empty when localStorage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect(readDone()).toEqual(new Set())
  })
})

describe('markDone', () => {
  it('saves a known lesson id so readDone returns it', () => {
    markDone('middle-c')
    expect(readDone()).toEqual(new Set(['middle-c']))
  })

  it('keeps earlier lessons when a new one is marked', () => {
    markDone('middle-c')
    markDone('finger-numbers')
    expect(readDone()).toEqual(new Set(['middle-c', 'finger-numbers']))
  })

  it('does not store the same id twice', () => {
    markDone('middle-c')
    markDone('middle-c')
    expect(JSON.parse(localStorage.getItem(KEY) ?? '[]')).toEqual(['middle-c'])
  })

  it('ignores an unknown id', () => {
    markDone('nope')
    expect(readDone()).toEqual(new Set())
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('does not throw when localStorage throws', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full')
    })
    expect(() => markDone('middle-c')).not.toThrow()
  })
})

describe('clearDone', () => {
  it('forgets every done lesson', () => {
    markDone('middle-c')
    markDone('two-staffs')
    clearDone()
    expect(readDone()).toEqual(new Set())
  })

  it('does not throw when localStorage throws', () => {
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect(() => clearDone()).not.toThrow()
  })
})

describe('with the app bridge (the database)', () => {
  const rows: Record<string, string> = {}
  beforeEach(() => {
    for (const key of Object.keys(rows)) delete rows[key]
    ;(window as unknown as { pianoLearner: unknown }).pianoLearner = {
      storage: {
        all: () => ({ ...rows }),
        set: (key: string, value: string) => {
          rows[key] = value
        },
        remove: (key: string) => {
          delete rows[key]
        }
      }
    }
  })
  afterEach(() => {
    delete (window as unknown as { pianoLearner?: unknown }).pianoLearner
  })

  it('saves a done lesson in the database, not in localStorage', () => {
    markDone('middle-c')
    expect(JSON.parse(rows[KEY])).toEqual(['middle-c'])
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('reads the done lessons the database holds', () => {
    rows[KEY] = JSON.stringify(['two-staffs', 'nope'])
    expect(readDone()).toEqual(new Set(['two-staffs']))
  })

  it('forgets every done lesson in the database', () => {
    rows[KEY] = JSON.stringify(['middle-c'])
    clearDone()
    expect(rows[KEY]).toBeUndefined()
    expect(readDone()).toEqual(new Set())
  })
})
