// Which colour each key shows: the song's hands, with Bar's own presses on top. Pure logic, no React.
import type { KeyLit } from './Keyboard'

/**
 * The keys Bar presses win over the song's colours. Returns a new map.
 * The faded hand (the one Bar does not practise) lights no key: its notes are not asked of him.
 */
export function mergeLit(
  pressed: ReadonlySet<number>,
  song: ReadonlyMap<number, 'right' | 'left' | 'look'>,
  fadedHand?: 'right' | 'left'
): Map<number, KeyLit> {
  const lit = new Map<number, KeyLit>()
  for (const [pitch, hand] of song) if (hand !== fadedHand) lit.set(pitch, hand)
  for (const note of pressed) lit.set(note, 'pressed')
  return lit
}
