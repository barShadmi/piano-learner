import { describe, expect, it } from 'vitest'
import canon from '../../../shared/song/samples/canon-opening.json'
import { handZones, LEFT_HAND_LET_GO, LEFT_HAND_TRAVELS, leftHandHint, rightHandHint, zoneText } from './zones'

type N = { pitch: number; hand: 'left' | 'right' }

describe('handZones', () => {
  it('gives the lowest and highest pitch of one hand', () => {
    const notes: N[] = [
      { pitch: 60, hand: 'right' },
      { pitch: 72, hand: 'right' },
      { pitch: 64, hand: 'right' }
    ]
    expect(handZones(notes)).toEqual({ right: { low: 60, high: 72 } })
  })

  it('gives a zone for each hand when both play', () => {
    const notes: N[] = [
      { pitch: 60, hand: 'right' },
      { pitch: 79, hand: 'right' },
      { pitch: 38, hand: 'left' },
      { pitch: 57, hand: 'left' }
    ]
    expect(handZones(notes)).toEqual({
      right: { low: 60, high: 79 },
      left: { low: 38, high: 57 }
    })
  })

  it('omits the faded hand', () => {
    const notes: N[] = [
      { pitch: 60, hand: 'right' },
      { pitch: 38, hand: 'left' }
    ]
    expect(handZones(notes, 'left')).toEqual({ right: { low: 60, high: 60 } })
    expect(handZones(notes, 'right')).toEqual({ left: { low: 38, high: 38 } })
  })

  it('gives a single note as a zone with low equal to high', () => {
    expect(handZones([{ pitch: 60, hand: 'left' }])).toEqual({
      left: { low: 60, high: 60 }
    })
  })

  it('gives an empty object when there are no notes', () => {
    expect(handZones([])).toEqual({})
  })

  it('ignores pitches outside 21..108', () => {
    const notes: N[] = [
      { pitch: 10, hand: 'right' },
      { pitch: 60, hand: 'right' },
      { pitch: 120, hand: 'left' }
    ]
    expect(handZones(notes)).toEqual({ right: { low: 60, high: 60 } })
  })

  it('leaves a hand out when all its notes are outside 21..108', () => {
    expect(handZones([{ pitch: 5, hand: 'left' }])).toEqual({})
  })

  it('includes the keys at the edges 21 and 108', () => {
    expect(handZones([{ pitch: 21, hand: 'left' }, { pitch: 108, hand: 'right' }])).toEqual({
      left: { low: 21, high: 21 },
      right: { low: 108, high: 108 }
    })
  })
})

describe('zoneText', () => {
  it('reads both hands in a sentence', () => {
    expect(
      zoneText({
        right: { low: 60, high: 79 },
        left: { low: 38, high: 57 }
      })
    ).toBe('Right hand plays from C4 to G5. Left hand plays from D2 to A3.')
  })

  it('reads one hand alone', () => {
    expect(zoneText({ right: { low: 60, high: 79 } })).toBe(
      'Right hand plays from C4 to G5.'
    )
  })

  it('reads a one-note zone as a single note', () => {
    expect(zoneText({ right: { low: 60, high: 60 } })).toBe('Right hand plays C4.')
  })

  it('is empty when there are no zones', () => {
    expect(zoneText({})).toBe('')
  })

  it('says sharps as words, so a screen reader does not read the sign', () => {
    expect(zoneText({ right: { low: 60, high: 78 } })).toBe('Right hand plays from C4 to F sharp 5.')
    expect(zoneText({ left: { low: 61, high: 61 } })).toBe('Left hand plays C sharp 4.')
  })
})

describe('leftHandHint', () => {
  it('gives the let-go text for Canon: short left-hand notes in a hand wider than an octave', () => {
    const left = canon.notes
      .filter((n) => n.hand === 'left')
      .map((n) => ({ pitch: n.pitch, hand: 'left' as const, duration: n.duration }))
    const zones = handZones(left)
    expect(zones.left!.high - zones.left!.low).toBeGreaterThan(12)
    expect(left.every((n) => n.duration <= 0.5)).toBe(true)
    expect(leftHandHint(zones, left.map((n) => n.duration))).toBe(LEFT_HAND_LET_GO)
    expect(LEFT_HAND_LET_GO).toBe(
      'Left hand: you do not need to hold the notes. Let go of each one as you play the next. Move up through each group of four, then jump back down.'
    )
  })

  it('gives the travel text for a whole-note bass wider than an octave', () => {
    expect(leftHandHint({ left: { low: 38, high: 55 } }, [4, 4])).toBe(LEFT_HAND_TRAVELS)
    expect(LEFT_HAND_TRAVELS).toBe(
      'Left hand: your hand moves to new places in this song. Follow the L zone and the finger numbers.'
    )
  })

  it('gives the travel text when any left-hand note is longer than half a beat', () => {
    expect(leftHandHint({ left: { low: 38, high: 55 } }, [0.5, 2])).toBe(LEFT_HAND_TRAVELS)
  })

  it('gives the travel text when the durations are not known', () => {
    expect(leftHandHint({ left: { low: 38, high: 55 } })).toBe(LEFT_HAND_TRAVELS)
  })

  it('is empty for a span of 12 or less, whatever the note lengths', () => {
    expect(leftHandHint({ left: { low: 38, high: 50 } }, [0.5, 0.5])).toBe('')
    expect(leftHandHint({ left: { low: 38, high: 50 } }, [4])).toBe('')
    expect(leftHandHint({ left: { low: 38, high: 50 } })).toBe('')
  })

  it('is empty with no left hand, or for the right hand alone', () => {
    expect(leftHandHint({ right: { low: 60, high: 90 } }, [0.5])).toBe('')
    expect(leftHandHint({})).toBe('')
  })
})

describe('rightHandHint', () => {
  const run = (pitches: number[], fingers: Array<1 | 2 | 3 | 4 | 5 | undefined>) =>
    pitches.map((pitch, i) => ({ pitch, finger: fingers[i], start: i }))
  const START = 'Right hand: this song uses more than five keys, so your fingers cross.'
  const END = 'Follow the R zone and the finger numbers.'
  const OVER_3 = `${START} Where finger 3 follows your thumb, bring it over the thumb and keep the thumb loose. ${END}`
  const OVER_ANY = `${START} Where a finger follows your thumb, bring it over the thumb and keep the thumb loose. ${END}`
  const UNDER = `${START} Where your thumb follows a higher finger, pass the thumb under your hand to the next key. ${END}`
  const BOTH = `${START} Going down, bring finger 3 over the thumb. Going up, pass the thumb under your hand. ${END}`

  it('says to bring finger 3 over the thumb for the opening of Canon (fingers 3 2 1 3 2 1 2 3)', () => {
    expect(rightHandHint(run([78, 76, 74, 73, 71, 69, 71, 73], [3, 2, 1, 3, 2, 1, 2, 3]))).toBe(OVER_3)
  })

  it('says to pass the thumb under for a rising run fingered 1 2 3 1 2 3 4 5', () => {
    expect(rightHandHint(run([60, 62, 64, 65, 67, 69, 71, 72], [1, 2, 3, 1, 2, 3, 4, 5]))).toBe(UNDER)
  })

  it('says nothing for a five-finger tune', () => {
    const up = run([60, 62, 64, 65, 67, 65, 64, 62, 60], [1, 2, 3, 4, 5, 4, 3, 2, 1])
    expect(rightHandHint(up)).toBe('')
  })

  it('says "a finger" when it is not finger 3 that crosses over', () => {
    expect(rightHandHint(run([64, 60, 62], [1, 2, 3]))).toBe(OVER_ANY)
  })

  it('gives one line with both movements when the song has both crossings', () => {
    // 1 then 3 on a lower key goes over; 2 then 1 on a higher key goes under.
    const both = run([74, 73, 71, 72], [1, 3, 2, 1])
    expect(rightHandHint(both)).toBe(BOTH)
  })

  it('says nothing when there are no fingers or no notes', () => {
    expect(rightHandHint([])).toBe('')
    expect(rightHandHint(run([60, 55], [undefined, undefined]))).toBe('')
  })
})
