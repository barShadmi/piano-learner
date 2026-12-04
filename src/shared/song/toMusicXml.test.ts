import { XMLValidator } from 'fast-xml-parser'
import { describe, expect, it } from 'vitest'
import { songToMusicXml } from './toMusicXml'
import type { Measure, Note, Song, TimeSignature } from './types'

// ---------- helpers ----------

const FOUR_FOUR: TimeSignature = { beats: 4, beatUnit: 4 }

function bars(count: number, ts: TimeSignature = FOUR_FOUR): Measure[] {
  const length = (ts.beats * 4) / ts.beatUnit
  return Array.from({ length: count }, (_, i) => ({ index: i, start: i * length, timeSignature: ts }))
}

function note(pitch: number, start: number, duration: number, extra: Partial<Note> = {}): Note {
  return { id: `n-${pitch}-${start}`, pitch, start, duration, hand: 'right', ...extra }
}

function makeSong(notes: Note[], extra: Partial<Song> = {}): Song {
  return {
    formatVersion: 1,
    id: 'test',
    title: 'Test',
    keyFifths: 0,
    measures: bars(2),
    tempos: [{ start: 0, bpm: 100 }],
    notes,
    source: { kind: 'musicxml', fileName: 'test.musicxml' },
    ...extra
  }
}

interface X {
  measure: number
  rest: boolean
  measureRest: boolean
  chord: boolean
  name?: string
  duration: number
  voice: number
  staff: number
  type?: string
  dots: number
  ties: string[]
  finger?: string
}

/** Reads the flat, predictable output of songToMusicXml back into simple records. */
function entries(xml: string): X[] {
  const out: X[] = []
  for (const mm of xml.matchAll(/<measure number="(\d+)"[^>]*>([\s\S]*?)<\/measure>/g)) {
    for (const nm of mm[2].matchAll(/<note>([\s\S]*?)<\/note>/g)) {
      const b = nm[1]
      const get = (tag: string): string | undefined => new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(b)?.[1]
      const alter = Number(get('alter') ?? 0)
      const step = get('step')
      out.push({
        measure: Number(mm[1]),
        rest: /<rest[ />]/.test(b),
        measureRest: /<rest measure="yes"\/>/.test(b),
        chord: b.includes('<chord/>'),
        name: step === undefined ? undefined : `${step}${alter === 1 ? '#' : alter === -1 ? 'b' : ''}${get('octave')}`,
        duration: Number(get('duration')),
        voice: Number(get('voice')),
        staff: Number(get('staff')),
        type: get('type'),
        dots: (b.match(/<dot\/>/g) ?? []).length,
        ties: [...b.matchAll(/<tie type="(\w+)"\/>/g)].map((t) => t[1]),
        finger: get('fingering')
      })
    }
  }
  return out
}

/** Walks each bar like a reader would (notes, forward, backup) and returns where the cursor ends. */
function barEnds(xml: string): number[] {
  const ends: number[] = []
  for (const mm of xml.matchAll(/<measure number="\d+"[^>]*>([\s\S]*?)<\/measure>/g)) {
    let cursor = 0
    for (const item of mm[1].matchAll(/<(note|forward|backup)>([\s\S]*?)<\/\1>/g)) {
      const d = Number(/<duration>(\d+)<\/duration>/.exec(item[2])![1])
      if (item[1] === 'note') {
        if (!item[2].includes('<chord/>')) cursor += d
      } else cursor += item[1] === 'forward' ? d : -d
    }
    ends.push(cursor)
  }
  return ends
}

const notesOnly = (xml: string): X[] => entries(xml).filter((e) => !e.rest)
const restsOnly = (xml: string): X[] => entries(xml).filter((e) => e.rest)

function run(song: Song) {
  const result = songToMusicXml(song)
  expect(XMLValidator.validate(result.xml)).toBe(true)
  return result
}

// ---------- tests ----------

describe('songToMusicXml: document shape', () => {
  it('writes a two-staff piano part with 48 divisions, clefs, key and time', () => {
    const { xml } = run(makeSong([note(60, 0, 1)], { keyFifths: 2 }))
    expect(xml).toContain('<score-partwise')
    expect(xml).toContain('<divisions>48</divisions>')
    expect(xml).toContain('<staves>2</staves>')
    expect(xml).toContain('<clef number="1"><sign>G</sign><line>2</line></clef>')
    expect(xml).toContain('<clef number="2"><sign>F</sign><line>4</line></clef>')
    expect(xml).toContain('<fifths>2</fifths>')
    expect(xml).toContain('<beats>4</beats><beat-type>4</beat-type>')
    expect(xml.match(/<measure /g)).toHaveLength(2)
  })

  it('writes title and composer, escaping text and dropping characters XML forbids', () => {
    const { xml } = run(makeSong([note(60, 0, 1)], { title: 'Fish & <Chips> "x" \'y\'\u0001', composer: 'A & B' }))
    expect(xml).toContain('<work-title>Fish &amp; &lt;Chips&gt; &quot;x&quot; &apos;y&apos;</work-title>')
    expect(xml).toContain('<creator type="composer">A &amp; B</creator>')
    expect(xml).not.toContain('\u0001')
  })

  it('leaves out the composer when there is none', () => {
    expect(run(makeSong([note(60, 0, 1)])).xml).not.toContain('<creator')
  })
})

describe('songToMusicXml: notes', () => {
  it('writes a single quarter note on staff 1, voice 1, then rests to the bar end', () => {
    const { xml, dropped } = run(makeSong([note(60, 0, 1)]))
    const n = notesOnly(xml)
    expect(n).toHaveLength(1)
    expect(n[0]).toMatchObject({ name: 'C4', duration: 48, voice: 1, staff: 1, type: 'quarter', dots: 0, measure: 1 })
    const rests = restsOnly(xml).filter((r) => r.measure === 1 && r.staff === 1)
    expect(rests.map((r) => r.duration)).toEqual([144])
    expect(rests[0]).toMatchObject({ type: 'half', dots: 1 })
    expect(dropped).toBe(0)
  })

  it('puts notes with the same start and length into one chord', () => {
    const { xml } = run(makeSong([note(60, 0, 1), note(64, 0, 1), note(67, 0, 1)]))
    const n = notesOnly(xml)
    expect(n.map((e) => e.chord)).toEqual([false, true, true])
    expect(n.map((e) => e.name)).toEqual(['C4', 'E4', 'G4'])
    expect(new Set(n.map((e) => e.voice))).toEqual(new Set([1]))
  })

  it('writes the left hand on staff 2 in voice 5', () => {
    const { xml } = run(makeSong([note(48, 0, 1, { hand: 'left' })]))
    expect(notesOnly(xml)[0]).toMatchObject({ name: 'C3', staff: 2, voice: 5 })
  })

  it('writes both hands, with a backup of one bar between the staves', () => {
    const { xml } = run(makeSong([note(72, 0, 4), note(48, 0, 4, { hand: 'left' })]))
    const first = xml.slice(xml.indexOf('<measure number="1"'), xml.indexOf('<measure number="2"'))
    expect(first).toContain('<backup><duration>192</duration></backup>')
    expect(notesOnly(xml).map((e) => [e.staff, e.voice])).toEqual([
      [1, 1],
      [2, 5]
    ])
  })

  it('splits a note that crosses a bar line and ties the pieces', () => {
    const { xml } = run(makeSong([note(60, 3, 2)]))
    const n = notesOnly(xml)
    expect(n.map((e) => [e.measure, e.duration])).toEqual([
      [1, 48],
      [2, 48]
    ])
    expect(n[0].ties).toEqual(['start'])
    expect(n[1].ties).toEqual(['stop'])
    expect(xml).toContain('<tied type="start"/>')
    expect(xml).toContain('<tied type="stop"/>')
  })

  it('writes dotted and double-dotted values as one note', () => {
    const dotted = notesOnly(run(makeSong([note(60, 0, 1.5)])).xml)
    expect(dotted).toHaveLength(1)
    expect(dotted[0]).toMatchObject({ duration: 72, type: 'quarter', dots: 1 })
    const double = notesOnly(run(makeSong([note(60, 0, 1.75)])).xml)
    expect(double).toHaveLength(1)
    expect(double[0]).toMatchObject({ duration: 84, type: 'quarter', dots: 2 })
  })

  it('splits a length that is not one note value into tied pieces', () => {
    const n = notesOnly(run(makeSong([note(60, 0, 2.5)])).xml)
    expect(n.map((e) => [e.type, e.duration])).toEqual([
      ['half', 96],
      ['eighth', 24]
    ])
    expect(n[0].ties).toEqual(['start'])
    expect(n[1].ties).toEqual(['stop'])
  })

  it('writes a one-third beat as one triplet eighth', () => {
    const { xml } = run(makeSong([note(60, 0, 1 / 3), note(62, 1 / 3, 1 / 3), note(64, 2 / 3, 1 / 3)]))
    const n = notesOnly(xml)
    expect(n.map((e) => [e.name, e.duration, e.type])).toEqual([
      ['C4', 16, 'eighth'],
      ['D4', 16, 'eighth'],
      ['E4', 16, 'eighth']
    ])
    expect(xml.match(/<time-modification><actual-notes>3<\/actual-notes><normal-notes>2<\/normal-notes><\/time-modification>/g)).toHaveLength(3)
  })

  it('marks a group of three triplet notes with a tuplet start and stop, so the sheet shows the bracket and the 3', () => {
    const { xml } = run(makeSong([note(60, 0, 1 / 3), note(62, 1 / 3, 1 / 3), note(64, 2 / 3, 1 / 3), note(65, 1, 1)]))
    expect(xml.match(/<tuplet type="start"\/>/g)).toHaveLength(1)
    expect(xml.match(/<tuplet type="stop"\/>/g)).toHaveLength(1)
    // Start is on the first of the three notes and stop on the third.
    const notes = xml.split('<note>').slice(1)
    expect(notes[0]).toContain('<tuplet type="start"/>')
    expect(notes[1]).not.toContain('<tuplet')
    expect(notes[2]).toContain('<tuplet type="stop"/>')
    expect(notes[3]).not.toContain('<tuplet')
  })

  it('does not bracket triplets across a beat line: the group of three starts on the beat', () => {
    // Triplet eighths at beats 2 2/3, 3, 3 1/3, 3 2/3. The first one belongs to the beat before (with the
    // triplet rest that fills the start of it), so no bracket reaches over the beat line at 3.
    const { xml } = run(makeSong([note(60, 8 / 3, 1 / 3), note(62, 3, 1 / 3), note(64, 10 / 3, 1 / 3), note(65, 11 / 3, 1 / 3)]))
    const notes = xml.split('<note>').slice(1)
    const at = (step: string): string => notes.find((n) => n.includes(`<step>${step}</step>`)) ?? ''
    expect(xml.match(/<tuplet type="start"\/>/g)).toHaveLength(2)
    expect(xml.match(/<tuplet type="stop"\/>/g)).toHaveLength(2)
    // C stops the group of beat 2 to 3; D starts the group of beat 3 to 4 and F stops it.
    expect(at('C')).toContain('<tuplet type="stop"/>')
    expect(at('D')).toContain('<tuplet type="start"/>')
    expect(at('E')).not.toContain('<tuplet')
    expect(at('F')).toContain('<tuplet type="stop"/>')
  })

  it('leaves a triplet that is off the beat unmarked when nothing completes its group', () => {
    // Triplet eighths at 1/3, 2/3, 1: they start off the beat line, so there is no complete group.
    const { xml } = run(makeSong([note(60, 1 / 3, 1 / 3), note(62, 2 / 3, 1 / 3), note(64, 1, 1 / 3)]))
    const notes = xml.split('<note>').slice(1)
    const at = (step: string): string => notes.find((n) => n.includes(`<step>${step}</step>`)) ?? ''
    expect(at('D')).not.toContain('<tuplet type="start"/>')
    expect(xml.match(/<tuplet type="start"\//g)?.length ?? 0).toBe(xml.match(/<tuplet type="stop"\//g)?.length ?? 0)
  })

  it('brackets a quarter-triplet rest together with the triplet eighth that completes the beat group', () => {
    const { xml } = run(makeSong([note(60, 2 / 3, 1 / 3)]))
    expect(xml.match(/<tuplet type="start"\/>/g)).toHaveLength(1)
    expect(xml.match(/<tuplet type="stop"\/>/g)).toHaveLength(1)
    const notes = xml.split('<note>').slice(1)
    expect(notes[0]).toContain('<rest/>')
    expect(notes[0]).toContain('<tuplet type="start"/>')
    expect(notes[1]).toContain('<step>C</step>')
    expect(notes[1]).toContain('<tuplet type="stop"/>')
  })

  it('brackets three triplet quarters only when they start on a two-beat line', () => {
    const aligned = run(makeSong([note(60, 0, 2 / 3), note(62, 2 / 3, 2 / 3), note(64, 4 / 3, 2 / 3)])).xml
    expect(aligned.match(/<tuplet type="start"\/>/g)).toHaveLength(1)
    const off = run(makeSong([note(60, 1, 2 / 3), note(62, 5 / 3, 2 / 3), note(64, 7 / 3, 2 / 3)])).xml
    expect(off).not.toContain('<tuplet')
  })

  it('does not mark a lone triplet note, because a bracket needs a start and a stop', () => {
    expect(run(makeSong([note(60, 0, 2 / 3)])).xml).not.toContain('<tuplet')
  })

  it('writes triplet sixteenths (8 ticks) and triplet quarters (32 ticks)', () => {
    const sixteenth = notesOnly(run(makeSong([note(60, 0, 1 / 6)])).xml)
    expect(sixteenth.map((e) => [e.duration, e.type])).toEqual([[8, '16th']])
    const quarter = notesOnly(run(makeSong([note(60, 0, 2 / 3)])).xml)
    expect(quarter.map((e) => [e.duration, e.type])).toEqual([[32, 'quarter']])
    expect(run(makeSong([note(60, 0, 2 / 3)])).xml).toContain('<time-modification>')
  })

  it('does not use a triplet for a plain value', () => {
    expect(run(makeSong([note(60, 0, 0.5)])).xml).not.toContain('<time-modification>')
  })

  it('rounds a note shorter than the smallest value up to a 64th and keeps the voice on time', () => {
    const { xml } = run(makeSong([note(60, 0, 0.0001)]))
    const n = notesOnly(xml)
    expect(n).toHaveLength(1)
    expect(n[0]).toMatchObject({ duration: 3, type: '64th' })
    expect(xml).toContain('<backup><duration>2</duration></backup>')
    expect(barEnds(xml)).toEqual([192, 192])
  })

  it('fills a gap that no note value fits with a rest and a forward', () => {
    const { xml } = run(makeSong([note(60, 4 / 48, 1)]))
    const first = restsOnly(xml).find((r) => r.measure === 1)!
    expect(first).toMatchObject({ duration: 3, type: '64th' })
    expect(xml).toContain('<forward><duration>1</duration><voice>1</voice><staff>1</staff></forward>')
    expect(barEnds(xml)).toEqual([192, 192])
  })

  it('never writes a type that disagrees with its duration, for odd starts and lengths', () => {
    let seed = 12345
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296
      return seed / 4294967296
    }
    for (let round = 0; round < 40; round++) {
      const notes: Note[] = []
      for (let i = 0; i < 25; i++) {
        notes.push(
          note(36 + Math.floor(rand() * 60), rand() * 7.9, rand() < 0.3 ? rand() * 0.2 : rand() * 3, {
            hand: rand() < 0.5 ? 'left' : 'right'
          })
        )
      }
      const { xml } = run(makeSong(notes))
      for (const m of xml.matchAll(/<note>([\s\S]*?)<\/note>/g)) {
        const type = /<type>(\w+)<\/type>/.exec(m[1])?.[1]
        if (type === undefined) continue
        const duration = Number(/<duration>(\d+)<\/duration>/.exec(m[1])![1])
        const dots = (m[1].match(/<dot\/>/g) ?? []).length
        const triplet = m[1].includes('<time-modification>')
        const base = { whole: 192, half: 96, quarter: 48, eighth: 24, '16th': 12, '32nd': 6, '64th': 3 }[type]!
        const expected = base * (2 - 2 ** -dots) * (triplet ? 2 / 3 : 1)
        expect(duration).toBe(expected)
        if (type === '64th') expect(duration).toBe(3)
      }
      expect(barEnds(xml).every((end) => end === 192)).toBe(true)
    }
  })

  it('writes the finger once, on the first piece of a tied note', () => {
    const { xml } = run(makeSong([note(60, 3, 2, { finger: 3 })]))
    expect(notesOnly(xml).map((e) => e.finger)).toEqual(['3', undefined])
    expect(xml).toContain('<technical><fingering>3</fingering></technical>')
  })
})

describe('songToMusicXml: voices, rests and the bar', () => {
  it('sends notes that overlap without matching to a second voice, with a backup', () => {
    const { xml, dropped } = run(makeSong([note(60, 0, 4), note(67, 1, 1)]))
    const n = notesOnly(xml)
    expect(n.find((e) => e.name === 'C4')!.voice).toBe(1)
    expect(n.find((e) => e.name === 'G4')!.voice).toBe(2)
    expect(xml).toContain('<backup>')
    expect(dropped).toBe(0)
  })

  it('reuses voice 1 when notes only follow each other', () => {
    const { xml } = run(makeSong([note(60, 0, 1), note(62, 1, 1), note(64, 2, 2)]))
    expect(new Set(notesOnly(xml).map((e) => e.voice))).toEqual(new Set([1]))
  })

  it('drops the shortest note when more than four overlap, and counts it', () => {
    const song = makeSong([
      note(60, 0, 4),
      note(62, 0, 3),
      note(64, 0, 2),
      note(65, 0, 1.5),
      note(67, 0, 1)
    ])
    const { xml, dropped } = run(song)
    expect(dropped).toBe(1)
    const n = notesOnly(xml)
    expect(n.some((e) => e.name === 'G4')).toBe(false)
    expect(Math.max(...n.map((e) => e.voice))).toBe(4)
  })

  it('uses left hand voices 5 to 8', () => {
    const left = (p: number, d: number) => note(p, 0, d, { hand: 'left' })
    const { xml } = run(makeSong([left(36, 4), left(40, 3), left(43, 2)]))
    expect(notesOnly(xml).map((e) => e.voice)).toEqual([5, 6, 7])
  })

  it('turns gaps into rests and an empty bar into one whole-bar rest', () => {
    const { xml } = run(makeSong([note(60, 2, 1)]))
    const bar1 = restsOnly(xml).filter((r) => r.measure === 1 && r.staff === 1)
    expect(bar1.map((r) => r.duration)).toEqual([96, 48])
    const bar2 = restsOnly(xml).filter((r) => r.measure === 2 && r.staff === 1)
    expect(bar2).toHaveLength(1)
    expect(bar2[0]).toMatchObject({ measureRest: true, duration: 192 })
  })

  it('fills every bar of every voice to the bar length', () => {
    const { xml } = run(makeSong([note(60, 0, 4), note(67, 1, 1), note(48, 1, 2, { hand: 'left' })]))
    for (const bar of [1, 2]) {
      const byVoice = new Map<number, number>()
      for (const e of entries(xml).filter((x) => x.measure === bar && !x.chord)) {
        byVoice.set(e.voice, (byVoice.get(e.voice) ?? 0) + e.duration)
      }
      for (const total of byVoice.values()) expect(total).toBe(192)
    }
  })

  it('writes an empty song as one bar of rests', () => {
    const { xml, onsets, dropped } = run(makeSong([], { measures: [] }))
    expect(xml.match(/<measure /g)).toHaveLength(1)
    expect(notesOnly(xml)).toHaveLength(0)
    expect(restsOnly(xml).every((r) => r.measureRest)).toBe(true)
    expect(onsets).toEqual([0])
    expect(dropped).toBe(0)
  })

  it('adds bars when notes run past the last bar', () => {
    const { xml } = run(makeSong([note(60, 9, 1)], { measures: bars(1) }))
    expect(xml.match(/<measure /g)).toHaveLength(3)
    expect(notesOnly(xml)[0].measure).toBe(3)
  })

  it('rests out a short last bar', () => {
    const { xml } = run(makeSong([note(60, 4, 1)]))
    const bar2 = entries(xml).filter((e) => e.measure === 2 && e.staff === 1)
    expect(bar2.reduce((sum, e) => sum + e.duration, 0)).toBe(192)
  })

  it('writes a short first bar as a pickup', () => {
    const measures: Measure[] = [
      { index: 0, start: 0, timeSignature: FOUR_FOUR },
      { index: 1, start: 1, timeSignature: FOUR_FOUR },
      { index: 2, start: 5, timeSignature: FOUR_FOUR }
    ]
    const { xml } = run(makeSong([note(60, 0, 1), note(62, 1, 4)], { measures }))
    expect(xml).toContain('<measure number="1" implicit="yes">')
    const bar1 = entries(xml).filter((e) => e.measure === 1 && e.staff === 1)
    expect(bar1.reduce((sum, e) => sum + e.duration, 0)).toBe(48)
    expect(notesOnly(xml).find((e) => e.name === 'D4')!.measure).toBe(2)
  })
})

describe('songToMusicXml: signatures and tempo', () => {
  it('spells black keys with sharps in a sharp key', () => {
    const n = notesOnly(run(makeSong([note(61, 0, 1), note(70, 1, 1)], { keyFifths: 2 })).xml)
    expect(n.map((e) => e.name)).toEqual(['C#4', 'A#4'])
  })

  it('spells black keys with flats in a flat key', () => {
    const { xml } = run(makeSong([note(61, 0, 1), note(70, 1, 1)], { keyFifths: -2 }))
    expect(xml).toContain('<fifths>-2</fifths>')
    expect(notesOnly(xml).map((e) => e.name)).toEqual(['Db4', 'Bb4'])
  })

  it('uses sharps in C major', () => {
    expect(notesOnly(run(makeSong([note(66, 0, 1)])).xml)[0].name).toBe('F#4')
  })

  it('writes 6/8 with bars of 144 and a dotted-quarter value', () => {
    const six8: TimeSignature = { beats: 6, beatUnit: 8 }
    const { xml } = run(makeSong([note(60, 0, 1.5)], { measures: bars(2, six8) }))
    expect(xml).toContain('<beats>6</beats><beat-type>8</beat-type>')
    const n = notesOnly(xml)
    expect(n[0]).toMatchObject({ duration: 72, type: 'quarter', dots: 1 })
    expect(restsOnly(xml).find((r) => r.measure === 2 && r.staff === 1)).toMatchObject({
      measureRest: true,
      duration: 144
    })
  })

  it('writes a new time signature where it changes', () => {
    const measures: Measure[] = [
      { index: 0, start: 0, timeSignature: FOUR_FOUR },
      { index: 1, start: 4, timeSignature: { beats: 3, beatUnit: 4 } },
      { index: 2, start: 7, timeSignature: { beats: 3, beatUnit: 4 } }
    ]
    const { xml } = run(makeSong([note(60, 4, 3)], { measures }))
    expect(xml.match(/<time>/g)).toHaveLength(2)
    expect(xml).toContain('<beats>3</beats><beat-type>4</beat-type>')
    expect(notesOnly(xml)[0]).toMatchObject({ measure: 2, duration: 144, type: 'half', dots: 1 })
  })

  it('writes tempo and tempo changes at their bars', () => {
    const song = makeSong([note(60, 0, 1)], {
      tempos: [
        { start: 0, bpm: 100 },
        { start: 4, bpm: 60 }
      ]
    })
    const { xml } = run(song)
    const bar1 = xml.slice(xml.indexOf('<measure number="1"'), xml.indexOf('<measure number="2"'))
    const bar2 = xml.slice(xml.indexOf('<measure number="2"'))
    expect(bar1).toContain('<per-minute>100</per-minute>')
    expect(bar1).toContain('<sound tempo="100"/>')
    expect(bar1).toContain('<beat-unit>quarter</beat-unit>')
    expect(bar2).toContain('<sound tempo="60"/>')
  })

  it('numbers the bars from a given first bar number, so a line of a song keeps the real bar numbers', () => {
    const { xml } = songToMusicXml(makeSong([note(60, 0, 1)]), { firstBarNumber: 5 })
    expect(xml).toContain('<measure number="5"')
    expect(xml).toContain('<measure number="6"')
    expect(xml).not.toContain('<measure number="1"')
  })

  it('leaves the tempo marks out when asked, and still writes the bars', () => {
    const song = makeSong([note(60, 0, 1)], {
      tempos: [
        { start: 0, bpm: 100 },
        { start: 4, bpm: 60 }
      ]
    })
    const { xml } = songToMusicXml(song, { hideTempo: true })
    expect(xml).not.toContain('<metronome>')
    expect(xml).not.toContain('<sound tempo')
    expect(xml.match(/<measure /g)).toHaveLength(2)
  })

  it('puts a tempo change inside a bar between the notes, splitting a note across it', () => {
    const song = makeSong([note(60, 0, 4)], {
      tempos: [
        { start: 0, bpm: 100 },
        { start: 2, bpm: 90 }
      ]
    })
    const { xml } = run(song)
    const n = notesOnly(xml)
    expect(n.map((e) => e.duration)).toEqual([96, 96])
    const at = xml.indexOf('<sound tempo="90"/>')
    const notes = [...xml.matchAll(/<note>/g)].map((m) => m.index!)
    expect(at).toBeGreaterThan(notes[0])
    expect(at).toBeLessThan(notes[1])
  })
})

describe('songToMusicXml: onsets', () => {
  it('lists every note and rest start once, ascending, in beats', () => {
    const { onsets } = run(makeSong([note(60, 1, 1)]))
    expect(onsets).toEqual([0, 1, 2, 4])
  })

  it('does not repeat a beat that starts in both hands', () => {
    const { onsets } = run(makeSong([note(72, 0, 1), note(48, 0, 1, { hand: 'left' }), note(74, 1, 3)]))
    expect(onsets).toEqual([0, 1, 4])
  })

  it('includes the start of each tied piece', () => {
    const { onsets } = run(makeSong([note(60, 3, 2)]))
    expect(onsets).toEqual([0, 3, 4, 5])
  })
})

describe('songToMusicXml: barStarts', () => {
  it('lists where each written bar starts, in beats, one per measure of the document', () => {
    const { barStarts, xml } = run(makeSong([note(60, 1, 1)]))
    expect(barStarts).toEqual([0, 4])
    expect([...xml.matchAll(/<measure number=/g)]).toHaveLength(barStarts.length)
  })
})

describe('songToMusicXml: flatPitches', () => {
  const song = makeSong([note(70, 0, 1), note(61, 1, 1)])
  it('spells only the listed pitches as flats in a key with no flats', () => {
    const { xml } = songToMusicXml(song, { flatPitches: new Set([70]) })
    expect(xml).toContain('<step>B</step><alter>-1</alter><octave>4</octave>')
    expect(xml).toContain('<step>C</step><alter>1</alter><octave>4</octave>')
  })
  it('changes nothing without the option', () => {
    const { xml } = songToMusicXml(song)
    expect(xml).toContain('<step>A</step><alter>1</alter><octave>4</octave>')
  })
})

describe('songToMusicXml: note spelling', () => {
  it('writes Bb after A in C major when the note says flat', () => {
    const song = makeSong([note(69, 0, 1), note(70, 1, 1, { spelling: 'flat' })])
    const { xml } = songToMusicXml(song)
    expect(xml).toContain('<step>B</step><alter>-1</alter><octave>4</octave>')
  })

  it('writes a sharp when the note says sharp, even in a flat key', () => {
    const song = makeSong([note(70, 0, 1, { spelling: 'sharp' })], { keyFifths: -2 })
    expect(songToMusicXml(song).xml).toContain('<step>A</step><alter>1</alter><octave>4</octave>')
  })

  it('uses the key signature when the note has no spelling', () => {
    const song = makeSong([note(70, 0, 1)], { keyFifths: -2 })
    expect(songToMusicXml(song).xml).toContain('<step>B</step><alter>-1</alter><octave>4</octave>')
  })
})
