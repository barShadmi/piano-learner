import type { SettingStorage } from '../../shared/localSetting'

/** The browser's storage, or a stand-in that remembers nothing when it cannot be reached. */
export function appStorage(): SettingStorage {
  try {
    return window.localStorage
  } catch {
    return { getItem: () => null, setItem: () => undefined }
  }
}
