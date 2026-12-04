// Whether Play draws the two hands over the keyboard. One choice for every song, saved as plain text. Pure: no DOM.
import { readText, writeText, type SettingStorage } from './localSetting'

// The 'pianoLearner.' prefix is one the settings database already accepts.
export const HANDS_VIEW_KEY = 'pianoLearner.handsView'

/** On unless Bar turned it off. Missing, bad or unreadable data gives on. */
export function loadHandsView(storage: SettingStorage): boolean {
  return readText(storage, HANDS_VIEW_KEY) !== 'off'
}

/** Save the choice. Storage errors are ignored. */
export function saveHandsView(storage: SettingStorage, on: boolean): void {
  writeText(storage, HANDS_VIEW_KEY, on ? 'on' : 'off')
}
