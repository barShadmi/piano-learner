import { describe, expect, it } from 'vitest'
import { handZones, LEFT_HAND_MOVES, leftHandHint, zoneText } from './zones'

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
})

describe('leftHandHint', () => {
  it('says to let go of each note when the left hand spans more than 12 semitones', () => {
    expect(leftHandHint({ left: { low: 38, high: 51 } })).toBe(LEFT_HAND_MOVES)
    expect(LEFT_HAND_MOVES).toBe('Left hand: let go of each note as you play the next. Move up through each group of four, then jump back down for the next group. You do not need to hold them.')
  })

  it('is empty for a span of 12 or less, with no left hand, or for the right hand alone', () => {
    expect(leftHandHint({ left: { low: 38, high: 50 } })).toBe('')
    expect(leftHandHint({ right: { low: 60, high: 90 } })).toBe('')
    expect(leftHandHint({})).toBe('')
  })
})
