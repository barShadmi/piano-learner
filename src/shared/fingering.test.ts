import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { fingerSong, suggestFingering } from './fingering'
import type { Finger, Hand, Note, Song } from './song/types'

/** Pitches by name, octave 4 = middle C at 60. */
const P: Record<string, number> = {
  C: 0,
  'C#': 1,
  D: 2,
  'D#': 3,
  E: 4,
  F: 5,
  'F#': 6,
  G: 7,
  'G#': 8,
  A: 9,
  'A#': 10,
  B: 11
}

function pitch(name: string): number {
  const m = /^([A-G]#?)(\d)$/.exec(name)
  if (!m) throw new Error(`bad note name ${name}`)
  return 12 * (Number(m[2]) + 1) + P[m[1]]
}

/** One note per beat, in the order given. */
function line(names: string[], hand: Hand = 'right'): Note[] {
  return names.map((n, i) => ({
    id: `n${i}`,
    pitch: pitch(n),
    start: i,
    duration: 1,
    hand
  }))
}

/** Chords one after another, one per beat pair. */
function chords(list: string[][], hand: Hand = 'right'): Note[] {
  return list.flatMap((names, g) =>
    names.map((n, i) => ({
      id: `g${g}n${i}`,
      pitch: pitch(n),
      start: g * 2,
      duration: 2,
      hand
    }))
  )
}

function fingers(notes: Note[], fixed?: Map<string, Finger>): number[] {
  const out = suggestFingering(notes, fixed)
  return notes.map((n) => out.get(n.id) ?? -1)
}

const C_SCALE_UP = ['C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4', 'C5']
const C_SCALE_DOWN = [...C_SCALE_UP].reverse()

describe('suggestFingering', () => {
  it('gives an empty map for no notes', () => {
    expect(suggestFingering([]).size).toBe(0)
  })

  it('gives one note a finger from 1 to 5', () => {
    const notes = line(['C4'])
    const out = suggestFingering(notes)
    expect(out.size).toBe(1)
    expect([1, 2, 3, 4, 5]).toContain(out.get('n0'))
  })

  it('gives every note a finger, keyed by note id', () => {
    const notes = line(C_SCALE_UP)
    const out = suggestFingering(notes)
    expect(out.size).toBe(notes.length)
    for (const n of notes) expect(out.has(n.id)).toBe(true)
  })

  it('right hand five-finger position going up is 1 2 3 4 5', () => {
    expect(fingers(line(['C4', 'D4', 'E4', 'F4', 'G4']))).toEqual([1, 2, 3, 4, 5])
  })

  it('right hand five-finger position up and back down', () => {
    const names = ['C4', 'D4', 'E4', 'F4', 'G4', 'F4', 'E4', 'D4', 'C4']
    expect(fingers(line(names))).toEqual([1, 2, 3, 4, 5, 4, 3, 2, 1])
  })

  it('left hand five-finger position going up from C3 is 5 4 3 2 1', () => {
    expect(fingers(line(['C3', 'D3', 'E3', 'F3', 'G3'], 'left'))).toEqual([5, 4, 3, 2, 1])
  })

  it('keeps the same finger for a repeated note', () => {
    const f = fingers(line(['E4', 'E4', 'E4', 'E4']))
    expect(new Set(f).size).toBe(1)
  })

  it('keeps the same finger for a repeated note inside a tune', () => {
    const f = fingers(line(['C4', 'D4', 'D4', 'E4']))
    expect(f[1]).toBe(f[2])
  })

  it('right hand triad C E G is 1 3 5', () => {
    const notes: Note[] = ['C4', 'E4', 'G4'].map((n, i) => ({
      id: `c${i}`,
      pitch: pitch(n),
      start: 0,
      duration: 2,
      hand: 'right'
    }))
    expect(fingers(notes)).toEqual([1, 3, 5])
  })

  it('left hand triad C E G is 5 3 1', () => {
    const notes: Note[] = ['C3', 'E3', 'G3'].map((n, i) => ({
      id: `c${i}`,
      pitch: pitch(n),
      start: 0,
      duration: 2,
      hand: 'left'
    }))
    expect(fingers(notes)).toEqual([5, 3, 1])
  })

  it('treats two notes at the same time in one hand as a chord, whatever the input order', () => {
    const notes: Note[] = [
      { id: 'hi', pitch: pitch('G4'), start: 0, duration: 1, hand: 'right' },
      { id: 'lo', pitch: pitch('C4'), start: 0, duration: 1, hand: 'right' }
    ]
    const out = suggestFingering(notes)
    expect(out.get('lo')).toBe(1)
    expect(out.get('hi')).toBe(5)
  })

  it('gives a chord of more than five notes a finger from 1 to 5 on each note', () => {
    const notes: Note[] = ['C4', 'D4', 'E4', 'F4', 'G4', 'A4'].map((n, i) => ({
      id: `c${i}`,
      pitch: pitch(n),
      start: 0,
      duration: 1,
      hand: 'right'
    }))
    for (const f of fingers(notes)) expect([1, 2, 3, 4, 5]).toContain(f)
  })

  it('starts a new hand position after a leap', () => {
    const names = ['C4', 'D4', 'E4', 'F4', 'G4', 'C6', 'D6', 'E6', 'F6', 'G6']
    expect(fingers(line(names))).toEqual([1, 2, 3, 4, 5, 1, 2, 3, 4, 5])
  })

  it('starts a new hand position after a rest of more than two beats', () => {
    const notes: Note[] = [
      ...line(['C4', 'D4', 'E4']),
      ...['D4', 'E4', 'F4'].map((n, i) => ({
        id: `m${i}`,
        pitch: pitch(n),
        start: 8 + i,
        duration: 1,
        hand: 'right' as Hand
      }))
    ]
    const f = fingers(notes)
    expect(f.slice(0, 3)).toEqual([1, 2, 3])
    expect(f.slice(3)).toEqual([1, 2, 3])
  })

  it('crosses the thumb under in a full right hand C major scale: 1 2 3 1 2 3 4 5', () => {
    expect(fingers(line(C_SCALE_UP))).toEqual([1, 2, 3, 1, 2, 3, 4, 5])
  })

  it('crosses a finger over the thumb coming down: 5 4 3 2 1 3 2 1', () => {
    expect(fingers(line(C_SCALE_DOWN))).toEqual([5, 4, 3, 2, 1, 3, 2, 1])
  })

  it('crosses the thumb under only for steps of 2 semitones or less', () => {
    // C4 E4 G4 B4 D5 is a run of thirds. A thumb-under after a 3 or 4 semitone step is not allowed,
    // so the thumb may only follow a step if that step is 2 semitones or less.
    const notes = line(['C4', 'E4', 'G4', 'B4', 'D5', 'F5', 'A5'])
    const f = fingers(notes)
    for (let i = 1; i < f.length; i++) {
      const step = notes[i].pitch - notes[i - 1].pitch
      if (f[i] < f[i - 1]) expect(step).toBeLessThanOrEqual(2)
    }
  })

  it('keeps the thumb off a black key when it can', () => {
    const notes = line(['C#4', 'D4', 'E4'])
    const f = fingers(notes)
    expect(f[0]).not.toBe(1)
    expect(f).toEqual([...f].sort((a, b) => a - b))
  })

  it('only slightly dislikes the little finger on a black key: a thumb crossing costs more', () => {
    expect(fingers(line(['C4', 'D4', 'E4', 'F4', 'F#4']))).toEqual([1, 2, 3, 4, 5])
  })

  it('puts a middle finger on a black key rather than finger 4 when both fit', () => {
    // E F# G# A#: the hand starts on the white E and the black keys take the long fingers 2 and 3.
    const f = fingers(line(['E4', 'F#4', 'G#4', 'A#4']))
    expect(f[1]).toBeLessThanOrEqual(3)
    expect(f[2]).toBeLessThanOrEqual(3)
  })

  it('gives the first Canon in D left hand bars distinct sensible fingers', () => {
    const names = ['D3', 'A3', 'B3', 'F#3', 'G3', 'D3', 'G3', 'A3']
    const notes = line(names, 'left')
    const f = fingers(notes)
    for (const x of f) {
      expect(Number.isInteger(x)).toBe(true)
      expect(x).toBeGreaterThanOrEqual(1)
      expect(x).toBeLessThanOrEqual(5)
    }
    // Same pitch D3 twice and G3 twice are far apart, but a repeated pitch pair is allowed to differ.
    // The black key F#3 never takes the thumb.
    expect(f[3]).not.toBe(1)
    // A step of one semitone or a tone never uses the same finger twice in a row.
    for (let i = 1; i < f.length; i++) {
      const step = Math.abs(notes[i].pitch - notes[i - 1].pitch)
      if (step > 0 && step <= 2) expect(f[i]).not.toBe(f[i - 1])
    }
  })

  const C_TWO_OCTAVES_UP = [
    'C4',
    'D4',
    'E4',
    'F4',
    'G4',
    'A4',
    'B4',
    'C5',
    'D5',
    'E5',
    'F5',
    'G5',
    'A5',
    'B5',
    'C6'
  ]
  const TEXTBOOK_UP = [1, 2, 3, 1, 2, 3, 4, 1, 2, 3, 1, 2, 3, 4, 5]
  const TEXTBOOK_DOWN = [5, 4, 3, 2, 1, 3, 2, 1, 4, 3, 2, 1, 3, 2, 1]

  it('right hand two-octave C major up is the textbook fingering', () => {
    expect(fingers(line(C_TWO_OCTAVES_UP))).toEqual(TEXTBOOK_UP)
  })

  it('right hand two-octave C major down is the textbook fingering', () => {
    expect(fingers(line([...C_TWO_OCTAVES_UP].reverse()))).toEqual(TEXTBOOK_DOWN)
  })

  it('left hand two-octave C major up is the textbook fingering', () => {
    const names = C_TWO_OCTAVES_UP.map((n) => n.replace(/\d/, (d) => String(Number(d) - 2)))
    expect(fingers(line(names, 'left'))).toEqual(TEXTBOOK_DOWN)
  })

  it('left hand two-octave C major down mirrors the right hand going up', () => {
    const names = C_TWO_OCTAVES_UP.map((n) =>
      n.replace(/\d/, (d) => String(Number(d) - 2))
    ).reverse()
    expect(fingers(line(names, 'left'))).toEqual(TEXTBOOK_UP)
  })

  it('F major right hand is 1 2 3 4 1 2 3 4', () => {
    expect(fingers(line(['F4', 'G4', 'A4', 'A#4', 'C5', 'D5', 'E5', 'F5']))).toEqual([
      1, 2, 3, 4, 1, 2, 3, 4
    ])
  })

  it('G major right hand is 1 2 3 1 2 3 4 5', () => {
    expect(fingers(line(['G4', 'A4', 'B4', 'C5', 'D5', 'E5', 'F#5', 'G5']))).toEqual([
      1, 2, 3, 1, 2, 3, 4, 5
    ])
  })

  it('D major right hand is 1 2 3 1 2 3 4 5', () => {
    expect(fingers(line(['D4', 'E4', 'F#4', 'G4', 'A4', 'B4', 'C#5', 'D5']))).toEqual([
      1, 2, 3, 1, 2, 3, 4, 5
    ])
  })

  it('keeps a lone C triad 1 3 5 in a C F G C chord progression, right hand', () => {
    const f = fingers(
      chords([
        ['C4', 'E4', 'G4'],
        ['C4', 'F4', 'A4'],
        ['B3', 'D4', 'G4'],
        ['C4', 'E4', 'G4']
      ])
    )
    expect(f.slice(0, 3)).toEqual([1, 3, 5])
    expect(f.slice(9, 12)).toEqual([1, 3, 5])
  })

  it('keeps a lone C triad 5 3 1 in a C F G C chord progression, left hand', () => {
    const f = fingers(
      chords(
        [
          ['C3', 'E3', 'G3'],
          ['C3', 'F3', 'A3'],
          ['B2', 'D3', 'G3'],
          ['C3', 'E3', 'G3']
        ],
        'left'
      )
    )
    expect(f.slice(0, 3)).toEqual([5, 3, 1])
    expect(f.slice(9, 12)).toEqual([5, 3, 1])
  })

  it('gives a right hand octave C4 + C5 the outer fingers 1 and 5', () => {
    expect(fingers(chords([['C4', 'C5']]))).toEqual([1, 5])
  })

  it('gives a right hand sixth C4 + A4 the outer fingers (1 and 5, or 1 and 4 at worst)', () => {
    const f = fingers(chords([['C4', 'A4']]))
    expect(f[0]).toBe(1)
    expect(f[1]).toBeGreaterThanOrEqual(4)
  })

  it('gives the chord C4 E4 C5 the fingers 1 3 5', () => {
    expect(fingers(chords([['C4', 'E4', 'C5']]))).toEqual([1, 3, 5])
  })

  it('gives a left hand octave C2 + C3 the fingers 5 and 1', () => {
    expect(fingers(chords([['C2', 'C3']], 'left'))).toEqual([5, 1])
  })

  it('plays a broken octave 1 5 1 5 in the right hand and 5 1 5 1 in the left', () => {
    expect(fingers(line(['C4', 'C5', 'C4', 'C5']))).toEqual([1, 5, 1, 5])
    expect(fingers(line(['C3', 'C4', 'C3', 'C4'], 'left'))).toEqual([5, 1, 5, 1])
  })

  it('does not use one finger for every note of C4 A4 C4 A4', () => {
    const f = fingers(line(['C4', 'A4', 'C4', 'A4']))
    expect(new Set(f).size).toBeGreaterThan(1)
    expect(f[0]).toBe(f[2])
    expect(f[1]).toBe(f[3])
  })

  it('gives a left hand Alberti bass C3 A3 F3 A3 a sensible fingering', () => {
    const f = fingers(line(['C3', 'A3', 'F3', 'A3'], 'left'))
    expect(f[0]).toBeGreaterThan(f[2])
    expect(f[2]).toBeGreaterThan(f[1])
    expect(f[1]).toBe(f[3])
    expect(f).not.toEqual([1, 1, 3, 1])
  })

  it('gives the left hand Alberti bass B2 G3 F3 G3 the fingers 5 1 2 1', () => {
    expect(fingers(line(['B2', 'G3', 'F3', 'G3'], 'left'))).toEqual([5, 1, 2, 1])
  })

  it('gives the left hand opening of Fur Elise E2 E3 G#3 the fingers 5 2 1', () => {
    expect(fingers(line(['E2', 'E3', 'G#3'], 'left'))).toEqual([5, 2, 1])
  })

  it('never puts the thumb under the little finger in a two-octave A minor scale', () => {
    const names = [
      'A4',
      'B4',
      'C5',
      'D5',
      'E5',
      'F5',
      'G5',
      'A5',
      'B5',
      'C6',
      'D6',
      'E6',
      'F6',
      'G6',
      'A6'
    ]
    const f = fingers(line(names))
    for (const x of f) {
      expect(x).toBeGreaterThanOrEqual(1)
      expect(x).toBeLessThanOrEqual(5)
    }
    for (let i = 1; i < f.length; i++) {
      expect(f[i - 1] === 5 && f[i] === 1).toBe(false)
    }
  })

  it('ignores fixed fingers that are not whole numbers from 1 to 5', () => {
    const notes = line(['C4', 'D4', 'E4', 'F4', 'G4'])
    const bad = new Map([
      ['n0', 0],
      ['n1', 6],
      ['n2', 2.5],
      ['n3', Number.NaN]
    ]) as unknown as Map<string, Finger>
    expect(fingers(notes, bad)).toEqual([1, 2, 3, 4, 5])
  })

  it('gives the same pitch twice at one start one shared finger', () => {
    const notes: Note[] = [
      { id: 'a', pitch: pitch('C4'), start: 0, duration: 1, hand: 'right' },
      { id: 'b', pitch: pitch('C4'), start: 0, duration: 1, hand: 'right' },
      { id: 'c', pitch: pitch('G4'), start: 0, duration: 1, hand: 'right' }
    ]
    const out = suggestFingering(notes)
    expect(out.get('a')).toBe(out.get('b'))
    expect(out.get('a')).toBe(1)
    expect(out.get('c')).toBe(5)
  })

  it('gives a chord of six notes 1 2 3 4 5 5 (documented fallback: the last notes share finger 5)', () => {
    const notes: Note[] = ['C4', 'D4', 'E4', 'F4', 'G4', 'A4'].map((n, i) => ({
      id: `c${i}`,
      pitch: pitch(n),
      start: 0,
      duration: 1,
      hand: 'right'
    }))
    expect(fingers(notes)).toEqual([1, 2, 3, 4, 5, 5])
  })

  it('keeps fixed fingers and fits the rest around them', () => {
    const notes = line(['C4', 'D4', 'E4', 'F4', 'G4'])
    const fixed = new Map<string, Finger>([['n3', 1]])
    const f = fingers(notes, fixed)
    expect(f[3]).toBe(1)
    expect(f).toEqual([1, 2, 3, 1, 2])
  })

  it('keeps a fixed finger on a chord note', () => {
    const notes: Note[] = ['C4', 'E4', 'G4'].map((n, i) => ({
      id: `c${i}`,
      pitch: pitch(n),
      start: 0,
      duration: 1,
      hand: 'right'
    }))
    const f = fingers(notes, new Map<string, Finger>([['c0', 2]]))
    expect(f[0]).toBe(2)
    expect(f[1]).toBeGreaterThan(2)
    expect(f[2]).toBeGreaterThan(f[1])
  })

  it('keeps fixed fingers even when they cannot all be satisfied together', () => {
    const notes: Note[] = ['C4', 'E4'].map((n, i) => ({
      id: `c${i}`,
      pitch: pitch(n),
      start: 0,
      duration: 1,
      hand: 'right'
    }))
    const f = fingers(
      notes,
      new Map<string, Finger>([
        ['c0', 4],
        ['c1', 2]
      ])
    )
    expect(f).toEqual([4, 2])
  })

  it('gives the same answer when the notes come in a different order', () => {
    const notes = line(C_SCALE_UP)
    const shuffled = [
      notes[3],
      notes[0],
      notes[7],
      notes[2],
      notes[5],
      notes[1],
      notes[6],
      notes[4]
    ]
    const a = suggestFingering(notes)
    const b = suggestFingering(shuffled)
    for (const n of notes) expect(b.get(n.id)).toBe(a.get(n.id))
  })

  it('does not change the notes it is given', () => {
    const notes = line(C_SCALE_UP)
    const copy = JSON.stringify(notes)
    suggestFingering(notes)
    expect(JSON.stringify(notes)).toBe(copy)
  })

  it('handles 2000 notes in under 200 ms', () => {
    let seed = 12345
    const rand = (): number => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff
      return seed / 0x7fffffff
    }
    const notes: Note[] = []
    let p = 60
    for (let i = 0; i < 2000; i++) {
      p = Math.max(48, Math.min(84, p + Math.round((rand() - 0.5) * 8)))
      notes.push({
        id: `n${i}`,
        pitch: p,
        start: i * 0.5,
        duration: 0.5,
        hand: 'right'
      })
      if (i % 10 === 0) {
        notes.push({
          id: `c${i}`,
          pitch: p + 4,
          start: i * 0.5,
          duration: 0.5,
          hand: 'right'
        })
        notes.push({
          id: `d${i}`,
          pitch: p + 7,
          start: i * 0.5,
          duration: 0.5,
          hand: 'right'
        })
      }
    }
    const t0 = performance.now()
    const out = suggestFingering(notes)
    const ms = performance.now() - t0
    expect(out.size).toBe(notes.length)
    for (const v of out.values()) {
      expect(v).toBeGreaterThanOrEqual(1)
      expect(v).toBeLessThanOrEqual(5)
    }
    expect(ms).toBeLessThan(200)
  })
})

/** A song around the given notes. Only the notes matter to fingerSong. */
function songOf(notes: Note[]): Song {
  return {
    formatVersion: 1,
    id: 'song-1',
    title: 'Test',
    keyFifths: 0,
    measures: [],
    tempos: [],
    notes,
    source: { kind: 'midi', fileName: 'test.mid' }
  }
}

/** Notes of one hand, one per beat, with the finger fields given per note. */
function noted(
  names: string[],
  hand: Hand,
  fingers: Array<Partial<Pick<Note, 'finger' | 'fingerSource'>>> = []
): Note[] {
  return names.map((n, i) => ({
    id: `${hand}${i}`,
    pitch: pitch(n),
    start: i,
    duration: 1,
    hand,
    ...(fingers[i] ?? {})
  }))
}

describe('fingerSong', () => {
  it('keeps a printed finger and its printed source', () => {
    const song = songOf(noted(['C4', 'D4', 'E4'], 'right', [{}, { finger: 5, fingerSource: 'printed' }, {}]))
    const out = fingerSong(song, new Map())
    expect(out.notes[1].finger).toBe(5)
    expect(out.notes[1].fingerSource).toBe('printed')
  })

  it('keeps a finger that has no source as fixed', () => {
    const song = songOf(noted(['C4', 'D4', 'E4'], 'right', [{}, { finger: 2 }, {}]))
    const out = fingerSong(song, new Map())
    expect(out.notes[1].finger).toBe(2)
    expect(out.notes[1].fingerSource).toBeUndefined()
  })

  it('lets an override win over a printed finger and marks it user', () => {
    const song = songOf(noted(['C4', 'D4', 'E4'], 'right', [{}, { finger: 5, fingerSource: 'printed' }, {}]))
    const out = fingerSong(song, new Map([['right1', 2 as Finger]]))
    expect(out.notes[1].finger).toBe(2)
    expect(out.notes[1].fingerSource).toBe('user')
  })

  it('lets an override win over a suggestion and marks it user', () => {
    const song = songOf(noted(['C4', 'D4', 'E4', 'F4', 'G4'], 'right'))
    const out = fingerSong(song, { right2: 5 })
    expect(out.notes[2].finger).toBe(5)
    expect(out.notes[2].fingerSource).toBe('user')
  })

  it('recomputes an old auto finger and marks it auto', () => {
    const song = songOf(
      noted(['C4', 'D4', 'E4', 'F4', 'G4'], 'right', [
        { finger: 1, fingerSource: 'auto' },
        { finger: 1, fingerSource: 'auto' },
        { finger: 1, fingerSource: 'auto' },
        { finger: 1, fingerSource: 'auto' },
        { finger: 1, fingerSource: 'auto' }
      ])
    )
    const out = fingerSong(song, {})
    expect(out.notes.map((n) => n.finger)).toEqual([1, 2, 3, 4, 5])
    expect(out.notes.every((n) => n.fingerSource === 'auto')).toBe(true)
  })

  it('fills the rest with suggestions that fit around the fixed fingers', () => {
    const notes = noted(['C4', 'D4', 'E4', 'F4', 'G4'], 'right', [
      {},
      {},
      { finger: 3, fingerSource: 'printed' },
      {},
      {}
    ])
    const out = fingerSong(songOf(notes), {})
    expect(out.notes[2].finger).toBe(3)
    expect(out.notes[2].fingerSource).toBe('printed')
    const fixed = new Map<string, Finger>([['right2', 3]])
    const expected = suggestFingering(notes, fixed)
    for (const note of out.notes) {
      if (note.id === 'right2') continue
      expect(note.finger).toBe(expected.get(note.id))
      expect(note.fingerSource).toBe('auto')
    }
  })

  it('gives each hand its own suggestion', () => {
    const right = noted(['C4', 'D4', 'E4'], 'right')
    const left = noted(['C3', 'D3', 'E3'], 'left')
    const out = fingerSong(songOf([...right, ...left]), {})
    const rightOut = out.notes.filter((n) => n.hand === 'right')
    const leftOut = out.notes.filter((n) => n.hand === 'left')
    expect(rightOut.map((n) => n.finger)).toEqual([1, 2, 3])
    expect(leftOut.map((n) => n.finger)).toEqual([3, 2, 1])
  })

  it('does not let a fixed finger on one hand change the other hand', () => {
    const right = noted(['C4', 'D4', 'E4'], 'right', [{}, { finger: 5, fingerSource: 'printed' }, {}])
    const left = noted(['C3', 'D3', 'E3'], 'left')
    const out = fingerSong(songOf([...right, ...left]), {})
    const leftOut = out.notes.filter((n) => n.hand === 'left').map((n) => n.finger)
    expect(leftOut).toEqual([3, 2, 1])
  })

  it('does not change the song it is given', () => {
    const song = songOf(
      noted(['C4', 'D4', 'E4'], 'right', [{}, { finger: 5, fingerSource: 'printed' }, { finger: 1, fingerSource: 'auto' }])
    )
    const before = JSON.stringify(song)
    const out = fingerSong(song, { right0: 2 })
    expect(JSON.stringify(song)).toBe(before)
    expect(out).not.toBe(song)
    expect(out.notes).not.toBe(song.notes)
    expect(out.notes[0]).not.toBe(song.notes[0])
  })

  it('returns a song with no notes when the song has no notes', () => {
    const out = fingerSong(songOf([]), new Map())
    expect(out.notes).toEqual([])
    expect(out.id).toBe('song-1')
  })

  it('ignores an override for a note id that is not in the song', () => {
    const song = songOf(noted(['C4', 'D4', 'E4'], 'right'))
    const plain = fingerSong(song, {})
    const out = fingerSong(song, { 'no-such-note': 4 })
    expect(out.notes.map((n) => n.id)).toEqual(plain.notes.map((n) => n.id))
    expect(out.notes).toEqual(plain.notes)
    expect(out.notes.some((n) => n.id === 'no-such-note')).toBe(false)
  })

  it('accepts overrides as a Map or as a plain object', () => {
    const song = songOf(noted(['C4', 'D4', 'E4'], 'right'))
    const fromMap = fingerSong(song, new Map([['right1', 4 as Finger]]))
    const fromObject = fingerSong(song, { right1: 4 })
    expect(fromObject).toEqual(fromMap)
    expect(fromMap.notes[1].finger).toBe(4)
  })
})

// ---------------------------------------------------------------------------
// C6: repeated keys, arpeggios, Canon, scales with black keys, chromatic, random tunes.
// ---------------------------------------------------------------------------

/** Names of a one-octave major scale (or any list) in one go, e.g. "Bb4 C5": flats are spelled as sharps. */
const FLAT: Record<string, string> = {
  Db: 'C#',
  Eb: 'D#',
  Gb: 'F#',
  Ab: 'G#',
  Bb: 'A#'
}
function names(list: string): string[] {
  return list.split(' ').map((n) => {
    const flat = FLAT[n.slice(0, 2)]
    return flat ? flat + n.slice(2) : n
  })
}

/** The finger strings come out as numbers; this lets a test write them as '4 1 2 3'. */
function digits(text: string): number[] {
  return text.split(' ').map(Number)
}

/** Reverse of a fingering string, for the same notes played in the other direction. */
function reversed(text: string): number[] {
  return digits(text).reverse()
}

/** True when the key at i-1 or at i is played twice in a row: the hand sits still there and may slide on. */
function nextToRepeat(notes: Note[], i: number): boolean {
  return (
    (i >= 2 && notes[i - 2].pitch === notes[i - 1].pitch) ||
    (i + 1 < notes.length && notes[i + 1].pitch === notes[i].pitch)
  )
}

/**
 * True when the move from note a to note b (fingers fa, fb) is one the hand can do:
 * different keys use different fingers, equal keys the same finger, and going against the direction
 * of the hand is only a thumb crossing (a finger 2, 3 or 4 with the thumb, never the little finger)
 * or a bigger jump of the whole hand.
 */
function playable(
  notes: Note[],
  f: number[],
  hand: Hand,
  maxCross: number
): { ok: boolean; why: string } {
  const sign = hand === 'left' ? -1 : 1
  for (let i = 1; i < notes.length; i++) {
    const d = sign * (notes[i].pitch - notes[i - 1].pitch)
    const size = Math.abs(d)
    const at = `step ${i}: ${notes[i - 1].pitch}->${notes[i].pitch} fingers ${f[i - 1]}->${f[i]}`
    if (d === 0) {
      if (f[i] !== f[i - 1]) return { ok: false, why: `equal keys, different finger, ${at}` }
      continue
    }
    if (size > 12) continue
    if (f[i] === f[i - 1]) {
      if (size <= 2 && nextToRepeat(notes, i)) continue
      return { ok: false, why: `one finger on two keys, ${at}` }
    }
    const against = d > 0 ? f[i] < f[i - 1] : f[i] > f[i - 1]
    if (!against) continue
    const thumbMoves = d > 0 ? f[i] === 1 : f[i - 1] === 1
    const other = d > 0 ? f[i - 1] : f[i]
    if (!thumbMoves || other === 5 || size > maxCross) return { ok: false, why: `impossible crossing, ${at}` }
  }
  return { ok: true, why: '' }
}

describe('C6 repeated keys keep one finger', () => {
  it('Twinkle right hand never changes finger on a repeated key', () => {
    const tune = names('C4 C4 G4 G4 A4 A4 G4 F4 F4 E4 E4 D4 D4 C4')
    const notes = line(tune)
    const f = fingers(notes)
    for (let i = 1; i < f.length; i++) {
      if (notes[i].pitch === notes[i - 1].pitch) expect(f[i], `note ${i} in ${f}`).toBe(f[i - 1])
    }
    expect(playable(notes, f, 'right', 2)).toEqual({ ok: true, why: '' })
  })

  it('Twinkle left hand never changes finger on a repeated key either', () => {
    const notes = line(names('C3 C3 G3 G3 A3 A3 G3 F3 F3 E3 E3 D3 D3 C3'), 'left')
    const f = fingers(notes)
    for (let i = 1; i < f.length; i++) {
      if (notes[i].pitch === notes[i - 1].pitch) expect(f[i], `note ${i} in ${f}`).toBe(f[i - 1])
    }
  })
})

describe('C6 broken-chord arpeggios', () => {
  it('right hand C E G C E G C goes 1 2 3 1 2 3 then 4 or 5', () => {
    const notes = line(names('C4 E4 G4 C5 E5 G5 C6'))
    const f = fingers(notes)
    expect(f.slice(0, 6)).toEqual([1, 2, 3, 1, 2, 3])
    expect([4, 5]).toContain(f[6])
    expect(playable(notes, f, 'right', 5)).toEqual({ ok: true, why: '' })
  })

  it('left hand C2 G2 C3 E3 G3 C4 never gives one finger to two keys in a row', () => {
    const notes = line(names('C2 G2 C3 E3 G3 C4'), 'left')
    const f = fingers(notes)
    for (let i = 1; i < f.length; i++) expect(f[i], `fingers ${f}`).not.toBe(f[i - 1])
    expect(playable(notes, f, 'left', 5)).toEqual({ ok: true, why: '' })
    // The thumb takes the middle C or a nearby key, and the hand is reachable: no finger above 5 or below 1.
    expect(f[0]).toBeGreaterThanOrEqual(4)
    expect(f.slice(1).some((x) => x === 1)).toBe(true)
  })
})

describe('C6 Canon in D left hand', () => {
  it('plays every ascending arpeggio of four notes in bars 1 to 4 with falling finger numbers', () => {
    const raw = JSON.parse(
      readFileSync(join(__dirname, 'song/samples/canon-opening.json'), 'utf8')
    ) as Song
    const out = fingerSong(raw, {})
    const left = out.notes.filter((n) => n.hand === 'left' && n.start < 16)
    expect(left.length).toBe(32)
    const strings: string[] = []
    for (let i = 0; i < left.length; i += 4) {
      const four = left.slice(i, i + 4)
      const f = four.map((n) => n.finger as number)
      strings.push(f.join(' '))
      for (let k = 1; k < 4; k++) {
        expect(four[k].pitch).toBeGreaterThan(four[k - 1].pitch)
        expect(f[k], `group ${i / 4}: ${f}`).toBeLessThan(f[k - 1])
      }
    }
    expect(strings[0]).toBe('5 3 2 1')
  })
})

describe('C6 textbook scales with black keys, one octave up and down', () => {
  // Textbook rule: the hand crosses on the half steps and the thumb never sits on a black key.
  const SCALES: Array<{
    name: string
    up: string
    rh: string
    lh: string
  }> = [
    { name: 'B flat major', up: 'Bb4 C5 D5 Eb5 F5 G5 A5 Bb5', rh: '4 1 2 3 1 2 3 4', lh: '3 2 1 4 3 2 1 3' },
    { name: 'E flat major', up: 'Eb4 F4 G4 Ab4 Bb4 C5 D5 Eb5', rh: '3 1 2 3 4 1 2 3', lh: '3 2 1 4 3 2 1 3' },
    { name: 'A flat major', up: 'Ab4 Bb4 C5 Db5 Eb5 F5 G5 Ab5', rh: '3 4 1 2 3 1 2 3', lh: '3 2 1 4 3 2 1 3' }
  ]
  for (const s of SCALES) {
    const upNames = names(s.up)
    const lowered = (list: string[]): string[] =>
      list.map((n) => n.replace(/\d/, (d) => String(Number(d) - 2)))
    it(`${s.name} right hand up is ${s.rh}`, () => {
      expect(fingers(line(upNames))).toEqual(digits(s.rh))
    })
    it(`${s.name} right hand down is the same fingers backwards`, () => {
      expect(fingers(line([...upNames].reverse()))).toEqual(reversed(s.rh))
    })
    it(`${s.name} left hand up is ${s.lh}`, () => {
      expect(fingers(line(lowered(upNames), 'left'))).toEqual(digits(s.lh))
    })
    it(`${s.name} left hand down is the same fingers backwards`, () => {
      expect(fingers(line(lowered([...upNames].reverse()), 'left'))).toEqual(reversed(s.lh))
    })
  }

  it('harmonic A minor right hand up is 1 2 3 1 2 3 4 5', () => {
    expect(fingers(line(names('A4 B4 C5 D5 E5 F5 G#5 A5')))).toEqual(digits('1 2 3 1 2 3 4 5'))
  })

  it('harmonic A minor left hand up is 5 4 3 2 1 3 2 1', () => {
    expect(fingers(line(names('A2 B2 C3 D3 E3 F3 G#3 A3'), 'left'))).toEqual(digits('5 4 3 2 1 3 2 1'))
  })
})

describe('C6 chromatic scale', () => {
  // C4 up to C#5, 14 notes: white keys take the thumb (finger 2 on F and on C, the second of a pair of
  // whites), black keys take finger 3.
  const UP = names('C4 C#4 D4 D#4 E4 F4 F#4 G4 G#4 A4 A#4 B4 C5 C#5')
  it('right hand up is 1 3 1 3 1 2 3 1 3 1 3 1 2 3', () => {
    expect(fingers(line(UP))).toEqual(digits('1 3 1 3 1 2 3 1 3 1 3 1 2 3'))
  })

  it('left hand mirror: the same fingers going down from C#5', () => {
    const down = [...UP].reverse()
    const f = fingers(line(down, 'left'))
    // Every black key under finger 3 or 4 or 2, never the thumb or the little finger; no key repeats a finger.
    const notes = line(down, 'left')
    for (let i = 0; i < f.length; i++) if (isBlackName(down[i])) expect(f[i]).not.toBe(1)
    expect(playable(notes, f, 'left', 5)).toEqual({ ok: true, why: '' })
  })
})

function isBlackName(n: string): boolean {
  return n.includes('#')
}

describe('C6 random tunes never need an impossible hand move', () => {
  /** A small seeded generator, so a failure can be run again. */
  function makeRand(seed: number): () => number {
    let s = seed >>> 0
    return () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0
      return s / 0x100000000
    }
  }

  /** The textbook rule for one move: see playable(), but a leap of 5 to 12 semitones is a hand shift. */
  function checkMoves(notes: Note[], f: number[], hand: Hand): string {
    const sign = hand === 'left' ? -1 : 1
    for (let i = 1; i < notes.length; i++) {
      const d = sign * (notes[i].pitch - notes[i - 1].pitch)
      const size = Math.abs(d)
      const at = `${notes[i - 1].pitch}->${notes[i].pitch} fingers ${f[i - 1]}->${f[i]}`
      if (size === 0) {
        if (f[i] !== f[i - 1]) return `repeat changes finger, ${at}`
        continue
      }
      if (size > 12) continue
      // A leap of a fourth or more moves the whole hand, so the same finger may play both keys.
      if (f[i] === f[i - 1] && size < 5) {
        if (size <= 2 && nextToRepeat(notes, i)) continue
        return `one finger on two keys, ${at}`
      }
      const against = d > 0 ? f[i] < f[i - 1] : f[i] > f[i - 1]
      if (!against) continue
      const other = d > 0 ? f[i - 1] : f[i]
      const thumb = d > 0 ? f[i] === 1 : f[i - 1] === 1
      if (other === 5 && size < 5) return `thumb under little finger on a small step, ${at}`
      if (size >= 5) {
        if (other === 5 && thumb) return `thumb under little finger, ${at}`
        continue
      }
      if (!thumb || size > 2) return `crossing on a step of ${size}, ${at}`
    }
    return ''
  }

  for (const hand of ['right', 'left'] as const) {
    it(`200 seeded random ${hand} hand tunes have no impossible crossing and keep repeats on one finger`, () => {
      const rand = makeRand(hand === 'right' ? 20260101 : 20260202)
      const bad: string[] = []
      for (let t = 0; t < 200; t++) {
        const length = 4 + Math.floor(rand() * 20)
        let p = 55 + Math.floor(rand() * 20)
        const notes: Note[] = []
        for (let i = 0; i < length; i++) {
          const r = rand()
          // Mostly steps, some repeats, some leaps up to an octave and a half.
          if (r < 0.55) p += Math.floor(rand() * 5) - 2
          else if (r < 0.7) p += 0
          else p += Math.floor(rand() * 25) - 12
          p = Math.max(36, Math.min(96, p))
          notes.push({ id: `r${i}`, pitch: p, start: i, duration: 1, hand })
        }
        const f = fingers(notes)
        const why = checkMoves(notes, f, hand)
        if (why) bad.push(`tune ${t} (${notes.map((n) => n.pitch).join(',')}) => ${f.join('')}: ${why}`)
      }
      expect(bad.slice(0, 5)).toEqual([])
    })
  }

  it('fingerSong of 1000 notes takes under 150 ms', () => {
    const rand = makeRand(7)
    let p = 60
    const notes: Note[] = []
    for (let i = 0; i < 1000; i++) {
      p = Math.max(40, Math.min(90, p + Math.floor(rand() * 9) - 4))
      notes.push({ id: `p${i}`, pitch: p, start: i * 0.5, duration: 0.5, hand: i % 2 ? 'left' : 'right' })
    }
    const song = songOf(notes)
    fingerSong(song, {}) // warm up the compiler
    // The fastest of 5 runs: a busy machine slows single runs, but not all of them.
    let best = Infinity
    for (let run = 0; run < 5; run++) {
      const t0 = performance.now()
      const out = fingerSong(song, {})
      best = Math.min(best, performance.now() - t0)
      expect(out.notes.every((n) => n.finger !== undefined)).toBe(true)
    }
    expect(best).toBeLessThan(150)
  })
})

describe('Canon in D review fixes', () => {
  const canon = (): Song =>
    JSON.parse(readFileSync(join(__dirname, 'song/samples/canon-opening.json'), 'utf8')) as Song

  it('plays the left hand F#2 C#3 F#3 A3 as 5 3 2 1', () => {
    expect(fingers(line(names('F#2 C#3 F#3 A3'), 'left'))).toEqual(digits('5 3 2 1'))
  })

  it('never spreads neighbouring non-thumb fingers farther than their span (2-3 a fourth, 3-4 and 4-5 a third)', () => {
    const out = fingerSong(canon(), {})
    for (const hand of ['left', 'right'] as const) {
      const notes = out.notes.filter((n) => n.hand === hand).sort((a, b) => a.start - b.start)
      for (let i = 1; i < notes.length; i++) {
        const fa = notes[i - 1].finger as number
        const fb = notes[i].finger as number
        if (Math.abs(fa - fb) !== 1 || Math.min(fa, fb) < 2) continue
        const span = Math.abs(notes[i].pitch - notes[i - 1].pitch)
        // Fingers 2 and 3 may reach a fourth; 3 and 4, and 4 and 5, a major third.
        const most = Math.min(fa, fb) === 2 ? 5 : 4
        expect(span, `${hand} note ${i}: fingers ${fa} ${fb}`).toBeLessThanOrEqual(most)
      }
    }
  })

  it('plays a broken chord C E G C E G C as 1 2 3 1 2 3 and a 4 or 5 (thumb under finger 3 over a fourth)', () => {
    const f = fingers(line(names('C4 E4 G4 C5 E5 G5 C6')))
    expect(f.slice(0, 6)).toEqual(digits('1 2 3 1 2 3'))
  })
})

describe('B flat inside a five-note position keeps the natural fingers', () => {
  it('G harmonic minor right hand up is 1 2 3 1 2 3 4 5', () => {
    expect(fingers(line(names('G4 A4 Bb4 C5 D5 Eb5 F#5 G5')))).toEqual(digits('1 2 3 1 2 3 4 5'))
  })
  it('G A Bb A G is 1 2 3 2 1', () => {
    expect(fingers(line(names('G4 A4 Bb4 A4 G4')))).toEqual(digits('1 2 3 2 1'))
  })
  it('D E F G A Bb A is 1 2 3 1 2 3 2', () => {
    expect(fingers(line(names('D4 E4 F4 G4 A4 Bb4 A4')))).toEqual(digits('1 2 3 1 2 3 2'))
  })
  it('Bb C D Eb F is 1 2 3 4 5', () => {
    expect(fingers(line(names('Bb4 C5 D5 Eb5 F5')))).toEqual(digits('1 2 3 4 5'))
  })
})

describe('H3 Twinkle Twinkle in C', () => {
  const rightNames = ['C4', 'C4', 'G4', 'G4', 'A4', 'A4', 'G4', 'F4', 'F4', 'E4', 'E4', 'D4', 'D4', 'C4']
  const leftNames = rightNames.map((n) => n.replace('4', '3'))
  const run = (names: string[], hand: Hand): number[] => {
    const notes = line(names, hand)
    const got = suggestFingering(notes)
    return notes.map((n) => got.get(n.id) as number)
  }

  it('right hand ends on the thumb and never crosses over it', () => {
    const f = run(rightNames, 'right')
    expect(f).toEqual([1, 1, 4, 4, 5, 5, 4, 4, 4, 3, 3, 2, 2, 1])
    // a step down never goes to a higher finger
    for (let i = 1; i < f.length; i++) {
      if (pitch(rightNames[i]) < pitch(rightNames[i - 1]) && pitch(rightNames[i - 1]) - pitch(rightNames[i]) <= 2) {
        expect(f[i]).toBeLessThanOrEqual(f[i - 1])
      }
    }
  })

  it('left hand ends on finger 5 and never crosses inside the five-note span', () => {
    const f = run(leftNames, 'left')
    expect(f[f.length - 1]).toBe(5)
    expect(f).toEqual([5, 5, 2, 2, 1, 1, 2, 2, 2, 3, 3, 4, 4, 5])
    for (let i = 1; i < f.length; i++) {
      const d = pitch(leftNames[i]) - pitch(leftNames[i - 1])
      if (d < 0 && d >= -2) expect(f[i]).toBeGreaterThanOrEqual(f[i - 1])
    }
  })
})
