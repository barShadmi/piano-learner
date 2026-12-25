// The two click switches on Play: count-in and metronome. Remembered for the whole app, not per song.
// Pure: no DOM, no Node APIs.

import { readSetting, writeSetting, type SettingStorage } from './localSetting'

/** Count-in is on by default, the metronome is off. */
export interface ClickSettings {
  countIn: boolean
  metronome: boolean
}

export const DEFAULT_CLICK_SETTINGS: ClickSettings = { countIn: true, metronome: false }

// Starts with a prefix the database accepts (isStorageKey), so the switches survive a restart.
const KEY = 'pianoLearner.clickSettings'

/** The saved switches. Missing or damaged data gives the defaults; each field is checked on its own. */
export function loadClickSettings(storage: SettingStorage): ClickSettings {
  const saved = readSetting<ClickSettings>(storage, KEY, (parsed) => {
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return undefined
    const { countIn, metronome } = parsed as { countIn?: unknown; metronome?: unknown }
    return {
      countIn: typeof countIn === 'boolean' ? countIn : DEFAULT_CLICK_SETTINGS.countIn,
      metronome: typeof metronome === 'boolean' ? metronome : DEFAULT_CLICK_SETTINGS.metronome
    }
  })
  return saved ?? { ...DEFAULT_CLICK_SETTINGS }
}

/** Save the switches. Storage errors are ignored. */
export function saveClickSettings(storage: SettingStorage, value: ClickSettings): void {
  writeSetting(storage, KEY, { countIn: value.countIn === true, metronome: value.metronome === true })
}
