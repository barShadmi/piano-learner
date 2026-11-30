// Hands rules for Watch, Learn and Listen: which hand Bar practises, what the engine plays
// of the other hand in Listen, and saving the choice per song. Pure: no DOM, no Node APIs.

import { readSetting, readText, writeSetting, type SettingStorage } from './localSetting'
import type { Hand } from './song/types'

/** Which hand Bar practises. Both is the default. */
export type HandChoice = 'both' | 'right' | 'left'

/** In Listen, whether the other hand is heard or muted. */
export type OtherHand = 'hear' | 'mute'

/** What is remembered per song. */
export interface HandsSetting {
  choice: HandChoice
  other: OtherHand
}

/** The part of localStorage we use. Any object with these two methods works. */
export type HandsStorage = SettingStorage

const DEFAULT_SETTING: HandsSetting = { choice: 'both', other: 'hear' }

const CHOICES: readonly HandChoice[] = ['both', 'right', 'left']
const OTHERS: readonly OtherHand[] = ['hear', 'mute']

/** True when the hand is one Bar practises with this choice. */
export function practised(hand: Hand, choice: HandChoice): boolean {
  return choice === 'both' || choice === hand
}

/** The notes of the practised hand only. Keeps the order and does not change the input. */
export function filterNotes<T extends { hand: Hand }>(
  notes: readonly T[],
  choice: HandChoice
): T[] {
  return notes.filter((note) => practised(note.hand, choice))
}

/**
 * Which hands the engine plays in Listen. Both when Bar practises both or the other hand is heard;
 * otherwise only the practised hand.
 */
export function engineHands(choice: HandChoice, other: OtherHand): HandChoice {
  if (choice === 'both' || other === 'hear') return 'both'
  return choice
}

const keyFor = (songId: string): string => `hands:${songId}`

/** The saved hands setting for a song. Missing or bad data gives both and hear, as a whole. */
export function loadHands(storage: HandsStorage, songId: string): HandsSetting {
  const saved = readSetting<HandsSetting>(storage, keyFor(songId), (parsed) => {
    if (typeof parsed !== 'object' || parsed === null) return undefined
    const { choice, other } = parsed as { choice?: unknown; other?: unknown }
    if (!CHOICES.includes(choice as HandChoice) || !OTHERS.includes(other as OtherHand)) return undefined
    return { choice: choice as HandChoice, other: other as OtherHand }
  })
  return saved ?? { ...DEFAULT_SETTING }
}

/** True when a hands setting has been saved for the song. Storage that cannot be read counts as not saved. */
export function hasSavedHands(storage: HandsStorage, songId: string): boolean {
  return readText(storage, keyFor(songId)) !== null
}

/** Save the hands setting for a song. Storage errors are ignored. */
export function saveHands(storage: HandsStorage, songId: string, value: HandsSetting): void {
  const setting: HandsSetting = { choice: value.choice, other: value.other }
  writeSetting(storage, keyFor(songId), setting)
}
