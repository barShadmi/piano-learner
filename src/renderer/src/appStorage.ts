import type { SettingStorage } from '../../shared/localSetting'
import type { StorageSnapshot } from '../../shared/history'

// The saved settings. In the app they live in the database (main process), which the preload exposes as window.pianoLearner.storage.
// The screens need a synchronous API, so the rows are read once into a cache, and every change updates the cache at once
// and is sent to the database after it. Without the bridge (tests, a plain browser) the browser's localStorage is used.

/** The part of window.pianoLearner.storage that this file uses. */
interface StorageBridge {
  all(): StorageSnapshot
  set(key: string, value: string): void
  remove(key: string): void
}

// One cache per bridge object, so a bridge is read once and a new bridge (in tests) starts empty.
const caches = new WeakMap<StorageBridge, SettingStorage>()

// Keys saved before the database existed: the lessons, the best runs and the per-song settings.
const OLD_PREFIXES = ['pianoLearner.', 'score:', 'tempo:', 'hands:', 'loop:', 'layout:', 'fingers:']
const MIGRATED = 'meta.migrated'

/** The browser's storage, or a stand-in that remembers nothing when it cannot be reached. */
function browserStorage(): SettingStorage {
  try {
    return window.localStorage
  } catch {
    return { getItem: () => null, setItem: () => undefined, removeItem: () => undefined }
  }
}

/** The old browser settings that match the known prefixes, key to text. Empty when they cannot be read. */
function oldSettings(): Record<string, string> {
  const found: Record<string, string> = {}
  try {
    const storage = window.localStorage
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i)
      if (key === null || !OLD_PREFIXES.some((prefix) => key.startsWith(prefix))) continue
      const value = storage.getItem(key)
      if (value !== null) found[key] = value
    }
  } catch {
    // Unreadable: nothing to copy.
  }
  return found
}

/** Builds the cache from the database, copying the old browser settings in once. Null when the database cannot be read. */
function cacheFor(bridge: StorageBridge): SettingStorage | undefined {
  let rows: StorageSnapshot
  try {
    rows = bridge.all()
  } catch {
    return undefined
  }
  const cache = new Map<string, string>(Object.entries(rows))
  const write = (key: string, value: string): void => {
    try {
      bridge.set(key, value)
    } catch {
      // The database refused: the cache still holds it for this session.
    }
  }
  if (rows[MIGRATED] !== '1') {
    for (const [key, value] of Object.entries(oldSettings())) {
      if (cache.has(key)) continue
      cache.set(key, value)
      write(key, value)
    }
    cache.set(MIGRATED, '1')
    write(MIGRATED, '1')
  }
  return {
    getItem: (key) => cache.get(key) ?? null,
    setItem: (key, value) => {
      cache.set(key, value)
      write(key, value)
    },
    removeItem: (key) => {
      cache.delete(key)
      try {
        bridge.remove(key)
      } catch {
        // The database refused: the cache has forgotten it for this session.
      }
    }
  }
}

/** The app's saved settings: the database through its cache when the bridge is there, else the browser's localStorage. */
export function appStorage(): SettingStorage {
  let bridge: StorageBridge | undefined
  try {
    bridge = (window as unknown as { pianoLearner?: { storage?: StorageBridge } }).pianoLearner?.storage
  } catch {
    bridge = undefined
  }
  if (bridge === undefined) return browserStorage()
  let cache = caches.get(bridge)
  if (cache === undefined) {
    cache = cacheFor(bridge)
    // The database could not be read: use the browser's storage for this session.
    if (cache === undefined) return browserStorage()
    caches.set(bridge, cache)
  }
  return cache
}
