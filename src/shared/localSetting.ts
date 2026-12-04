// Saving small settings in the browser's storage, one place for the try/catch. Pure: no DOM, no Node APIs.

/** The part of localStorage we use. Any object with these two methods works. */
export interface SettingStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  /** Optional: storages that can forget a key. Missing means the key is left as it is. */
  removeItem?(key: string): void
}

/** The saved text under a key, or null when there is none or the storage cannot be read. */
export function readText(storage: SettingStorage, key: string): string | null {
  try {
    return storage.getItem(key)
  } catch {
    return null
  }
}

/** Save plain text under a key. Storage errors are ignored: saving is a convenience, the app works without it. */
export function writeText(storage: SettingStorage, key: string, value: string): void {
  try {
    storage.setItem(key, value)
  } catch {
    // Ignored on purpose.
  }
}

/**
 * The saved setting under a key. `parse` checks the unknown JSON and gives the setting, or undefined when it is not valid.
 * Missing, unreadable or bad data gives undefined.
 */
export function readSetting<T>(storage: SettingStorage, key: string, parse: (json: unknown) => T | undefined): T | undefined {
  try {
    const raw = storage.getItem(key)
    if (raw === null) return undefined
    return parse(JSON.parse(raw) as unknown)
  } catch {
    return undefined
  }
}

/** Forget the saved text under a key. Storage errors are ignored, and a storage without removeItem keeps the key. */
export function removeText(storage: SettingStorage, key: string): void {
  try {
    storage.removeItem?.(key)
  } catch {
    // Ignored on purpose.
  }
}

/** Save a setting as JSON under a key. Storage errors are ignored. */
export function writeSetting(storage: SettingStorage, key: string, value: unknown): void {
  try {
    storage.setItem(key, JSON.stringify(value))
  } catch {
    // Ignored on purpose.
  }
}
