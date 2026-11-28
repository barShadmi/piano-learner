import { describe, expect, it } from 'vitest'
import {
  LINE_READING_SCHEMA,
  assembleSong,
  assembleSongWithSpans,
  checkLineReading,
  pitchNameToMidi,
  type LineReading,
  type ReadItem,
  type ReadMeasure,
  type ReadStaff
} from './scanResult'
import { validateSong } from './song'

const META = { id: 'scan-1', title: 'Test piece', fileName: 'scan.pdf' }

function item(
  kind: ReadItem['kind'],
  pitches: string[] | undefined,
  start: number,
  duration: number,
  extra: Partial<ReadItem> = {}
): ReadItem {
  return { kind, ...(pitches ? { pitches } : {}), start, duration, ...extra }
}

function note(pitch: string, start: number, duration: number, extra: Partial<ReadItem> = {}) {
  return item('note', [pitch], start, duration, extra)
}

function measure(number: number, items: ReadItem[], voice = 1): ReadMeasure {
  return { number, voices: [{ voice, items }] }
}

function staff(name: 'treble' | 'bass', measures: ReadMeasure[]): ReadStaff {
  return { staff: name, measures }
}

function line(overrides: Partial<LineReading> & { staves: ReadStaff[] }): LineReading {
  const count = Math.max(0, ...overrides.staves.map((s) => s.measures.length))
  return {
    clef: { treble: 'treble', bass: 'bass' },
    keyFifths: 0,
    startMeasure: 1,
    measureCount: count,
    ...overrides
  }
}

function assembled(readings: LineReading[]) {
  const song = assembleSong(readings, META)
  const result = validateSong(song)
  expect(result.ok ? [] : result.errors).toEqual([])
  return song
}

describe('pitchNameToMidi', () => {
  it('reads natural notes with the octave', () => {
    expect(pitchNameToMidi('C4')).toBe(60)
    expect(pitchNameToMidi('A0')).toBe(21)
    expect(pitchNameToMidi('C8')).toBe(108)
    expect(pitchNameToMidi('A4')).toBe(69)
  })

  it('reads sharps and flats', () => {
    expect(pitchNameToMidi('C#4')).toBe(61)
    expect(pitchNameToMidi('Db4')).toBe(61)
    expect(pitchNameToMidi('Cb4')).toBe(59)
    expect(pitchNameToMidi('B#3')).toBe(60)
  })

  it('reads double sharps, double flats and naturals', () => {
    expect(pitchNameToMidi('F##4')).toBe(67)
    expect(pitchNameToMidi('Fx4')).toBe(67)
    expect(pitchNameToMidi('Ebb4')).toBe(62)
    expect(pitchNameToMidi('Cn4')).toBe(60)
    expect(pitchNameToMidi('C♮4')).toBe(60)
  })

  it('refuses names outside the piano (21..108)', () => {
    expect(pitchNameToMidi('G#0')).toBeUndefined()
    expect(pitchNameToMidi('C#8')).toBeUndefined()
    expect(pitchNameToMidi('C-1')).toBeUndefined()
  })

  it('refuses names that are not notes', () => {
    expect(pitchNameToMidi('H4')).toBeUndefined()
    expect(pitchNameToMidi('C')).toBeUndefined()
    expect(pitchNameToMidi('')).toBeUndefined()
    expect(pitchNameToMidi('c4')).toBeUndefined()
    expect(pitchNameToMidi('C#')).toBeUndefined()
  })
})

describe('assembleSong', () => {
  it('builds a valid song from one line with both hands', () => {
    const song = assembled([
      line({
        timeSignature: { beats: 4, beatUnit: 4 },
        tempo: 90,
        staves: [
          staff('treble', [
            measure(1, [note('C4', 0, 1), note('D4', 1, 1), note('E4', 2, 1), note('F4', 3, 1)])
          ]),
          staff('bass', [measure(1, [note('C3', 0, 4)])])
        ]
      })
    ])
    expect(song.formatVersion).toBe(1)
    expect(song.id).toBe('scan-1')
    expect(song.title).toBe('Test piece')
    expect(song.source).toEqual({ kind: 'sheet', fileName: 'scan.pdf' })
    expect(song.measures).toEqual([
      { index: 0, start: 0, timeSignature: { beats: 4, beatUnit: 4 } }
    ])
    expect(song.tempos).toEqual([{ start: 0, bpm: 90 }])
    expect(song.notes).toHaveLength(5)
    const right = song.notes.filter((n) => n.hand === 'right')
    const left = song.notes.filter((n) => n.hand === 'left')
    expect(right.map((n) => n.pitch)).toEqual([60, 62, 64, 65])
    expect(right.map((n) => n.start)).toEqual([0, 1, 2, 3])
    expect(left).toHaveLength(1)
    expect(left[0]).toMatchObject({ pitch: 48, start: 0, duration: 4 })
  })

  it('writes a chord as several notes that start together', () => {
    const song = assembled([
      line({
        staves: [staff('treble', [measure(1, [item('chord', ['C4', 'E4', 'G4'], 0, 2)])])]
      })
    ])
    expect(song.notes.map((n) => [n.pitch, n.start, n.duration])).toEqual([
      [60, 0, 2],
      [64, 0, 2],
      [67, 0, 2]
    ])
  })

  it('leaves rests out of the notes', () => {
    const song = assembled([
      line({
        staves: [staff('treble', [measure(1, [item('rest', undefined, 0, 2), note('C4', 2, 2)])])]
      })
    ])
    expect(song.notes.map((n) => [n.pitch, n.start])).toEqual([[60, 2]])
  })

  it('merges a tie across a bar line into one longer note', () => {
    const song = assembled([
      line({
        staves: [
          staff('treble', [
            measure(1, [note('C4', 3, 1, { tieToNext: true })]),
            measure(2, [note('C4', 0, 2)])
          ])
        ]
      })
    ])
    expect(song.notes).toHaveLength(1)
    expect(song.notes[0]).toMatchObject({ pitch: 60, start: 3, duration: 3 })
  })

  it('merges a tie across a line break', () => {
    const song = assembled([
      line({
        staves: [staff('treble', [measure(1, [note('C4', 3, 1, { tieToNext: true })])])]
      }),
      line({
        startMeasure: 2,
        staves: [staff('treble', [measure(2, [note('C4', 0, 1), note('D4', 1, 3)])])]
      })
    ])
    expect(song.measures).toHaveLength(2)
    const c = song.notes.filter((n) => n.pitch === 60)
    expect(c).toHaveLength(1)
    expect(c[0]).toMatchObject({ start: 3, duration: 2 })
    expect(song.notes.find((n) => n.pitch === 62)).toMatchObject({
      start: 5,
      duration: 3
    })
  })

  it('does not merge a tie when the next note is a different pitch', () => {
    const song = assembled([
      line({
        staves: [
          staff('treble', [
            measure(1, [note('C4', 3, 1, { tieToNext: true })]),
            measure(2, [note('D4', 0, 1)])
          ])
        ]
      })
    ])
    expect(song.notes).toHaveLength(2)
    expect(song.notes[0]).toMatchObject({ pitch: 60, duration: 1 })
  })

  it('keeps dotted and triplet lengths', () => {
    const third = 1 / 3
    const song = assembled([
      line({
        staves: [
          staff('treble', [
            measure(1, [
              note('C4', 0, 1.5),
              note('D4', 1.5, 0.5),
              note('E4', 2, third),
              note('F4', 2 + third, third),
              note('G4', 2 + 2 * third, third),
              note('A4', 3, 1)
            ])
          ])
        ]
      })
    ])
    const byPitch = (p: number) => song.notes.find((n) => n.pitch === p)!
    expect(byPitch(60).duration).toBe(1.5)
    expect(byPitch(64).duration).toBeCloseTo(third, 5)
    expect(byPitch(65).start).toBeCloseTo(2 + third, 5)
    expect(byPitch(67).start).toBeCloseTo(2 + 2 * third, 5)
  })

  it('puts a pickup bar before the first full bar with its notes at the end', () => {
    const song = assembled([
      line({
        startsMidMeasure: true,
        startMeasure: 0,
        staves: [staff('treble', [measure(0, [note('G4', 0, 1)]), measure(1, [note('C5', 0, 4)])])]
      })
    ])
    expect(song.measures.map((m) => m.start)).toEqual([0, 4])
    expect(song.notes.map((n) => [n.pitch, n.start])).toEqual([
      [67, 3],
      [72, 4]
    ])
  })

  it('reads two voices in one staff as notes in the same hand', () => {
    const song = assembled([
      line({
        staves: [
          staff('treble', [
            {
              number: 1,
              voices: [
                { voice: 1, items: [note('E5', 0, 2), note('D5', 2, 2)] },
                { voice: 2, items: [note('C4', 0, 4)] }
              ]
            }
          ])
        ]
      })
    ])
    expect(song.notes).toHaveLength(3)
    expect(song.notes.every((n) => n.hand === 'right')).toBe(true)
    expect(song.notes.map((n) => [n.pitch, n.start]).sort()).toEqual([
      [60, 0],
      [74, 2],
      [76, 0]
    ])
  })

  it('keeps the first key signature for the song and the written pitches', () => {
    const song = assembled([
      line({
        keyFifths: 0,
        staves: [staff('treble', [measure(1, [note('F#4', 0, 4)])])]
      }),
      line({
        keyFifths: 2,
        startMeasure: 2,
        staves: [staff('treble', [measure(2, [note('F#4', 0, 4)])])]
      })
    ])
    expect(song.keyFifths).toBe(0)
    expect(song.notes.map((n) => n.pitch)).toEqual([66, 66])
  })

  it('gives unsure notes a confidence of 0.4 and the others 1', () => {
    const song = assembled([
      line({
        staves: [
          staff('treble', [
            measure(1, [note('C4', 0, 2), note('D4', 2, 2, { unsure: 'blurred head' })])
          ])
        ]
      })
    ])
    expect(song.notes.find((n) => n.pitch === 60)?.confidence).toBe(1)
    expect(song.notes.find((n) => n.pitch === 62)?.confidence).toBe(0.4)
  })

  it('turns finger numbers into printed fingerings', () => {
    const song = assembled([
      line({
        staves: [
          staff('treble', [
            measure(1, [
              note('C4', 0, 2, { finger: [1] }),
              item('chord', ['E4', 'G4'], 2, 2, { finger: [3, 5] })
            ])
          ])
        ]
      })
    ])
    const find = (p: number) => song.notes.find((n) => n.pitch === p)!
    expect(find(60)).toMatchObject({ finger: 1, fingerSource: 'printed' })
    expect(find(64)).toMatchObject({ finger: 3, fingerSource: 'printed' })
    expect(find(67)).toMatchObject({ finger: 5, fingerSource: 'printed' })
    const plain = assembled([line({ staves: [staff('treble', [measure(1, [note('C4', 0, 4)])])] })])
    expect(plain.notes[0].finger).toBeUndefined()
    expect(plain.notes[0].fingerSource).toBeUndefined()
  })

  it('uses 4/4 when no line gives a time signature', () => {
    const song = assembled([
      line({
        staves: [staff('treble', [measure(1, [note('C4', 0, 4)]), measure(2, [note('D4', 0, 4)])])]
      })
    ])
    expect(song.measures.map((m) => m.timeSignature)).toEqual([
      { beats: 4, beatUnit: 4 },
      { beats: 4, beatUnit: 4 }
    ])
    expect(song.measures[1].start).toBe(4)
  })

  it('lets a later line inherit the time signature of the line before', () => {
    const song = assembled([
      line({
        timeSignature: { beats: 3, beatUnit: 4 },
        staves: [staff('treble', [measure(1, [note('C4', 0, 3)])])]
      }),
      line({
        startMeasure: 2,
        staves: [staff('treble', [measure(2, [note('D4', 0, 3)])])]
      })
    ])
    expect(song.measures.map((m) => [m.start, m.timeSignature])).toEqual([
      [0, { beats: 3, beatUnit: 4 }],
      [3, { beats: 3, beatUnit: 4 }]
    ])
  })

  it('follows a time signature change on a later line', () => {
    const song = assembled([
      line({ staves: [staff('treble', [measure(1, [note('C4', 0, 4)])])] }),
      line({
        startMeasure: 2,
        timeSignature: { beats: 6, beatUnit: 8 },
        staves: [staff('treble', [measure(2, [note('D4', 0, 3)]), measure(3, [note('E4', 0, 3)])])]
      })
    ])
    expect(song.measures.map((m) => m.start)).toEqual([0, 4, 7])
    expect(song.measures[2].timeSignature).toEqual({ beats: 6, beatUnit: 8 })
  })

  it('records tempo changes at the start of the line that gives them', () => {
    const song = assembled([
      line({
        tempo: 80,
        staves: [staff('treble', [measure(1, [note('C4', 0, 4)])])]
      }),
      line({
        startMeasure: 2,
        staves: [staff('treble', [measure(2, [note('D4', 0, 4)])])]
      }),
      line({
        startMeasure: 3,
        tempo: 120,
        staves: [staff('treble', [measure(3, [note('E4', 0, 4)])])]
      })
    ])
    expect(song.tempos).toEqual([
      { start: 0, bpm: 80 },
      { start: 8, bpm: 120 }
    ])
  })

  it('uses a default tempo when none is read', () => {
    const song = assembled([line({ staves: [staff('treble', [measure(1, [note('C4', 0, 4)])])] })])
    expect(song.tempos).toEqual([{ start: 0, bpm: 100 }])
  })

  it('joins a bar that is cut by a line break', () => {
    const song = assembled([
      line({
        endsMidMeasure: true,
        staves: [staff('treble', [measure(1, [note('C4', 0, 4)]), measure(2, [note('D4', 0, 2)])])]
      }),
      line({
        startMeasure: 2,
        startsMidMeasure: true,
        staves: [staff('treble', [measure(2, [note('E4', 0, 2)]), measure(3, [note('F4', 0, 4)])])]
      })
    ])
    expect(song.measures.map((m) => m.start)).toEqual([0, 4, 8])
    expect(song.notes.map((n) => [n.pitch, n.start, n.duration])).toEqual([
      [60, 0, 4],
      [62, 4, 2],
      [64, 6, 2],
      [65, 8, 4]
    ])
  })

  it('adds bars when a note runs past the last bar', () => {
    const song = assembled([line({ staves: [staff('treble', [measure(1, [note('C4', 5, 1)])])] })])
    expect(song.measures).toHaveLength(2)
  })

  it('drops notes that are outside the piano or have no length', () => {
    const song = assembled([
      line({
        staves: [
          staff('treble', [measure(1, [note('C9', 0, 1), note('D4', 1, 0), note('E4', 2, 2)])])
        ]
      })
    ])
    expect(song.notes.map((n) => n.pitch)).toEqual([64])
  })

  it('gives a valid empty song for no readings or an empty reading', () => {
    const none = assembled([])
    expect(none.notes).toEqual([])
    expect(none.measures).toHaveLength(1)
    expect(none.tempos).toEqual([{ start: 0, bpm: 100 }])
    const empty = assembled([line({ staves: [] })])
    expect(empty.notes).toEqual([])
    expect(empty.measures).toHaveLength(1)
  })

  it('gives stable ids in time order', () => {
    const readings = [
      line({
        staves: [
          staff('treble', [measure(1, [note('E4', 1, 1), note('C4', 0, 1)])]),
          staff('bass', [measure(1, [note('C3', 0, 4)])])
        ]
      })
    ]
    const a = assembleSong(readings, META)
    const b = assembleSong(readings, META)
    expect(b).toEqual(a)
    expect(a.notes.map((n) => n.id)).toEqual(['n1', 'n2', 'n3'])
    expect(a.notes.map((n) => n.pitch)).toEqual([48, 60, 64])
  })
})

describe('assembleSong limits, unisons and pickup tempo', () => {
  it('gives a valid song for huge or far away values', () => {
    const song = assembled([
      line({
        staves: [
          staff('treble', [
            measure(1, [
              note('C4', 0, 1e303),
              note('D4', 1e6, 1),
              note('E4', Infinity, 1),
              note('F4', 0, Infinity),
              note('G4', 2, 1)
            ])
          ])
        ]
      })
    ])
    expect(song.measures.length).toBeLessThan(100)
    expect(song.notes.map((n) => n.pitch)).toEqual([67])
    expect(song.notes.every((n) => Number.isFinite(n.start + n.duration))).toBe(true)
  })

  it('merges the same note written in two voices into one', () => {
    const song = assembled([
      line({
        staves: [
          staff('treble', [
            {
              number: 1,
              voices: [
                { voice: 1, items: [note('C5', 0, 2, { finger: [3] })] },
                { voice: 2, items: [note('C5', 0, 1, { unsure: 'shared head' })] }
              ]
            }
          ])
        ]
      })
    ])
    expect(song.notes).toHaveLength(1)
    expect(song.notes[0]).toMatchObject({ pitch: 72, start: 0, duration: 2, confidence: 0.4 })
    expect(song.notes[0].finger).toBe(3)
  })

  it('keeps a finger from the shorter copy of a shared note', () => {
    const song = assembled([
      line({
        staves: [
          staff('treble', [
            {
              number: 1,
              voices: [
                { voice: 1, items: [note('C5', 0, 1)] },
                { voice: 2, items: [note('C5', 0, 2, { finger: [2] })] }
              ]
            }
          ])
        ]
      })
    ])
    expect(song.notes).toHaveLength(1)
    expect(song.notes[0]).toMatchObject({ duration: 2, finger: 2, fingerSource: 'printed' })
  })

  it('keeps the same pitch in two hands as two notes', () => {
    const song = assembled([
      line({
        staves: [
          staff('treble', [measure(1, [note('C4', 0, 1)])]),
          staff('bass', [measure(1, [note('C4', 0, 1)])])
        ]
      })
    ])
    expect(song.notes).toHaveLength(2)
  })

  it('starts the tempo of a pickup first line at beat 0', () => {
    const song = assembled([
      line({
        tempo: 80,
        startsMidMeasure: true,
        staves: [staff('treble', [measure(0, [note('G4', 0, 1)]), measure(1, [note('C5', 0, 4)])])]
      })
    ])
    expect(song.tempos).toEqual([{ start: 0, bpm: 80 }])
  })
})

describe('checkLineReading', () => {
  const good = (): LineReading =>
    line({
      timeSignature: { beats: 4, beatUnit: 4 },
      tempo: 100,
      staves: [
        staff('treble', [
          measure(1, [note('C4', 0, 1, { finger: [1] }), item('rest', undefined, 1, 3)])
        ]),
        staff('bass', [measure(1, [item('chord', ['C3', 'G3'], 0, 4, { unsure: 'smudge' })])])
      ]
    })

  const reasons = (value: unknown): string[] => {
    const r = checkLineReading(value)
    return r.ok ? [] : r.errors
  }

  it('accepts a good reading and gives it back', () => {
    const r = checkLineReading(good())
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.reading.staves).toHaveLength(2)
  })

  it('accepts an empty reading', () => {
    expect(checkLineReading(line({ staves: [] })).ok).toBe(true)
  })

  it('refuses a value that is not an object', () => {
    expect(reasons('hello')).not.toEqual([])
    expect(reasons(null)).not.toEqual([])
  })

  it('names a missing field in plain words', () => {
    const bad = good() as unknown as Record<string, unknown>
    delete bad.staves
    expect(reasons(bad).join(' ')).toMatch(/staves/)
  })

  it('refuses a pitch name that is not a note', () => {
    const bad = good()
    bad.staves[0].measures[0].voices[0].items[0].pitches = ['H9']
    expect(reasons(bad).join(' ')).toMatch(/H9/)
  })

  it('refuses a note with two pitches', () => {
    const bad = good()
    bad.staves[0].measures[0].voices[0].items[0].pitches = ['C4', 'E4']
    expect(reasons(bad)).not.toEqual([])
  })

  it('refuses a rest that has pitches', () => {
    const bad = good()
    bad.staves[0].measures[0].voices[0].items[1].pitches = ['C4']
    expect(reasons(bad)).not.toEqual([])
  })

  it('refuses a length of zero or less', () => {
    const bad = good()
    bad.staves[0].measures[0].voices[0].items[0].duration = 0
    expect(reasons(bad).join(' ')).toMatch(/duration/)
  })

  it('refuses a negative start', () => {
    const bad = good()
    bad.staves[0].measures[0].voices[0].items[0].start = -1
    expect(reasons(bad).join(' ')).toMatch(/start/)
  })

  it('refuses a finger that is not 1 to 5', () => {
    const bad = good()
    bad.staves[0].measures[0].voices[0].items[0].finger = [6] as never
    expect(reasons(bad).join(' ')).toMatch(/finger/)
  })

  it('refuses an unknown staff name', () => {
    const bad = good()
    ;(bad.staves[1] as unknown as { staff: string }).staff = 'middle'
    expect(reasons(bad).join(' ')).toMatch(/staff/)
  })

  it('refuses a measure count that does not match the staves', () => {
    const bad = good()
    bad.measureCount = 3
    expect(reasons(bad).join(' ')).toMatch(/measureCount/)
  })

  it('refuses a key outside -7..7 and a time signature that cannot exist', () => {
    const bad = good()
    bad.keyFifths = 9
    bad.timeSignature = { beats: 4, beatUnit: 3 as never }
    const text = reasons(bad).join(' ')
    expect(text).toMatch(/keyFifths/)
    expect(text).toMatch(/beatUnit/)
  })

  it('refuses huge or far away starts and lengths', () => {
    const far = good()
    far.staves[0].measures[0].voices[0].items[0].start = 1e6
    expect(reasons(far).join(' ')).toMatch(/start/)
    const long = good()
    long.staves[0].measures[0].voices[0].items[0].duration = 1e303
    expect(reasons(long).join(' ')).toMatch(/duration/)
    const inf = good()
    inf.staves[0].measures[0].voices[0].items[0].duration = Infinity
    expect(reasons(inf).join(' ')).toMatch(/duration/)
  })

  it('refuses a huge measure count and a huge time signature', () => {
    const bad = good()
    bad.measureCount = 1e9
    bad.timeSignature = { beats: 1e9, beatUnit: 4 }
    const text = reasons(bad).join(' ')
    expect(text).toMatch(/measureCount/)
    expect(text).toMatch(/timeSignature\.beats/)
  })

  it('cuts a long pitch text in the reason to 20 characters', () => {
    const bad = good()
    bad.staves[0].measures[0].voices[0].items[0].pitches = ['X'.repeat(500)]
    const text = reasons(bad).join(' ')
    expect(text).toMatch(/X{20}/)
    expect(text).not.toMatch(/X{21}/)
  })

  it('lists every problem, not just the first', () => {
    const bad = good()
    bad.keyFifths = 9
    bad.staves[0].measures[0].voices[0].items[0].duration = 0
    expect(reasons(bad).length).toBeGreaterThanOrEqual(2)
  })
})

describe('LINE_READING_SCHEMA', () => {
  it('is a plain JSON object schema that needs the staves', () => {
    const schema = JSON.parse(JSON.stringify(LINE_READING_SCHEMA)) as Record<string, unknown>
    expect(schema.type).toBe('object')
    expect(schema.required).toEqual(expect.arrayContaining(['clef', 'keyFifths', 'staves']))
  })
})

describe('assembleSongWithSpans', () => {
  const treble = (...ms: ReadMeasure[]) => staff('treble', ms)

  it('gives the same song as assembleSong', () => {
    const readings = [
      line({ staves: [treble(measure(1, [note('C4', 0, 4)]), measure(2, [note('D4', 0, 4)]))] })
    ]
    expect(assembleSongWithSpans(readings, META).song).toEqual(assembleSong(readings, META))
  })

  it('gives each line its beats and bars', () => {
    const readings = [
      line({ staves: [treble(measure(1, [note('C4', 0, 4)]), measure(2, [note('D4', 0, 4)]))] }),
      line({ startMeasure: 3, staves: [treble(measure(3, [note('E4', 0, 4)]))] })
    ]
    expect(assembleSongWithSpans(readings, META).spans).toEqual([
      { startBeat: 0, endBeat: 8, firstMeasure: 0, lastMeasure: 1 },
      { startBeat: 8, endBeat: 12, firstMeasure: 2, lastMeasure: 2 }
    ])
  })

  it('puts a bar cut by a line break in both lines', () => {
    const readings = [
      line({
        endsMidMeasure: true,
        staves: [treble(measure(1, [note('C4', 0, 4)]), measure(2, [note('D4', 0, 2)]))]
      }),
      line({
        startMeasure: 2,
        startsMidMeasure: true,
        staves: [treble(measure(2, [note('E4', 0, 2)]), measure(3, [note('F4', 0, 4)]))]
      })
    ]
    const { song, spans } = assembleSongWithSpans(readings, META)
    expect(song.measures).toHaveLength(3)
    expect(spans[0]).toEqual({ startBeat: 0, endBeat: 8, firstMeasure: 0, lastMeasure: 1 })
    expect(spans[1]).toEqual({ startBeat: 4, endBeat: 12, firstMeasure: 1, lastMeasure: 2 })
  })

  it('gives undefined for a reading with no bars and keeps the list in step', () => {
    const readings = [
      line({ staves: [], measureCount: 0 }),
      line({ staves: [treble(measure(1, [note('C4', 0, 4)]))] })
    ]
    const { spans } = assembleSongWithSpans(readings, META)
    expect(spans).toHaveLength(2)
    expect(spans[0]).toBeUndefined()
    expect(spans[1]).toEqual({ startBeat: 0, endBeat: 4, firstMeasure: 0, lastMeasure: 0 })
  })
})
