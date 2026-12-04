import { describe, expect, it } from 'vitest'
import { handPoses, WINDOW_S, type HandPose } from './handPose'
import type { NoteTiming } from './timedNotes'
import type { Finger, Hand } from './song/types'

let nextId = 0
/** One note of a hand, played by a finger, from startS to endS. */
function note(hand: Hand, pitch: number, finger: Finger | undefined, startS: number, endS: number): NoteTiming {
  return { id: `n${nextId++}`, hand, pitch, finger, startS, endS }
}
const pitchesOf = (pose: HandPose | undefined): number[] => (pose?.fingers ?? []).map((f) => f.pitch)

describe('handPoses: a right-hand five-finger position', () => {
  const notes = [note('right', 60, 1, 1, 2)]

  it('puts the thumb on C4 and the other fingers one white key apart going up', () => {
    const { right } = handPoses(notes, 1)
    expect(right?.hand).toBe('right')
    expect(right?.anchorPitch).toBe(60)
    expect(right?.fingers.map((f) => f.finger)).toEqual([1, 2, 3, 4, 5])
    expect(pitchesOf(right)).toEqual([60, 62, 64, 65, 67])
  })

  it('has no left hand when the song has no left-hand notes', () => {
    expect(handPoses(notes, 1).left).toBeUndefined()
  })
})

describe('handPoses: the left hand is mirrored', () => {
  it('puts the thumb on C4 and the other fingers going down', () => {
    const { left } = handPoses([note('left', 60, 1, 1, 2)], 1)
    expect(left?.hand).toBe('left')
    expect(left?.anchorPitch).toBe(60)
    expect(pitchesOf(left)).toEqual([60, 59, 57, 55, 53])
  })

  it('puts the little finger on its own note and the thumb above it', () => {
    const { left } = handPoses([note('left', 48, 5, 1, 2)], 1)
    // Finger 5 sits on C3; the thumb is four white keys above it.
    expect(left?.fingers.find((f) => f.finger === 5)?.pitch).toBe(48)
    expect(left?.anchorPitch).toBe(55)
  })
})

describe('handPoses: the window', () => {
  const notes = [note('right', 60, 1, 1, 2)]

  it('sees a note that starts within 0.6 s', () => {
    expect(handPoses(notes, 1 - WINDOW_S).right).toBeDefined()
    expect(handPoses(notes, 1 - WINDOW_S).right?.resting).toBe(false)
  })

  it('does not see a note that starts later than that', () => {
    expect(handPoses(notes, 1 - WINDOW_S - 0.01).right).toBeUndefined()
  })

  it('does not see a note that has ended', () => {
    expect(handPoses(notes, 2).right).toBeUndefined()
  })

  it('uses the finger of the note that is sounding before one that is only coming', () => {
    const chord = [note('right', 64, 3, 1, 2), note('right', 62, 2, 2, 3)]
    const { right } = handPoses(chord, 1.9)
    // At 1.9 s finger 3 is down on E4 and finger 2 is coming on D4; both sit on their notes.
    expect(right?.fingers.find((f) => f.finger === 3)?.pitch).toBe(64)
    expect(right?.fingers.find((f) => f.finger === 2)?.pitch).toBe(62)
  })

  it('takes the sounding note when one finger has two notes in the window', () => {
    const two = [note('right', 60, 1, 1, 1.5), note('right', 67, 1, 1.5, 2)]
    expect(handPoses(two, 1.2).right?.fingers[0].pitch).toBe(60)
    expect(handPoses(two, 1.5).right?.fingers[0].pitch).toBe(67)
  })
})

describe('handPoses: fingers with notes keep their own pitch, the rest are natural neighbours', () => {
  it('a stretch keeps both known pitches and fills the fingers between them on the white keys between', () => {
    const stretch = [note('right', 60, 1, 1, 2), note('right', 69, 5, 1, 2)]
    const { right } = handPoses(stretch, 1)
    expect(pitchesOf(right)).toEqual([60, 62, 64, 65, 69])
  })

  it('close chord: thumb C4 and finger 4 on D4 never share a pitch with a known finger', () => {
    const { right } = handPoses([note('right', 60, 1, 1, 2), note('right', 62, 4, 1, 2)], 1)
    const p = pitchesOf(right)
    expect(p[0]).toBe(60)
    expect(p[3]).toBe(62)
    // Fingers 2 and 3 sit between the thumb and finger 4 (only C#4 is there); finger 5 goes on beyond finger 4.
    for (const i of [1, 2]) {
      expect(p[i]).toBe(61)
    }
    expect(p[4]).toBeGreaterThan(62)
    expect(new Set([p[0], p[3], p[4]]).size).toBe(3)
  })

  it('thumb under: the thumb is above finger 3, finger 2 sits between them and no pitch is shared', () => {
    const { right } = handPoses([note('right', 67, 1, 1, 2), note('right', 64, 3, 1, 2)], 1)
    const p = pitchesOf(right)
    expect(p[0]).toBe(67)
    expect(p[2]).toBe(64)
    expect(p[1]).toBeGreaterThan(64)
    expect(p[1]).toBeLessThan(67)
    expect(new Set(p).size).toBe(5)
  })

  it('left hand fills between known fingers going down', () => {
    const { left } = handPoses([note('left', 60, 1, 1, 2), note('left', 55, 4, 1, 2)], 1)
    expect(pitchesOf(left).slice(0, 4)).toEqual([60, 59, 57, 55])
    expect(pitchesOf(left)[4]).toBeLessThan(55)
  })

  it('steps over black keys, so a neighbour is always a white key', () => {
    const { right } = handPoses([note('right', 61, 1, 1, 2)], 1)
    // The thumb is on C#4; the next fingers are on white keys above it.
    expect(pitchesOf(right)).toEqual([61, 62, 64, 65, 67])
  })
})

describe('handPoses: pressed', () => {
  const notes = [note('right', 60, 1, 1, 2), note('right', 64, 3, 1.5, 2.5)]

  it('is true only for the finger whose note is sounding', () => {
    const at = (s: number): number[] => handPoses(notes, s).right!.fingers.filter((f) => f.pressed).map((f) => f.finger)
    expect(at(0.9)).toEqual([])
    expect(at(1)).toEqual([1])
    expect(at(1.6)).toEqual([1, 3])
    expect(at(2)).toEqual([3])
  })
})

describe('handPoses: rest', () => {
  const notes = [note('right', 60, 1, 1, 2), note('right', 72, 1, 10, 11)]

  it('keeps the previous pose, dimmed with no finger pressed, when no note is in the window', () => {
    const first = handPoses(notes, 1.5)
    const later = handPoses(notes, 5, first)
    expect(later.right?.resting).toBe(true)
    expect(later.right?.anchorPitch).toBe(60)
    expect(pitchesOf(later.right)).toEqual(pitchesOf(first.right))
    expect(later.right?.fingers.every((f) => !f.pressed)).toBe(true)
  })

  it('has no pose for a resting hand that has no previous pose', () => {
    expect(handPoses(notes, 5).right).toBeUndefined()
  })

  it('leaves a hand that has notes in the window active even when the other hand rests', () => {
    const both = [note('right', 60, 1, 1, 2), note('left', 48, 5, 4, 5)]
    const first = handPoses(both, 1.5)
    const poses = handPoses(both, 4.2, first)
    expect(poses.right?.resting).toBe(true)
    expect(poses.left?.resting).toBe(false)
  })

  it('the pose it gives back for a rest can be passed in again and stays put', () => {
    const first = handPoses(notes, 1.5)
    const rested = handPoses(notes, 5, first)
    expect(handPoses(notes, 6, rested).right).toEqual(rested.right)
  })
})

describe('handPoses: range', () => {
  it('keeps every finger on the 88 keys at the top', () => {
    const { right } = handPoses([note('right', 108, 1, 1, 2)], 1)
    for (const f of right!.fingers) {
      expect(f.pitch).toBeGreaterThanOrEqual(21)
      expect(f.pitch).toBeLessThanOrEqual(108)
    }
    expect(right?.fingers[0].pitch).toBe(108)
  })

  it('keeps every finger on the 88 keys at the bottom', () => {
    const { left } = handPoses([note('left', 21, 1, 1, 2)], 1)
    for (const f of left!.fingers) expect(f.pitch).toBeGreaterThanOrEqual(21)
    expect(left?.anchorPitch).toBe(21)
  })
})

describe('handPoses: no notes', () => {
  it('gives no hands for no notes', () => {
    expect(handPoses([], 3)).toEqual({})
  })

  it('ignores a note with no finger (the caller gives the suggested fingers)', () => {
    expect(handPoses([note('right', 60, undefined, 1, 2)], 1).right).toBeUndefined()
  })

  it('gives the same answer for the same time however the notes are ordered', () => {
    const a = [note('right', 60, 1, 1, 2), note('left', 48, 5, 1, 2)]
    expect(handPoses([...a].reverse(), 1)).toEqual(handPoses(a, 1))
  })
})

describe('handPoses: in-between fingers never share a key when a free key exists', () => {
  // The teacher saw fingers 4 and 3 on the same key near A2 with no crossing.
  const cases: [string, NoteTiming[]][] = [
    ['left hand, 5 on A2 and 2 on D3', [note('left', 45, 5, 1, 2), note('left', 50, 2, 1, 2)]],
    ['left hand, 5 on E2 and 3 on A2', [note('left', 40, 5, 1, 2), note('left', 45, 3, 1, 2)]],
    ['left hand, 5 on A2 and 1 on E3', [note('left', 45, 5, 1, 2), note('left', 52, 1, 1, 2)]],
    ['right hand, a known finger lies beyond the gap', [note('right', 60, 1, 1, 2), note('right', 65, 4, 1, 2), note('right', 64, 5, 1, 2)]],
    ['right hand, thumb and finger 5 only a third apart', [note('right', 60, 1, 1, 2), note('right', 64, 5, 1, 2)]]
  ]
  for (const [name, notes] of cases) {
    it(name, () => {
      const hand = notes[0].hand
      const p = pitchesOf(handPoses(notes, 1)[hand])
      expect(new Set(p).size).toBe(5)
    })
  }

  it('holds for many random fingerings: an in-between finger has its own key when the gap has room', () => {
    let seed = 7
    const rnd = (n: number): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return seed % n
    }
    for (let round = 0; round < 400; round++) {
      const hand: Hand = rnd(2) === 0 ? 'right' : 'left'
      const known = new Map<Finger, number>()
      const count = 2 + rnd(3)
      while (known.size < count) known.set((1 + rnd(5)) as Finger, 40 + rnd(24))
      const taken = new Set(known.values())
      if (taken.size < known.size) continue
      const notes = [...known].map(([f, pitch]) => note(hand, pitch, f, 1, 2))
      const got = handPoses(notes, 1)[hand]!
      const ks = [...known.keys()].sort((x, y) => x - y)
      for (let i = 0; i + 1 < ks.length; i++) {
        const [a, b] = [ks[i], ks[i + 1]]
        if (b - a < 2) continue
        const [pa, pb] = [known.get(a as Finger)!, known.get(b as Finger)!]
        const [lo, hi] = pa < pb ? [pa, pb] : [pb, pa]
        let free = 0
        for (let k = lo + 1; k < hi; k++) if (!taken.has(k)) free++
        if (free < b - a - 1) continue
        const mine = got.fingers.filter((f) => f.finger > a && f.finger < b).map((f) => f.pitch)
        const all = got.fingers.map((f) => f.pitch)
        expect(new Set(mine).size, `${hand} ${JSON.stringify([...known])}`).toBe(mine.length)
        for (const m of mine) expect(all.filter((x) => x === m).length, `${hand} ${JSON.stringify([...known])}`).toBe(1)
      }
    }
  })
})

describe('handPoses: only the window of a long song is looked at', () => {
  it('reads a handful of notes, not the whole song, once the song has been seen', () => {
    const song: NoteTiming[] = []
    for (let i = 0; i < 20000; i++) song.push(note(i % 2 ? 'left' : 'right', 48 + (i % 24), ((i % 5) + 1) as Finger, i * 0.25, i * 0.25 + 0.5))
    let reads = 0
    const watched = new Proxy(song, {
      get(target, key, receiver) {
        if (typeof key === 'string' && /^\d+$/.test(key)) reads++
        return Reflect.get(target, key, receiver)
      }
    })
    const first = handPoses(watched, 2500)
    reads = 0
    const again = handPoses(watched, 2500.1)
    expect(again.right).toBeDefined()
    expect(first.right).toBeDefined()
    expect(reads).toBeLessThan(200)
  })

  it('still finds a long note that began a long time ago', () => {
    const notes = [note('right', 60, 1, 0, 100), ...Array.from({ length: 50 }, (_, i) => note('left', 48, 5, 10 + i, 10.5 + i))]
    expect(handPoses(notes, 60).right?.fingers[0].pitch).toBe(60)
    expect(handPoses(notes, 60).right?.resting).toBe(false)
  })
})
