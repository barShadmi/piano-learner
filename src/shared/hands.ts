// Hands rules for Watch, Learn and Listen: which hand Bar practises, what the engine plays
// of the other hand in Listen, and saving the choice per song. Pure: no DOM, no Node APIs.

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
export interface HandsStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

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
  try {
    const raw = storage.getItem(keyFor(songId))
    if (raw === null) return { ...DEFAULT_SETTING }
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return { ...DEFAULT_SETTING }
    const { choice, other } = parsed as { choice?: unknown; other?: unknown }
    if (!CHOICES.includes(choice as HandChoice) || !OTHERS.includes(other as OtherHand)) {
      return { ...DEFAULT_SETTING }
    }
    return { choice: choice as HandChoice, other: other as OtherHand }
  } catch {
    return { ...DEFAULT_SETTING }
  }
}

/** Save the hands setting for a song. Storage errors are ignored. */
export function saveHands(storage: HandsStorage, songId: string, value: HandsSetting): void {
  try {
    const setting: HandsSetting = { choice: value.choice, other: value.other }
    storage.setItem(keyFor(songId), JSON.stringify(setting))
  } catch {
    // Saving is a convenience; the app works without it.
  }
}
