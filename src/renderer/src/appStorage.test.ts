// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { appStorage } from './appStorage'

type Bridge = {
  all: () => Record<string, string>
  set: (key: string, value: string) => void
  remove: (key: string) => void
}

// A stand-in for the preload's window.pianoLearner.storage. It keeps its own copy of the saved rows.
function fakeBridge(start: Record<string, string> = {}): Bridge & { rows: Record<string, string>; sets: string[]; removes: string[] } {
  const rows = { ...start }
  const sets: string[] = []
  const removes: string[] = []
  return {
    rows,
    sets,
    removes,
    all: () => ({ ...rows }),
    set: (key, value) => {
      sets.push(key)
      rows[key] = value
    },
    remove: (key) => {
      removes.push(key)
      delete rows[key]
    }
  }
}

function useBridge(bridge: Bridge): void {
  ;(window as unknown as { pianoLearner: { storage: Bridge } }).pianoLearner = { storage: bridge }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  delete (window as unknown as { pianoLearner?: unknown }).pianoLearner
  localStorage.clear()
})

describe('appStorage without the app bridge', () => {
  it('is the browser storage when it can be reached', () => {
    expect(appStorage()).toBe(window.localStorage)
  })

  it('remembers nothing, and does not throw, when the browser storage cannot be reached', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new Error('blocked')
    })
    const storage = appStorage()
    expect(() => storage.setItem('k', 'v')).not.toThrow()
    expect(storage.getItem('k')).toBeNull()
    expect(() => storage.removeItem?.('k')).not.toThrow()
  })
})

describe('appStorage with the app bridge', () => {
  it('reads what the database holds, without asking the bridge again', () => {
    const bridge = fakeBridge({ 'tempo:a': '{"percent":70}' })
    const all = vi.spyOn(bridge, 'all')
    useBridge(bridge)
    const storage = appStorage()
    expect(storage.getItem('tempo:a')).toBe('{"percent":70}')
    expect(storage.getItem('missing')).toBeNull()
    appStorage().getItem('tempo:a')
    expect(all).toHaveBeenCalledTimes(1)
  })

  it('keeps one cache for the whole session: a later call sees a value set earlier', () => {
    useBridge(fakeBridge())
    appStorage().setItem('loop:a', '{"on":true}')
    expect(appStorage().getItem('loop:a')).toBe('{"on":true}')
  })

  it('sends each set to the bridge', () => {
    const bridge = fakeBridge()
    useBridge(bridge)
    appStorage().setItem('hands:a', '{"choice":"right"}')
    expect(bridge.rows['hands:a']).toBe('{"choice":"right"}')
  })

  it('removes a key from the cache and from the bridge', () => {
    const bridge = fakeBridge({ 'hands:a': 'x' })
    useBridge(bridge)
    const storage = appStorage()
    storage.removeItem?.('hands:a')
    expect(storage.getItem('hands:a')).toBeNull()
    expect(bridge.rows['hands:a']).toBeUndefined()
  })

  it('does not throw when the bridge throws on set or remove', () => {
    useBridge({
      all: () => ({}),
      set: () => {
        throw new Error('full')
      },
      remove: () => {
        throw new Error('gone')
      }
    })
    const storage = appStorage()
    expect(() => storage.setItem('k', 'v')).not.toThrow()
    expect(storage.getItem('k')).toBe('v')
    expect(() => storage.removeItem?.('k')).not.toThrow()
    expect(storage.getItem('k')).toBeNull()
  })

  it('falls back to the browser storage when the bridge cannot be read', () => {
    localStorage.setItem('tempo:a', '{"percent":50}')
    useBridge({
      all: () => {
        throw new Error('broken')
      },
      set: () => undefined,
      remove: () => undefined
    })
    expect(appStorage().getItem('tempo:a')).toBe('{"percent":50}')
  })

  it('copies the old localStorage settings and lessons into the database once, and never deletes them', () => {
    localStorage.setItem('pianoLearner.lessons.v1', '["middle-c"]')
    localStorage.setItem('score:a:watch:both', '{"hit":3}')
    localStorage.setItem('tempo:a', '{"percent":60}')
    localStorage.setItem('hands:a', '{"choice":"left"}')
    localStorage.setItem('loop:a', '{"on":false}')
    localStorage.setItem('layout:a', 'sheet')
    localStorage.setItem('fingers:a', '{}')
    localStorage.setItem('theme', 'dark')
    const bridge = fakeBridge()
    useBridge(bridge)
    const storage = appStorage()
    expect(storage.getItem('pianoLearner.lessons.v1')).toBe('["middle-c"]')
    expect(storage.getItem('score:a:watch:both')).toBe('{"hit":3}')
    expect(storage.getItem('tempo:a')).toBe('{"percent":60}')
    expect(storage.getItem('layout:a')).toBe('sheet')
    expect(storage.getItem('theme')).toBeNull()
    expect(bridge.rows['meta.migrated']).toBe('1')
    expect(bridge.rows['tempo:a']).toBe('{"percent":60}')
    expect(localStorage.getItem('tempo:a')).toBe('{"percent":60}')
    expect(localStorage.getItem('score:a:watch:both')).toBe('{"hit":3}')
  })

  it('does not copy again once the database says the copy is done', () => {
    localStorage.setItem('tempo:a', '{"percent":60}')
    const bridge = fakeBridge({ 'meta.migrated': '1' })
    useBridge(bridge)
    expect(appStorage().getItem('tempo:a')).toBeNull()
    expect(bridge.sets).toEqual([])
  })

  it('keeps a value the database already has over the old localStorage one', () => {
    localStorage.setItem('tempo:a', '{"percent":60}')
    const bridge = fakeBridge({ 'tempo:a': '{"percent":90}' })
    useBridge(bridge)
    expect(appStorage().getItem('tempo:a')).toBe('{"percent":90}')
    expect(bridge.rows['tempo:a']).toBe('{"percent":90}')
  })
})
