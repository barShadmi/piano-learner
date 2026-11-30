import { describe, expect, it } from 'vitest'
import { SoundingTracker } from './sounding'
import type { NoteTiming, TimedNotes } from '../../../shared/timedNotes'

function timed(list: Array<[number, number, number, 'right' | 'left']>): TimedNotes {
  const notes: NoteTiming[] = list.map(([pitch, startS, endS, hand], i) => ({
    id: `n${i}`,
    pitch,
    hand,
    startS,
    endS
  }))
  notes.sort((a, b) => a.startS - b.startS)
  return { notes, maxDurationS: Math.max(...notes.map((n) => n.endS - n.startS)) }
}

describe('SoundingTracker', () => {
  const song = timed([
    [60, 1, 2, 'right'],
    [48, 1, 3, 'left']
  ])

  it('reports a change when notes start, and not while the set stays the same', () => {
    const t = new SoundingTracker(song)
    expect(t.update(0.5)).toBe(false) // nothing sounding, nothing before
    expect(t.update(1.0)).toBe(true) // both start
    expect(t.update(1.5)).toBe(false)
    expect(t.update(1.9)).toBe(false)
  })

  it('reports a change when a note ends', () => {
    const t = new SoundingTracker(song)
    t.update(1.5)
    expect(t.update(2.0)).toBe(true) // 60 ended, 48 still sounding
    expect(t.update(2.5)).toBe(false)
    expect(t.update(3.0)).toBe(true) // all ended
  })

  it('gives the sounding pitches with their hands', () => {
    const t = new SoundingTracker(song)
    t.update(1.5)
    const map = t.byPitch()
    expect(map.get(60)).toBe('right')
    expect(map.get(48)).toBe('left')
    expect(map.size).toBe(2)
  })

  it('keeps the key lit when both hands sound one pitch and the first note is the faded hand', () => {
    const t = new SoundingTracker(
      timed([
        [60, 1, 2, 'left'],
        [60, 1, 3, 'right']
      ])
    )
    t.update(1.5)
    expect(t.byPitch('left').get(60)).toBe('right')
    expect(t.byPitch('right').get(60)).toBe('left')
    expect(t.byPitch().get(60)).toBe('left') // no faded hand: the first note wins as before
  })

  it('reports a change after a seek back', () => {
    const t = new SoundingTracker(song)
    t.update(1.5)
    expect(t.update(0)).toBe(true)
    expect(t.byPitch().size).toBe(0)
  })

  it('skips pitches outside the keyboard without throwing', () => {
    const t = new SoundingTracker(timed([[10, 0, 1, 'right'], [60, 0, 1, 'right']]))
    t.update(0.5)
    expect([...t.byPitch().keys()]).toEqual([60])
  })

  describe('fingerByPitch', () => {
    function fingered(
      list: Array<[number, number, number, 'right' | 'left', (1 | 2 | 3 | 4 | 5)?]>
    ): TimedNotes {
      const t = timed(list.map(([p, s, e, h]): [number, number, number, 'right' | 'left'] => [p, s, e, h]))
      list.forEach(([, , , , finger], i) => {
        if (finger !== undefined) t.notes[i].finger = finger
      })
      return t
    }

    it('gives the finger of each sounding note', () => {
      const t = new SoundingTracker(
        fingered([
          [60, 1, 2, 'right', 1],
          [48, 1, 3, 'left', 5]
        ])
      )
      t.update(1.5)
      const map = t.fingerByPitch()
      expect(map.get(60)).toBe(1)
      expect(map.get(48)).toBe(5)
      expect(map.size).toBe(2)
    })

    it('leaves out notes that have no finger', () => {
      const t = new SoundingTracker(
        fingered([
          [60, 1, 2, 'right', 3],
          [48, 1, 3, 'left']
        ])
      )
      t.update(1.5)
      expect([...t.fingerByPitch().entries()]).toEqual([[60, 3]])
    })

    it('uses the first note of a pitch when two share it', () => {
      const t = new SoundingTracker(
        fingered([
          [60, 1, 2, 'right', 2],
          [60, 1, 3, 'right', 4]
        ])
      )
      t.update(1.5)
      expect(t.fingerByPitch().get(60)).toBe(2)
    })

    it('shows a later finger for a pitch when its first note has no finger', () => {
      const t = new SoundingTracker(
        fingered([
          [60, 1, 2, 'right'],
          [60, 1, 3, 'right', 4]
        ])
      )
      t.update(1.5)
      expect(t.byPitch().get(60)).toBe('right')
      expect(t.fingerByPitch().get(60)).toBe(4)
    })

    it('does not show the finger of the faded hand on a shared pitch', () => {
      const t = new SoundingTracker(
        fingered([
          [60, 1, 2, 'left', 5],
          [60, 1, 3, 'right', 2]
        ])
      )
      t.update(1.5)
      expect(t.fingerByPitch('left').get(60)).toBe(2)
      expect(t.fingerByPitch('right').get(60)).toBe(5)
    })

    it('skips pitches outside 21..108', () => {
      const t = new SoundingTracker(
        fingered([
          [10, 0, 1, 'right', 1],
          [60, 0, 1, 'right', 3]
        ])
      )
      t.update(0.5)
      expect([...t.fingerByPitch().keys()]).toEqual([60])
    })

    it('is empty when nothing is sounding', () => {
      const t = new SoundingTracker(fingered([[60, 1, 2, 'right', 1]]))
      t.update(0.5)
      expect(t.fingerByPitch().size).toBe(0)
    })
  })
})
