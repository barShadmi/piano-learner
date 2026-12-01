// Hand zones: the lowest and highest pitch each hand plays in a set of notes. No React here.
import { noteName } from './layout'

export type HandZone = { low: number; high: number }

export type HandZones = { right?: HandZone; left?: HandZone }

type ZoneNote = { pitch: number; hand: 'left' | 'right' }

const FIRST_KEY = 21
const LAST_KEY = 108

/** One zone per hand that has notes on the keyboard. The faded hand gets no zone. */
export function handZones(
  notes: readonly ZoneNote[],
  fadedHand?: 'left' | 'right'
): HandZones {
  const zones: HandZones = {}
  for (const n of notes) {
    if (n.pitch < FIRST_KEY || n.pitch > LAST_KEY) continue
    if (n.hand === fadedHand) continue
    const zone = zones[n.hand]
    if (zone === undefined) {
      zones[n.hand] = { low: n.pitch, high: n.pitch }
    } else {
      if (n.pitch < zone.low) zone.low = n.pitch
      if (n.pitch > zone.high) zone.high = n.pitch
    }
  }
  return zones
}

function handSentence(hand: 'Right' | 'Left', zone: HandZone): string {
  if (zone.low === zone.high) return `${hand} hand plays ${noteName(zone.low)}.`
  return `${hand} hand plays from ${noteName(zone.low)} to ${noteName(zone.high)}.`
}

/** The sentence a screen reader reads about the zones. Empty when there are none. */
export function zoneText(zones: HandZones): string {
  const parts: string[] = []
  if (zones.right) parts.push(handSentence('Right', zones.right))
  if (zones.left) parts.push(handSentence('Left', zones.left))
  return parts.join(' ')
}

export const LEFT_HAND_MOVES = 'Left hand: let go of each note as you play the next. Move up through each group of four, then jump back down for the next group. You do not need to hold them.'

/** A hand that spans more than 12 semitones must travel: the line that says to let go of each note. Empty when it does not apply. */
export function leftHandHint(zones: HandZones): string {
  return zones.left !== undefined && zones.left.high - zones.left.low > 12 ? LEFT_HAND_MOVES : ''
}
