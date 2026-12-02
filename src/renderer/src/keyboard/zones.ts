// Hand zones: the lowest and highest pitch each hand plays in a set of notes. No React here.
import { spokenNoteName } from '../../../shared/noteName'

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

// Spoken names: a sharp is said as "sharp" (F sharp 5), so the screen reader does not read the sign.
function handSentence(hand: 'Right' | 'Left', zone: HandZone): string {
  if (zone.low === zone.high) return `${hand} hand plays ${spokenNoteName(zone.low)}.`
  return `${hand} hand plays from ${spokenNoteName(zone.low)} to ${spokenNoteName(zone.high)}.`
}

/** The sentence a screen reader reads about the zones. Empty when there are none. */
export function zoneText(zones: HandZones): string {
  const parts: string[] = []
  if (zones.right) parts.push(handSentence('Right', zones.right))
  if (zones.left) parts.push(handSentence('Left', zones.left))
  return parts.join(' ')
}

/** Broken chords: the left hand is short notes in a span wider than an octave. Let go of each note as the next one sounds. */
export const LEFT_HAND_LET_GO =
  'Left hand: you do not need to hold the notes. Let go of each one as you play the next. Move up through each group of four, then jump back down.'

/** The left hand is long notes in a span wider than an octave: the hand moves to new places. */
export const LEFT_HAND_TRAVELS = 'Left hand: your hand moves to new places in this song. Follow the L zone and the finger numbers.'

/** A short note is half a beat or less. */
const SHORT_BEATS = 0.5

/**
 * What to say about the left hand, or '' for none. Only a span wider than 12 semitones (an octave) needs words.
 * - Every left-hand note half a beat or shorter: the let-go text (broken chords).
 * - Otherwise: the travel text. Also when the note lengths are not given (`leftBeats`), since then they are not known.
 * `leftBeats` are the lengths of the left-hand notes in beats (a quarter note is 1).
 */
export function leftHandHint(zones: HandZones, leftBeats?: readonly number[]): string {
  const left = zones.left
  if (left === undefined || left.high - left.low <= 12) return ''
  const allShort = leftBeats !== undefined && leftBeats.length > 0 && leftBeats.every((beats) => beats <= SHORT_BEATS)
  return allShort ? LEFT_HAND_LET_GO : LEFT_HAND_TRAVELS
}

type FingeredNote = { pitch: number; finger?: number; start?: number }

const RIGHT_START = 'Right hand: this song uses more than five keys, so your fingers cross.'
const RIGHT_END = 'Follow the R zone and the finger numbers.'

function rightHandCrossText(over: number | undefined, under: boolean): string {
  const which = over === 3 ? 'finger 3' : 'a finger'
  if (over !== undefined && under) {
    return `${RIGHT_START} Going down, bring ${which} over the thumb. Going up, pass the thumb under your hand. ${RIGHT_END}`
  }
  if (over !== undefined) {
    return `${RIGHT_START} Where ${which} follows your thumb, bring it over the thumb and keep the thumb loose. ${RIGHT_END}`
  }
  return `${RIGHT_START} Where your thumb follows a higher finger, pass the thumb under your hand to the next key. ${RIGHT_END}`
}

/**
 * What to say about the right hand, or '' for none. Only a crossing needs words: a finger that is not the thumb landing on a
 * lower key straight after the thumb (it goes over), or the thumb landing on a higher key straight after a higher finger
 * (the thumb goes under). `notes` are the right-hand notes with the fingering that is shown; they are read in time order.
 */
export function rightHandHint(notes: readonly FingeredNote[]): string {
  const ordered = notes.some((n) => n.start !== undefined) ? [...notes].sort((a, b) => (a.start ?? 0) - (b.start ?? 0)) : notes
  let over: number | undefined
  let under = false
  for (let i = 1; i < ordered.length; i++) {
    const before = ordered[i - 1]!
    const now = ordered[i]!
    if (before.finger === undefined || now.finger === undefined) continue
    if (before.finger === 1 && now.finger > 1 && now.pitch < before.pitch) over ??= now.finger
    if (before.finger > 1 && now.finger === 1 && now.pitch > before.pitch) under = true
  }
  return over === undefined && !under ? '' : rightHandCrossText(over, under)
}
