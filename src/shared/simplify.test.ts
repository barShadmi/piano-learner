import { describe, expect, it } from 'vitest'
import {
  MAX_COMPACT_CHARS,
  SIMPLIFY_SCHEMA,
  SimplifyTooLong,
  buildLevelSong,
  checkSimplified,
  levelsMissing,
  songToCompactText,
  type SimplifiedNote
} from './simplify'
import { validateSong, type Note, type Song } from './song'
import sampleJson from './song/samples/canon-opening.json'

const ID = '123e4567-e89b-42d3-a456-426614174000'
const NEW_ID = '123e4567-e89b-42d3-a456-426614174111'

function note(
  id: string,
  pitch: number,
  start: number,
  duration: number,
  hand: Note['hand']
): Note {
  return { id, pitch, start, duration, hand }
}

/** Two 4/4 bars, then one 3/4 bar. 11 beats. */
function small(): Song {
  return {
    formatVersion: 1,
    id: ID,
    title: 'Small',
    composer: 'Somebody',
    keyFifths: -1,
    measures: [
      { index: 0, start: 0, timeSignature: { beats: 4, beatUnit: 4 } },
      { index: 1, start: 4, timeSignature: { beats: 4, beatUnit: 4 } },
      { index: 2, start: 8, timeSignature: { beats: 3, beatUnit: 4 } }
    ],
    tempos: [{ start: 0, bpm: 90 }],
    notes: [
      note('a', 60, 0, 1, 'right'),
      note('b', 62, 1, 1, 'right'),
      note('c', 64, 4.5, 1.5, 'right'),
      note('d', 70, 8, 3, 'right'),
      note('e', 41, 0, 4, 'left'),
      note('f', 48, 8, 3, 'left')
    ],
    source: { kind: 'sheet', fileName: 'small.pdf' }
  }
}

const rh = (pitch: string, bar: number, start: number, duration: number) => ({
  pitch,
  hand: 'right' as const,
  bar,
  start,
  duration
})
const lh = (pitch: string, bar: number, start: number, duration: number) => ({
  pitch,
  hand: 'left' as const,
  bar,
  start,
  duration
})

/** A good melody answer for small(). */
function goodMelody(): unknown {
  return {
    level: 'melody',
    notes: [rh('C4', 1, 0, 1), rh('D4', 1, 1, 1), rh('E4', 2, 0.5, 1.5), rh('Bb4', 3, 0, 3)]
  }
}

function errorsOf(value: unknown, level: 'melody' | 'melody-bass', song = small()): string[] {
  const r = checkSimplified(value, song, level)
  if (r.ok) throw new Error('expected the check to fail')
  return r.errors
}

describe('songToCompactText', () => {
  it('lists key, tempo, bars with their time signatures and notes relative to the bar', () => {
    const text = songToCompactText(small())
    expect(text).toBe(
      [
        'key -1',
        'tempo 90',
        'bar 1 4/4',
        'right C4 0 1',
        'right D4 1 1',
        'left F2 0 4',
        'bar 2 4/4',
        'right E4 0.5 1.5',
        'bar 3 3/4',
        'right Bb4 0 3',
        'left C3 0 3'
      ].join('\n')
    )
  })

  it('refuses a song whose text would be too long', () => {
    const song = small()
    const notes: Note[] = []
    for (let i = 0; i < 6000; i++) notes.push(note(`n${i}`, 60, 0, 1, 'right'))
    song.notes = notes
    expect(() => songToCompactText(song)).toThrow(SimplifyTooLong)
    expect(() => songToCompactText(song)).toThrow('This song is too long to simplify.')
    expect(MAX_COMPACT_CHARS).toBe(60000)
  })
})

describe('SIMPLIFY_SCHEMA', () => {
  it('asks for a level and a list of notes', () => {
    expect(SIMPLIFY_SCHEMA.required).toEqual(['level', 'notes'])
    expect(SIMPLIFY_SCHEMA.properties.level.enum).toEqual(['melody', 'melody-bass'])
    expect(SIMPLIFY_SCHEMA.properties.notes.items.required).toEqual([
      'pitch',
      'hand',
      'bar',
      'start',
      'duration'
    ])
  })
})

describe('checkSimplified', () => {
  it('accepts a good melody', () => {
    const r = checkSimplified(goodMelody(), small(), 'melody')
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.notes).toHaveLength(4)
      expect(r.notes[0]).toEqual({
        pitch: 60,
        hand: 'right',
        bar: 1,
        start: 0,
        duration: 1
      })
    }
  })

  it('accepts a good melody with bass', () => {
    const value = {
      level: 'melody-bass',
      notes: [
        rh('C4', 1, 0, 1),
        rh('D4', 1, 1, 1),
        rh('E4', 2, 0.5, 1.5),
        lh('F2', 1, 0, 4),
        lh('C3', 3, 0, 3)
      ]
    }
    expect(checkSimplified(value, small(), 'melody-bass').ok).toBe(true)
  })

  it('refuses a value that is not an object, or has no notes list', () => {
    expect(errorsOf('hello', 'melody')[0]).toMatch(/object/)
    expect(errorsOf({ level: 'melody' }, 'melody')[0]).toMatch(/notes must be a list/)
  })

  it('refuses an answer for the wrong level', () => {
    const errors = errorsOf({ ...(goodMelody() as object), level: 'melody-bass' }, 'melody')
    expect(errors.join(' ')).toMatch(/level must be melody/)
  })

  it('refuses a list with no notes', () => {
    expect(errorsOf({ level: 'melody', notes: [] }, 'melody').join(' ')).toMatch(
      /at least one note/
    )
  })

  it('refuses bad or off-piano pitch names', () => {
    const value = {
      level: 'melody',
      notes: [rh('H4', 1, 0, 1), rh('C9', 1, 1, 1)]
    }
    const errors = errorsOf(value, 'melody')
    expect(errors.filter((e) => /pitch/.test(e))).toHaveLength(2)
  })

  it('refuses a bar outside the song', () => {
    const value = {
      level: 'melody',
      notes: [rh('C4', 4, 0, 1), rh('C4', 0, 0, 1)]
    }
    expect(errorsOf(value, 'melody').filter((e) => /bar must/.test(e))).toHaveLength(2)
  })

  it('refuses a start outside its bar', () => {
    const value = {
      level: 'melody',
      notes: [rh('C4', 3, 3, 1), rh('C4', 1, -1, 1)]
    }
    expect(errorsOf(value, 'melody').filter((e) => /start must/.test(e))).toHaveLength(2)
  })

  it('refuses a duration of 0, negative or over 64 beats', () => {
    const value = {
      level: 'melody',
      notes: [rh('C4', 1, 0, 0), rh('C4', 1, 1, -1), rh('C4', 1, 2, 65)]
    }
    expect(errorsOf(value, 'melody').filter((e) => /duration must/.test(e))).toHaveLength(3)
  })

  it('refuses a left hand note in the melody level', () => {
    const value = {
      level: 'melody',
      notes: [rh('C4', 1, 0, 1), lh('C3', 1, 0, 1)]
    }
    expect(errorsOf(value, 'melody').join(' ')).toMatch(/right hand/)
  })

  it('refuses overlapping notes in the melody', () => {
    const value = {
      level: 'melody',
      notes: [rh('C4', 1, 0, 2), rh('D4', 1, 1, 1)]
    }
    expect(errorsOf(value, 'melody').join(' ')).toMatch(/overlap/)
  })

  it('refuses overlapping left hand notes', () => {
    const value = {
      level: 'melody-bass',
      notes: [rh('C4', 1, 0, 1), lh('C3', 1, 0, 2), lh('F2', 1, 1, 1)]
    }
    expect(errorsOf(value, 'melody-bass').join(' ')).toMatch(/left hand.*overlap/)
  })

  it('refuses left hand notes at or above middle C', () => {
    const value = {
      level: 'melody-bass',
      notes: [rh('C4', 1, 0, 1), lh('C4', 1, 0, 1)]
    }
    expect(errorsOf(value, 'melody-bass').join(' ')).toMatch(/below middle C/)
  })

  it('refuses more than two left hand notes in one bar', () => {
    const value = {
      level: 'melody-bass',
      notes: [rh('C4', 1, 0, 1), lh('F2', 1, 0, 1), lh('C3', 1, 1, 1), lh('F2', 1, 2, 1)]
    }
    expect(errorsOf(value, 'melody-bass').join(' ')).toMatch(/at most 2 left hand notes/)
  })

  it('refuses far too many notes for the length of the song', () => {
    // small() is 11 beats long, so 88 notes is the most.
    const notes = []
    for (let i = 0; i < 89; i++) notes.push(rh('C4', 1, 0, 0.01))
    expect(errorsOf({ level: 'melody', notes }, 'melody').join(' ')).toMatch(/too many notes/)
  })

  it('refuses a melody that is mostly invented', () => {
    // The original has only C, D, E, Bb (right) and F, C (left). These are all other pitch classes.
    const value = {
      level: 'melody',
      notes: [rh('F#4', 1, 0, 1), rh('G#4', 1, 1, 1), rh('A4', 2, 0.5, 1.5), rh('Bb4', 3, 0, 3)]
    }
    expect(errorsOf(value, 'melody').join(' ')).toMatch(/not made of the song's notes/)
  })

  it('accepts a melody when exactly half the notes are in the song', () => {
    const value = {
      level: 'melody',
      notes: [rh('C4', 1, 0, 1), rh('D4', 1, 1, 1), rh('F#4', 2, 0, 1), rh('G#4', 2, 1, 1)]
    }
    expect(checkSimplified(value, small(), 'melody').ok).toBe(true)
  })

  it('does not count a matching pitch class that is more than a beat away', () => {
    // D is in the song at beat 1 but this D is at beat 8.
    const value = { level: 'melody', notes: [rh('D4', 3, 0, 1)] }
    expect(errorsOf(value, 'melody').join(' ')).toMatch(/not made of the song's notes/)
  })

  it('lists every problem, not just the first', () => {
    const value = {
      level: 'melody',
      notes: [rh('H4', 1, 0, 1), rh('C4', 9, 0, 1), rh('C4', 1, 0, 0)]
    }
    expect(errorsOf(value, 'melody').length).toBeGreaterThanOrEqual(3)
  })

  it('refuses a note that is not an object or has the wrong kinds of values', () => {
    const value = {
      level: 'melody',
      notes: [5, { pitch: 60, hand: 'middle', bar: 1.5, start: 'x', duration: 1 }]
    }
    const errors = errorsOf(value, 'melody')
    expect(errors.length).toBeGreaterThanOrEqual(4)
  })
})

describe('buildLevelSong', () => {
  const answer = checkSimplified(goodMelody(), small(), 'melody')
  if (!answer.ok) throw new Error('setup')

  it('turns bar and start into absolute beats, numbers the notes and passes validateSong', () => {
    const song = buildLevelSong(small(), answer.notes, 'melody', NEW_ID)
    expect(validateSong(song).ok).toBe(true)
    expect(
      song.notes.map((n) => [n.id, n.pitch, n.start, n.duration, n.hand, n.confidence])
    ).toEqual([
      ['n1', 60, 0, 1, 'right', 1],
      ['n2', 62, 1, 1, 'right', 1],
      ['n3', 64, 4.5, 1.5, 'right', 1],
      ['n4', 70, 8, 3, 'right', 1]
    ])
    expect(song.notes.every((n) => n.finger === undefined)).toBe(true)
  })

  it('keeps the title, composer, key, bars, tempo and source, and sets the level and group', () => {
    const full = small()
    const song = buildLevelSong(full, answer.notes, 'melody', NEW_ID)
    expect(song.id).toBe(NEW_ID)
    expect(song.title).toBe('Small')
    expect(song.composer).toBe('Somebody')
    expect(song.keyFifths).toBe(-1)
    expect(song.measures).toEqual(full.measures)
    expect(song.tempos).toEqual(full.tempos)
    expect(song.source).toEqual(full.source)
    expect(song.level).toBe('melody')
    expect(song.groupId).toBe(ID)
  })

  it('uses the groupId of the original when it has one, and does not change the original', () => {
    const full = {
      ...small(),
      groupId: '123e4567-e89b-42d3-a456-426614174222'
    }
    const before = JSON.stringify(full)
    const song = buildLevelSong(full, answer.notes, 'melody-bass', NEW_ID)
    expect(song.groupId).toBe('123e4567-e89b-42d3-a456-426614174222')
    expect(song.level).toBe('melody-bass')
    expect(JSON.stringify(full)).toBe(before)
  })

  it('leaves out the composer when the original has none', () => {
    const full = small()
    delete full.composer
    expect('composer' in buildLevelSong(full, answer.notes, 'melody', NEW_ID)).toBe(false)
  })

  it('sorts notes by start, then pitch', () => {
    const notes: SimplifiedNote[] = [
      { pitch: 64, hand: 'right', bar: 2, start: 0, duration: 1 },
      { pitch: 60, hand: 'right', bar: 1, start: 0, duration: 1 }
    ]
    expect(buildLevelSong(small(), notes, 'melody', NEW_ID).notes.map((n) => n.pitch)).toEqual([
      60, 64
    ])
  })
})

describe('buildLevelSong at the end of the song', () => {
  it('cuts a note that would run past the last bar and drops one with no length left', () => {
    // small() ends at beat 11.
    const notes: SimplifiedNote[] = [
      { pitch: 60, hand: 'right', bar: 3, start: 2, duration: 5 },
      { pitch: 62, hand: 'right', bar: 3, start: 3, duration: 1 }
    ]
    const song = buildLevelSong(small(), notes, 'melody', NEW_ID)
    expect(song.notes.map((n) => [n.id, n.pitch, n.start, n.duration])).toEqual([['n1', 60, 10, 1]])
    expect(validateSong(song).ok).toBe(true)
  })
})

describe('levelsMissing', () => {
  it('says both levels for a family that only has the full song', () => {
    expect(levelsMissing([small()])).toEqual(['melody', 'melody-bass'])
  })
  it('leaves out the levels that exist', () => {
    const melody = { ...small(), id: NEW_ID, level: 'melody' as const }
    expect(levelsMissing([small(), melody])).toEqual(['melody-bass'])
    const both = { ...small(), level: 'melody-bass' as const }
    expect(levelsMissing([small(), melody, both])).toEqual([])
  })
})

describe('the Canon sample', () => {
  // Real songs have a UUID id (the group id must be one), so give the sample one.
  const canon = { ...(sampleJson as unknown as Song), id: ID }

  // The tune of bars 5 to 8, written by hand: the right hand notes, one at a time.
  const melody = {
    level: 'melody',
    notes: [
      rh('F#5', 5, 0, 2),
      rh('E5', 5, 2, 2),
      rh('D5', 6, 0, 2),
      rh('C#5', 6, 2, 2),
      rh('B4', 7, 0, 2),
      rh('A4', 7, 2, 2),
      rh('B4', 8, 0, 2),
      rh('C#5', 8, 2, 2)
    ]
  }
  const withBass = {
    level: 'melody-bass',
    notes: [
      ...melody.notes,
      lh('D3', 1, 0, 4),
      lh('A2', 2, 0, 4),
      lh('B2', 3, 0, 4),
      lh('F#2', 4, 0, 4),
      lh('G2', 5, 0, 4),
      lh('D3', 6, 0, 4),
      lh('G2', 7, 0, 4),
      lh('A2', 8, 0, 4)
    ]
  }

  it('makes compact text with 8 bars and every note', () => {
    const text = songToCompactText(canon)
    expect(text.split('\n').filter((l) => l.startsWith('bar '))).toHaveLength(8)
    expect(text).toContain('key 2')
    expect(text).toContain('tempo 100')
    expect(text.split('\n').filter((l) => /^(left|right) /.test(l))).toHaveLength(
      canon.notes.length
    )
    expect(text.length).toBeLessThan(MAX_COMPACT_CHARS)
  })

  it('accepts the hand-made melody and builds a valid song from it', () => {
    const r = checkSimplified(melody, canon, 'melody')
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const song = buildLevelSong(canon, r.notes, 'melody', NEW_ID)
    expect(validateSong(song).ok).toBe(true)
    expect(song.notes.map((n) => n.pitch)).toEqual([78, 76, 74, 73, 71, 69, 71, 73])
    expect(song.notes[0].start).toBe(16)
    expect(song.level).toBe('melody')
    expect(song.groupId).toBe(canon.id)
  })

  it('accepts the melody with a bass and builds a valid song from it', () => {
    const r = checkSimplified(withBass, canon, 'melody-bass')
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const song = buildLevelSong(canon, r.notes, 'melody-bass', NEW_ID)
    expect(validateSong(song).ok).toBe(true)
    expect(song.notes.filter((n) => n.hand === 'left')).toHaveLength(8)
  })

  it('refuses the bass answer as a melody-only answer', () => {
    expect(checkSimplified(withBass, canon, 'melody').ok).toBe(false)
  })

  it('refuses a made-up tune', () => {
    const invented = {
      level: 'melody',
      notes: melody.notes.map((n) => ({
        ...n,
        pitch: n.pitch.replace(/^[A-G]#?/, 'F')
      }))
    }
    // Every note becomes F natural (F natural is not in the Canon opening at all).
    const r = checkSimplified(invented, canon, 'melody')
    expect(r.ok).toBe(false)
  })

  it('has a schema the Canon answer fits (required keys present on every note)', () => {
    const keys = SIMPLIFY_SCHEMA.properties.notes.items.required
    for (const n of melody.notes) for (const k of keys) expect(n).toHaveProperty(k)
  })

  it('knows the sample has only the full level', () => {
    expect(levelsMissing([canon])).toEqual(['melody', 'melody-bass'])
  })
})
