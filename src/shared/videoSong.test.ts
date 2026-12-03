import { describe, expect, it } from 'vitest'
import { validateSong } from './song/validate'
import type { VideoNote } from './video'
import { songFromVideoNotes } from './videoSong'

const SOURCE = { kind: 'video' as const, fileName: 'tutorial.mp4' }
const OPTIONS = { title: 'Test tune', source: SOURCE }

interface Planned {
  pitch: number
  start: number // beats
  duration: number // beats
  hand: 'left' | 'right'
}

/** A small eight-bar tune: eighths and quarters on top, halves below, one chord. */
function tune(): Planned[] {
  const out: Planned[] = []
  const melody = [72, 74, 76, 77, 79, 77, 76, 74]
  for (let bar = 0; bar < 8; bar++) {
    const b = bar * 4
    const m = melody[bar]
    out.push({ pitch: m, start: b, duration: 1, hand: 'right' })
    out.push({ pitch: m + 2, start: b + 1, duration: 0.5, hand: 'right' })
    out.push({ pitch: m, start: b + 1.5, duration: 0.5, hand: 'right' })
    out.push({ pitch: m - 1, start: b + 2, duration: 1, hand: 'right' })
    out.push({ pitch: m, start: b + 3, duration: 1, hand: 'right' })
    out.push({ pitch: 48, start: b, duration: 2, hand: 'left' })
    out.push({ pitch: 55, start: b + 2, duration: 2, hand: 'left' })
  }
  for (const p of [60, 64, 67]) out.push({ pitch: p, start: 16, duration: 2, hand: 'right' })
  return out
}

/** A repeatable pseudo-random number in -1..1 so the tests do not flicker. */
function lcg(seed: number): () => number {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return (s / 4294967296) * 2 - 1
  }
}

/** What the video scan would give: seconds, jittered starts, ends a little short. */
function played(plan: Planned[], bpm: number, offsetS: number, jitterS = 0.025, shown = 0.9): VideoNote[] {
  const beat = 60 / bpm
  const rand = lcg(bpm)
  return plan.map((n) => {
    const startS = offsetS + n.start * beat + rand() * jitterS
    const endS = offsetS + (n.start + n.duration * shown) * beat + rand() * jitterS
    return { pitch: n.pitch, startS, endS, hand: n.hand }
  })
}

describe('songFromVideoNotes: tempo and bars', () => {
  it.each([60, 80, 100, 120])('finds %i bpm, 8 bars of 4/4 and the right notes', (bpm) => {
    const plan = tune()
    const result = songFromVideoNotes(played(plan, bpm, 2.3), OPTIONS)
    expect(result.bpm).toBe(bpm)
    expect(result.song.tempos).toEqual([{ start: 0, bpm }])
    // The chord runs into bar 5 but the tune ends at bar 8.
    expect(result.song.measures).toHaveLength(8)
    expect(result.song.measures[1]).toEqual({ index: 1, start: 4, timeSignature: { beats: 4, beatUnit: 4 } })
    expect(result.song.notes).toHaveLength(plan.length)
    for (const want of plan) {
      const got = result.song.notes.find(
        (n) => n.pitch === want.pitch && Math.abs(n.start - want.start) < 1e-9
      )
      expect(got, `pitch ${want.pitch} at beat ${want.start}`).toBeDefined()
      expect(got?.duration).toBeCloseTo(want.duration, 9)
      expect(got?.hand).toBe(want.hand)
    }
    expect(result.quality).toBeGreaterThan(0.5)
  })

  it('puts the first note at beat 0 whatever time the music starts in the video', () => {
    const result = songFromVideoNotes(played(tune(), 100, 7.77), OPTIONS)
    expect(Math.min(...result.song.notes.map((n) => n.start))).toBe(0)
  })

  it('accepts notes that are not sorted', () => {
    const notes = played(tune(), 80, 1).reverse()
    expect(songFromVideoNotes(notes, OPTIONS).bpm).toBe(80)
  })

  it('gives lower quality to notes that are not on any grid', () => {
    const rand = lcg(7)
    const messy: VideoNote[] = Array.from({ length: 40 }, (_, i) => {
      const startS = i * 0.5 + (rand() + 1) * 0.2
      return { pitch: 60, startS, endS: startS + 0.1, hand: 'right' }
    })
    const clean = songFromVideoNotes(played(tune(), 100, 1), OPTIONS)
    expect(songFromVideoNotes(messy, OPTIONS).quality).toBeLessThan(clean.quality)
  })
})

describe('songFromVideoNotes: little or no input', () => {
  it('makes a valid empty song from no notes', () => {
    const result = songFromVideoNotes([], OPTIONS)
    expect(result.song.notes).toEqual([])
    expect(result.song.measures).toHaveLength(1)
    expect(result.quality).toBe(0)
    expect(result.bpm).toBeGreaterThanOrEqual(50)
    expect(result.bpm).toBeLessThanOrEqual(140)
    expect(validateSong(result.song).ok).toBe(true)
  })

  it('makes a valid song from one note, starting at beat 0', () => {
    const result = songFromVideoNotes([{ pitch: 60, startS: 4.2, endS: 4.9, hand: 'left' }], OPTIONS)
    expect(result.song.notes).toHaveLength(1)
    expect(result.song.notes[0]).toMatchObject({ pitch: 60, start: 0, hand: 'left' })
    expect(result.song.notes[0].duration).toBeGreaterThan(0)
    expect(result.quality).toBeLessThan(0.5)
    expect(validateSong(result.song).ok).toBe(true)
  })

  it('ignores notes that cannot be real (no length, bad pitch, not a number)', () => {
    const result = songFromVideoNotes(
      [
        { pitch: 60, startS: 1, endS: 1, hand: 'right' },
        { pitch: 5, startS: 1, endS: 2, hand: 'right' },
        { pitch: 60, startS: Number.NaN, endS: 2, hand: 'right' },
        { pitch: 62, startS: 1, endS: 2, hand: 'right' }
      ],
      OPTIONS
    )
    expect(result.song.notes.map((n) => n.pitch)).toEqual([62])
  })
})

describe('songFromVideoNotes: hands, chords and overlaps', () => {
  it('keeps both hands', () => {
    const song = songFromVideoNotes(played(tune(), 100, 1), OPTIONS).song
    expect(song.notes.filter((n) => n.hand === 'left')).toHaveLength(16)
    expect(song.notes.filter((n) => n.hand === 'right')).toHaveLength(43)
  })

  it('keeps a chord together when its notes start a few milliseconds apart', () => {
    // Beats of 0.6 s. The chord notes start up to 40 ms apart, across a rounding edge.
    const notes: VideoNote[] = [
      { pitch: 60, startS: 1.0, endS: 1.5, hand: 'right' },
      { pitch: 64, startS: 1.02, endS: 1.5, hand: 'right' },
      { pitch: 67, startS: 1.04, endS: 1.5, hand: 'right' },
      { pitch: 62, startS: 1.6, endS: 2.1, hand: 'right' },
      { pitch: 60, startS: 2.2, endS: 2.7, hand: 'right' },
      { pitch: 55, startS: 2.8, endS: 3.3, hand: 'right' }
    ]
    const song = songFromVideoNotes(notes, OPTIONS).song
    const chord = song.notes.filter((n) => [60, 64, 67].includes(n.pitch) && n.start < 0.5)
    expect(chord).toHaveLength(3)
    expect(new Set(chord.map((n) => n.start)).size).toBe(1)
    expect(new Set(chord.map((n) => n.duration)).size).toBe(1)
  })

  it('never lets a note overlap the next note of the same pitch', () => {
    // Same key twice: the first note is still lit when the second starts.
    const base: VideoNote[] = [
      { pitch: 60, startS: 0, endS: 1.3, hand: 'right' },
      { pitch: 60, startS: 0.6, endS: 1.2, hand: 'right' },
      { pitch: 60, startS: 1.2, endS: 1.8, hand: 'left' },
      { pitch: 62, startS: 1.8, endS: 2.3, hand: 'right' },
      { pitch: 60, startS: 2.4, endS: 3.6, hand: 'right' }
    ]
    const song = songFromVideoNotes(base, OPTIONS).song
    const sixty = song.notes.filter((n) => n.pitch === 60).sort((a, b) => a.start - b.start)
    for (let i = 1; i < sixty.length; i++) {
      expect(sixty[i - 1].start + sixty[i - 1].duration).toBeLessThanOrEqual(sixty[i].start + 1e-9)
      expect(sixty[i].start).toBeGreaterThan(sixty[i - 1].start)
    }
    expect(validateSong(song).ok).toBe(true)
  })

  it('drops a second note of the same pitch that lands on the same start', () => {
    const song = songFromVideoNotes(
      [
        { pitch: 60, startS: 0, endS: 0.5, hand: 'right' },
        { pitch: 60, startS: 0.01, endS: 0.5, hand: 'right' }
      ],
      OPTIONS
    ).song
    expect(song.notes).toHaveLength(1)
  })
})

describe('songFromVideoNotes: the song it returns', () => {
  it('passes validateSong, with unique ids and the title and source given', () => {
    const result = songFromVideoNotes(played(tune(), 120, 3), {
      title: 'My video',
      source: { kind: 'video', url: 'https://youtu.be/abc' }
    })
    const checked = validateSong(result.song)
    expect(checked.ok).toBe(true)
    expect(result.song.title).toBe('My video')
    expect(result.song.source).toEqual({ kind: 'video', url: 'https://youtu.be/abc' })
    expect(result.song.formatVersion).toBe(1)
    expect(result.song.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
    expect(new Set(result.song.notes.map((n) => n.id)).size).toBe(result.song.notes.length)
    for (const n of result.song.notes) {
      expect(n.confidence).toBeGreaterThanOrEqual(0)
      expect(n.confidence).toBeLessThanOrEqual(1)
    }
  })

  it('uses the id it is given', () => {
    const id = '11111111-2222-3333-4444-555555555555'
    expect(songFromVideoNotes([], { ...OPTIONS, id }).song.id).toBe(id)
  })

  it('sorts notes by start', () => {
    const starts = songFromVideoNotes(played(tune(), 100, 1).reverse(), OPTIONS).song.notes.map((n) => n.start)
    expect(starts).toEqual([...starts].sort((a, b) => a - b))
  })
})

describe('songFromVideoNotes: which notes need a check', () => {
  const unsure = (notes: VideoNote[]) =>
    songFromVideoNotes(notes, OPTIONS).song.notes.filter((n) => (n.confidence ?? 1) < 1)

  it('marks no note when a clean, slightly jittered song sits on the grid', () => {
    expect(unsure(played(tune(), 100, 2.3))).toHaveLength(0)
  })

  it('marks exactly the one note that is half a sixteenth off the grid', () => {
    // At 100 bpm a sixteenth is 0.15 s. Move one note, start and end, by 0.45 of that.
    const notes = played(tune(), 100, 2.3, 0)
    const target = notes.findIndex((n) => n.pitch === 79)
    notes[target] = { ...notes[target], startS: notes[target].startS + 0.0675, endS: notes[target].endS + 0.0675 }
    const marked = unsure(notes)
    expect(marked).toHaveLength(1)
    expect(marked[0].pitch).toBe(79)
  })

  it('marks the last note of a hand when its length falls between two note values', () => {
    const notes = played(tune(), 100, 2.3, 0)
    // A last note with 1.25 beats of true length: between a quarter and a dotted quarter.
    const start = 2.3 + 40 * 0.6
    notes.push({ pitch: 84, startS: start, endS: start + 0.6 * 1.25 * 0.9, hand: 'right' })
    expect(unsure(notes).map((n) => n.pitch)).toEqual([84])
  })

  it('prefers the plain value in the doubt band: 1.25 beats is a quarter, not a dotted quarter', () => {
    const notes = played([{ pitch: 72, start: 0, duration: 1, hand: 'right' }], 100, 2, 0)
    const start = 2 + 8 * 0.6
    notes.push({ pitch: 84, startS: start, endS: start + 0.6 * 1.25 * 0.9, hand: 'right' })
    const last = songFromVideoNotes(notes, OPTIONS).song.notes.find((n) => n.pitch === 84)
    expect(last?.duration).toBe(1)
  })
})

describe('songFromVideoNotes: length from the time to the next note of the same hand', () => {
  /** Eight quarter notes in the right hand, then one more; each drawn `shown` of its length. */
  const quarters = (bpm: number, shown: number): VideoNote[] => {
    const plan: Planned[] = []
    for (let i = 0; i < 9; i++) plan.push({ pitch: 72 + (i % 3), start: i, duration: 1, hand: 'right' })
    return played(plan, bpm, 1, 0, shown)
  }

  it.each([0.8, 0.65])('keeps quarters drawn %s of their length as quarters with no "?"', (shown) => {
    const { notes } = songFromVideoNotes(quarters(100, shown), OPTIONS).song
    for (const n of notes.slice(0, 8)) {
      expect(n.duration).toBe(1)
      expect(n.confidence).toBe(1)
    }
  })

  it("keeps the demo's 0.463 s note at 0.48 s spacing a quarter with no '?'", () => {
    const beat = 0.48
    const notes: VideoNote[] = []
    for (let i = 0; i < 9; i++) {
      notes.push({ pitch: 72 + (i % 3), startS: 1 + i * beat, endS: 1 + i * beat + 0.463, hand: 'right' })
    }
    const result = songFromVideoNotes(notes, OPTIONS).song.notes
    for (const n of result.slice(0, 8)) {
      expect(n.duration).toBe(1)
      expect(n.confidence).toBe(1)
    }
  })

  it('still writes a rest when a note is much shorter than the time to the next one', () => {
    const plan: Planned[] = []
    for (let i = 0; i < 8; i++) plan.push({ pitch: 72 + (i % 3), start: i * 2, duration: 1, hand: 'right' })
    const { notes } = songFromVideoNotes(played(plan, 100, 1, 0), OPTIONS).song
    for (const n of notes.slice(0, 7)) expect(n.duration).toBe(1)
  })
})

describe('songFromVideoNotes: bars, pickup and key', () => {
  /** Left hand holds one long note per bar, the right hand plays eighth notes (they pin the tempo). */
  function waltzOrMarch(beats: number, bars: number, firstBeat: number, pickup: boolean): Planned[] {
    const out: Planned[] = []
    if (pickup) out.push({ pitch: 72, start: 0, duration: 0.5, hand: 'right' }, { pitch: 74, start: 0.5, duration: 0.5, hand: 'right' })
    for (let bar = 0; bar < bars; bar++) {
      const b = firstBeat + bar * beats
      out.push({ pitch: 48 + (bar % 3), start: b, duration: beats, hand: 'left' })
      for (let i = 0; i < beats * 2; i++) {
        out.push({ pitch: 72 + ((bar + i) % 5), start: b + i / 2, duration: 0.5, hand: 'right' })
      }
    }
    return out
  }

  it('starts bar 1 after a one-beat pickup', () => {
    const song = songFromVideoNotes(played(waltzOrMarch(4, 8, 1, true), 100, 2), OPTIONS).song
    expect(song.measures[0].timeSignature).toEqual({ beats: 4, beatUnit: 4 })
    // The pickup sits on the last beat of a bar before bar 1: the first note starts at beat 3.
    expect(Math.min(...song.notes.map((n) => n.start))).toBe(3)
    // The long left-hand notes land on bar starts.
    const lefts = song.notes.filter((n) => n.hand === 'left')
    for (const n of lefts) expect(n.start % 4).toBe(0)
    expect(validateSong(song).ok).toBe(true)
  })

  it('leaves a song that starts on the downbeat at offset 0', () => {
    const song = songFromVideoNotes(played(waltzOrMarch(4, 8, 0, false), 100, 2), OPTIONS).song
    expect(Math.min(...song.notes.map((n) => n.start))).toBe(0)
  })

  it('builds 3/4 bars for a waltz', () => {
    const song = songFromVideoNotes(played(waltzOrMarch(3, 8, 0, false), 100, 2), OPTIONS).song
    expect(song.measures).toHaveLength(8)
    expect(song.measures[1]).toEqual({ index: 1, start: 3, timeSignature: { beats: 3, beatUnit: 4 } })
    expect(validateSong(song).ok).toBe(true)
  })

  it('keeps 4/4 for the normal tune', () => {
    const song = songFromVideoNotes(played(tune(), 100, 1), OPTIONS).song
    expect(song.measures[0].timeSignature).toEqual({ beats: 4, beatUnit: 4 })
  })

  it('guesses F major (one flat) from the notes it uses', () => {
    const scale = [65, 67, 69, 70, 72, 74, 76, 77]
    const plan: Planned[] = []
    for (let i = 0; i < 24; i++) {
      plan.push({ pitch: scale[i % 8], start: i, duration: 1, hand: 'right' })
    }
    expect(songFromVideoNotes(played(plan, 100, 1), OPTIONS).song.keyFifths).toBe(-1)
  })

  it('guesses D major (two sharps) and leaves a C major tune at 0', () => {
    const d = [62, 64, 66, 67, 69, 71, 73, 74]
    const plan: Planned[] = Array.from({ length: 24 }, (_, i) => ({
      pitch: d[i % 8], start: i, duration: 1, hand: 'right' as const
    }))
    expect(songFromVideoNotes(played(plan, 100, 1), OPTIONS).song.keyFifths).toBe(2)
    expect(songFromVideoNotes(played(tune(), 100, 1), OPTIONS).song.keyFifths).toBe(0)
  })

  it('keeps key 0 when only a few notes say nothing', () => {
    const song = songFromVideoNotes(
      [{ pitch: 60, startS: 1, endS: 1.5, hand: 'right' }, { pitch: 62, startS: 1.6, endS: 2.1, hand: 'right' }],
      OPTIONS
    ).song
    expect(song.keyFifths).toBe(0)
  })
})

describe('songFromVideoNotes: where beat 0 is in the video', () => {
  it('says the video time of beat 0, so a beat can be turned back into a picture time', () => {
    const result = songFromVideoNotes(played(tune(), 100, 2.3), OPTIONS)
    expect(result.startS).toBeCloseTo(2.3, 1)
  })

  it('counts the pickup: beat 0 comes before the first note when the first note sits on beat 3', () => {
    const plan: Planned[] = [
      { pitch: 72, start: 0, duration: 0.5, hand: 'right' },
      { pitch: 74, start: 0.5, duration: 0.5, hand: 'right' }
    ]
    for (let bar = 0; bar < 8; bar++) {
      const b = 1 + bar * 4
      plan.push({ pitch: 48 + (bar % 3), start: b, duration: 4, hand: 'left' })
      for (let i = 0; i < 8; i++) plan.push({ pitch: 72 + ((bar + i) % 5), start: b + i / 2, duration: 0.5, hand: 'right' })
    }
    const result = songFromVideoNotes(played(plan, 100, 2), OPTIONS)
    const first = Math.min(...result.song.notes.map((n) => n.start))
    expect(first).toBe(3)
    expect(result.startS).toBeCloseTo(2 - 3 * 0.6, 1)
  })

  it('is 0 when there are no notes', () => {
    expect(songFromVideoNotes([], OPTIONS).startS).toBe(0)
  })
})
