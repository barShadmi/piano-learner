import { describe, expect, it } from 'vitest'
import { validateSong } from './song/validate'
import type { VideoNote } from './video'
import { nextSameHandGaps, songFromVideoNotes, tempoDoubtful } from './videoSong'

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
    expect(result.song.measures[1]).toEqual({
      index: 1,
      start: 4,
      timeSignature: { beats: 4, beatUnit: 4 }
    })
    expect(result.song.notes).toHaveLength(plan.length)
    for (const want of plan) {
      const got = result.song.notes.find((n) => n.pitch === want.pitch && Math.abs(n.start - want.start) < 1e-9)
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
    expect(result.song.notes[0]).toMatchObject({
      pitch: 60,
      start: 0,
      hand: 'left'
    })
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
    expect(result.song.source).toEqual({
      kind: 'video',
      url: 'https://youtu.be/abc'
    })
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
    notes[target] = {
      ...notes[target],
      startS: notes[target].startS + 0.0675,
      endS: notes[target].endS + 0.0675
    }
    const marked = unsure(notes)
    expect(marked).toHaveLength(1)
    expect(marked[0].pitch).toBe(79)
  })

  it('marks the last note of a hand when its length falls between two note values', () => {
    const notes = played(tune(), 100, 2.3, 0)
    // A last note with 1.25 beats of true length: between a quarter and a dotted quarter.
    const start = 2.3 + 40 * 0.6
    notes.push({
      pitch: 84,
      startS: start,
      endS: start + 0.6 * 1.25 * 0.9,
      hand: 'right'
    })
    expect(unsure(notes).map((n) => n.pitch)).toEqual([84])
  })

  it('prefers the plain value in the doubt band: 1.25 beats is a quarter, not a dotted quarter', () => {
    const notes = played([{ pitch: 72, start: 0, duration: 1, hand: 'right' }], 100, 2, 0)
    const start = 2 + 8 * 0.6
    notes.push({
      pitch: 84,
      startS: start,
      endS: start + 0.6 * 1.25 * 0.9,
      hand: 'right'
    })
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
      notes.push({
        pitch: 72 + (i % 3),
        startS: 1 + i * beat,
        endS: 1 + i * beat + 0.463,
        hand: 'right'
      })
    }
    const result = songFromVideoNotes(notes, OPTIONS).song.notes
    for (const n of result.slice(0, 8)) {
      expect(n.duration).toBe(1)
      expect(n.confidence).toBe(1)
    }
  })

  it('still writes a rest when a note is much shorter than the time to the next one', () => {
    const plan: Planned[] = []
    for (let i = 0; i < 8; i++)
      plan.push({
        pitch: 72 + (i % 3),
        start: i * 2,
        duration: 1,
        hand: 'right'
      })
    const { notes } = songFromVideoNotes(played(plan, 100, 1, 0), OPTIONS).song
    for (const n of notes.slice(0, 7)) expect(n.duration).toBe(1)
  })
})

describe('songFromVideoNotes: legato, rests and held notes (never silently wrong)', () => {
  const BEAT = 0.6 // 100 bpm
  interface Seg {
    pitch: number
    start: number // beats
    /** Seconds the note is drawn */
    lengthS: number
    /** The note value it should be read as, in beats */
    want: number
    hand?: 'left' | 'right'
  }
  const toNotes = (segs: Seg[], beat = BEAT, offsetS = 1): VideoNote[] =>
    segs.map((g) => ({
      pitch: g.pitch,
      startS: offsetS + g.start * beat,
      endS: offsetS + g.start * beat + g.lengthS,
      hand: g.hand ?? 'right'
    }))
  /** Quarters, each drawn `lengthS`, from beat `from`. */
  const quarters = (count: number, from: number, lengthS: number): Seg[] =>
    Array.from({ length: count }, (_, i) => ({
      pitch: 70 + (i % 4),
      start: from + i,
      lengthS,
      want: 1
    }))
  const read = (segs: Seg[], beat = BEAT) => songFromVideoNotes(toNotes(segs, beat), OPTIONS).song.notes
  const at = (notes: ReturnType<typeof read>, pitch: number, start: number) =>
    notes.find((n) => n.pitch === pitch && Math.abs(n.start - start) < 1e-9)
  /** Every note is right and sure; the last note of the hand only has to be right or marked. */
  const expectAllRight = (segs: Seg[], beat = BEAT): void => {
    const notes = read(segs, beat)
    expect(notes).toHaveLength(segs.length)
    const lastStart = Math.max(...segs.map((g) => g.start))
    for (const g of segs) {
      const n = notes.find((x) => x.pitch === g.pitch && Math.abs(x.start - g.start) < 1e-9)
      expect(n, `pitch ${g.pitch} at ${g.start}`).toBeDefined()
      if (g.start === lastStart) {
        if (n?.duration !== g.want) expect(n?.confidence, `last note ${n?.duration} want ${g.want}`).toBeLessThan(1)
        continue
      }
      expect(n?.duration, `pitch ${g.pitch} at ${g.start}`).toBe(g.want)
      expect(n?.confidence, `pitch ${g.pitch} at ${g.start} should be sure`).toBe(1)
    }
  }
  /** Every note is right, or marked with a '?'. */
  const expectRightOrUnsure = (segs: Seg[], beat = BEAT): void => {
    const notes = read(segs, beat)
    for (const g of segs) {
      const n = notes.find((x) => x.pitch === g.pitch && Math.abs(x.start - g.start) < 1e-9)
      expect(n, `pitch ${g.pitch} at ${g.start}`).toBeDefined()
      if (n?.duration !== g.want)
        expect(n?.confidence, `pitch ${g.pitch} at ${g.start} is ${n?.duration}, want ${g.want}`).toBeLessThan(1)
    }
  }

  it("keeps the demo's 0.463 s quarters at 100 bpm quarters", () => {
    expectAllRight(quarters(10, 0, 0.463))
  })

  it.each([0.9, 0.8, 0.7, 0.6])('keeps quarters drawn %s of their length as quarters with no "?"', (share) => {
    expectAllRight(quarters(12, 0, BEAT * share))
  })

  it.each([0.06, 0.12, 0.2, 0.24])('keeps quarters with a fixed %s s cut as quarters with no "?"', (cut) => {
    expectAllRight(quarters(12, 0, BEAT - cut))
  })

  it.each([120, 140])('keeps eighths and quarters with a fixed 0.1 s gap right at %i bpm', (bpm) => {
    const beat = 60 / bpm
    const segs: Seg[] = []
    let b = 0
    for (let bar = 0; bar < 4; bar++) {
      for (const d of [1, 0.5, 0.5, 1, 1]) {
        segs.push({
          pitch: 70 + (segs.length % 5),
          start: b,
          lengthS: d * beat - 0.1,
          want: d
        })
        b += d
      }
    }
    expectAllRight(segs, beat)
  })

  it.each([120, 140])('is right or unsure for a run of only eighths with a 0.1 s gap at %i bpm', (bpm) => {
    const beat = 60 / bpm
    const segs: Seg[] = Array.from({ length: 16 }, (_, i) => ({
      pitch: 70 + (i % 5),
      start: i * 0.5,
      lengthS: beat * 0.5 - 0.1,
      want: 0.5
    }))
    expectRightOrUnsure(segs, beat)
  })

  const withRest = (want: number, rest: number): Seg[] => {
    // Quarters, then one note of `want` beats followed by `rest` beats of silence, then quarters again.
    const segs = quarters(8, 0, BEAT * 0.9)
    segs.push({ pitch: 80, start: 8, lengthS: want * BEAT * 0.9, want })
    segs.push(
      ...quarters(8, 8 + want + rest, BEAT * 0.9).map((g) => ({
        ...g,
        pitch: g.pitch + 10
      }))
    )
    return segs
  }
  it.each([
    ['a quarter and an eighth rest', 1, 0.5],
    ['a half and a quarter rest', 2, 1],
    ['a dotted half and a quarter rest', 3, 1],
    ['a dotted quarter and an eighth rest', 1.5, 0.5],
    ['a quarter and a whole bar of rest', 1, 4],
    ['a quarter and a bar of rest', 1, 3],
    ['an eighth and a quarter rest', 0.5, 1]
  ])('keeps %s as the note with its rest', (_name, want, rest) => {
    expectAllRight(withRest(want, rest))
  })

  it('keeps a held half note under a dotted quarter and an eighth in the same hand', () => {
    const segs: Seg[] = quarters(8, 0, BEAT * 0.9)
    for (let bar = 0; bar < 3; bar++) {
      const b = 8 + bar * 2
      segs.push({
        pitch: 60 + bar,
        start: b,
        lengthS: 2 * BEAT * 0.9,
        want: 2
      })
      segs.push({
        pitch: 72 + bar,
        start: b,
        lengthS: 1.5 * BEAT * 0.9,
        want: 1.5
      })
      segs.push({
        pitch: 76 + bar,
        start: b + 1.5,
        lengthS: 0.5 * BEAT * 0.9,
        want: 0.5
      })
    }
    segs.push(
      ...quarters(2, 14, BEAT * 0.9).map((g) => ({
        ...g,
        pitch: g.pitch + 20
      }))
    )
    expectAllRight(segs)
  })

  it('keeps repeated notes of one key right', () => {
    const segs: Seg[] = Array.from({ length: 12 }, (_, i) => ({
      pitch: 72,
      start: i,
      lengthS: BEAT * 0.7,
      want: 1
    }))
    expectAllRight(segs)
  })

  it('never gives a legato length that is not a note value', () => {
    // A note drawn most of the way to a next note 1.25 beats away must not become 1.25.
    const segs = quarters(8, 0, BEAT * 0.9)
    segs.push({ pitch: 80, start: 8, lengthS: BEAT * 1.15, want: 1 })
    segs.push({ pitch: 81, start: 9.25, lengthS: BEAT * 0.9, want: 1 })
    const notes = read(segs)
    const n = notes.find((x) => x.pitch === 80)
    expect([0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8]).toContain(n?.duration)
  })

  describe('the last note of a hand', () => {
    const last = (lengthS: number, want: number, startBeat = 8) => [
      ...quarters(8, 0, BEAT * 0.9),
      { pitch: 84, start: startBeat, lengthS, want }
    ]
    it('is a sure quarter when drawn at the usual 0.9', () => {
      expectAllRight(last(BEAT * 0.9, 1))
    })
    it.each([0.7, 0.6])('is right or unsure when a quarter is drawn %s of its length', (share) => {
      expectRightOrUnsure(last(BEAT * share, 1))
    })
    it('is marked when it lands on a dotted value the other notes do not use', () => {
      const notes = read(last(BEAT * 0.7, 1))
      const n = at(notes, 84, 8)
      expect(n?.duration === 1 || (n?.confidence ?? 1) < 1).toBe(true)
      const dotted = read(last(BEAT * 1.5 * 0.9, 1.5))
      expect(at(dotted, 84, 8)?.confidence).toBe(0.5)
    })
  })
})

describe('songFromVideoNotes: bars, pickup and key', () => {
  /** Left hand holds one long note per bar, the right hand plays eighth notes (they pin the tempo). */
  function waltzOrMarch(beats: number, bars: number, firstBeat: number, pickup: boolean): Planned[] {
    const out: Planned[] = []
    if (pickup)
      out.push(
        { pitch: 72, start: 0, duration: 0.5, hand: 'right' },
        { pitch: 74, start: 0.5, duration: 0.5, hand: 'right' }
      )
    for (let bar = 0; bar < bars; bar++) {
      const b = firstBeat + bar * beats
      out.push({
        pitch: 48 + (bar % 3),
        start: b,
        duration: beats,
        hand: 'left'
      })
      for (let i = 0; i < beats * 2; i++) {
        out.push({
          pitch: 72 + ((bar + i) % 5),
          start: b + i / 2,
          duration: 0.5,
          hand: 'right'
        })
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
    expect(song.measures[1]).toEqual({
      index: 1,
      start: 3,
      timeSignature: { beats: 3, beatUnit: 4 }
    })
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
      pitch: d[i % 8],
      start: i,
      duration: 1,
      hand: 'right' as const
    }))
    expect(songFromVideoNotes(played(plan, 100, 1), OPTIONS).song.keyFifths).toBe(2)
    expect(songFromVideoNotes(played(tune(), 100, 1), OPTIONS).song.keyFifths).toBe(0)
  })

  it('keeps key 0 when only a few notes say nothing', () => {
    const song = songFromVideoNotes(
      [
        { pitch: 60, startS: 1, endS: 1.5, hand: 'right' },
        { pitch: 62, startS: 1.6, endS: 2.1, hand: 'right' }
      ],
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
      for (let i = 0; i < 8; i++)
        plan.push({
          pitch: 72 + ((bar + i) % 5),
          start: b + i / 2,
          duration: 0.5,
          hand: 'right'
        })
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

describe('songFromVideoNotes: a long video', () => {
  const make = (count: number): VideoNote[] => {
    const notes: VideoNote[] = []
    let seed = 7
    const rnd = (): number => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
    for (let i = 0; i < count; i++) {
      const t = i * 0.3 + rnd() * 0.01
      notes.push({
        pitch: 40 + Math.floor(rnd() * 40),
        startS: t,
        endS: t + 0.15 + rnd() * 0.4,
        hand: i % 3 === 0 ? 'left' : 'right'
      })
    }
    return notes
  }
  it('finds the time to the next start of the same hand like a simple linear search, for 15,000 notes', () => {
    const notes = make(15000)
    const placed = notes.map((n, i) => ({ hand: n.hand, start: Math.round(n.startS * 2) / 2 + (i % 5) * 0 }))
    const gaps = nextSameHandGaps(placed)
    expect(gaps).toHaveLength(placed.length)
    for (let i = 0; i < placed.length; i += 53) {
      let next = Infinity
      for (const q of placed) if (q.hand === placed[i].hand && q.start > placed[i].start) next = Math.min(next, q.start)
      expect(gaps[i], `note ${i}`).toBe(next === Infinity ? Infinity : next - placed[i].start)
    }
  })

  it('gives a valid song with a note for every played note, for 15,000 notes', () => {
    const notes = make(15000)
    const { song } = songFromVideoNotes(notes, OPTIONS)
    expect(validateSong(song).ok).toBe(true)
    expect(song.notes.length).toBeGreaterThan(notes.length * 0.95)
  })

  it('makes a song from 15,000 notes in well under a second', () => {
    const notes = make(15000)
    const before = performance.now()
    songFromVideoNotes(notes, OPTIONS)
    expect(performance.now() - before).toBeLessThan(500)
  })
})

describe('songFromVideoNotes: the usual drawn share of the video', () => {
  /** Quarters, halves in the left hand, and a whole at the end, all drawn `shown` of their length. */
  const plan = (): Planned[] => {
    const out: Planned[] = []
    for (let bar = 0; bar < 6; bar++) {
      const b = bar * 4
      out.push({ pitch: 72, start: b, duration: 2, hand: 'right' })
      out.push({ pitch: 74, start: b + 2, duration: 1, hand: 'right' })
      out.push({ pitch: 76, start: b + 3, duration: 1, hand: 'right' })
      out.push({ pitch: 48, start: b, duration: 4, hand: 'left' })
    }
    out.push({ pitch: 72, start: 24, duration: 2, hand: 'right' })
    out.push({ pitch: 48, start: 24, duration: 4, hand: 'left' })
    return out
  }
  const reference = songFromVideoNotes(played(plan(), 100, 1, 0, 0.9), OPTIONS).song.notes.map((n) => n.duration)

  it.each([0.6, 0.7, 0.8, 0.9])('gives the same note values when notes are drawn %s of their length', (shown) => {
    const got = songFromVideoNotes(played(plan(), 100, 1, 0, shown), OPTIONS).song.notes.map((n) => n.duration)
    expect(got).toEqual(reference)
  })

  it.each([0.6, 0.7])('reads the last note of a hand right at %s', (shown) => {
    const { notes } = songFromVideoNotes(played(plan(), 100, 1, 0, shown), OPTIONS).song
    const last = notes.filter((n) => n.start === Math.max(...notes.map((m) => m.start)))
    expect(last.map((n) => n.duration).sort()).toEqual([2, 4])
  })
})

describe('songFromVideoNotes: a video that cuts every note a fixed time short', () => {
  it('reads quarters and a last whole note in both hands, all drawn 0.12 s short, as sure', () => {
    const beat = 0.6
    const notes: VideoNote[] = []
    for (let i = 0; i < 12; i++) {
      notes.push({ pitch: 72 + (i % 3), startS: 1 + i * beat, endS: 1 + (i + 1) * beat - 0.12, hand: 'right' })
      if (i % 4 === 0 && i < 8) notes.push({ pitch: 48, startS: 1 + i * beat, endS: 1 + (i + 4) * beat - 0.12, hand: 'left' })
    }
    notes.push({ pitch: 72, startS: 1 + 12 * beat, endS: 1 + 16 * beat - 0.12, hand: 'right' })
    notes.push({ pitch: 48, startS: 1 + 12 * beat, endS: 1 + 16 * beat - 0.12, hand: 'left' })
    const result = songFromVideoNotes(notes, OPTIONS).song.notes.filter((n) => n.start === 12)
    expect(result).toHaveLength(2)
    for (const n of result) {
      expect(n.duration).toBe(4)
      expect(n.confidence).toBe(1)
    }
  })
})

describe('songFromVideoNotes: last note against a plain value its hand already uses', () => {
  it('reads a last whole note drawn 2.4 beats as 4 when the first whole of the hand is 4, not a lone dotted half', () => {
    // Right hand: quarters and halves cut 0.4 beat short. Left hand: two wholes, each drawn 2.4 beats.
    const beat = 0.6
    const notes: VideoNote[] = []
    let at = 0
    for (let i = 0; i < 16; i++) {
      const d = i % 2 === 0 ? 2 : 1
      notes.push({ pitch: 72 + (i % 3), startS: 1 + at * beat, endS: 1 + (at + d - 0.4) * beat, hand: 'right' })
      at += d
    }
    for (const start of [0, 4]) {
      notes.push({ pitch: 48, startS: 1 + start * beat, endS: 1 + (start + 2.4) * beat, hand: 'left' })
    }
    const got = songFromVideoNotes(notes, OPTIONS, { bpm: 100 }).song.notes.filter((n) => n.hand === 'left')
    expect(got.map((n) => n.duration)).toEqual([4, 4])
    expect(got[1].confidence).toBe(1)
  })
})

describe('songFromVideoNotes: spelling of black keys', () => {
  it('saves the spelling on every black-key note of the song and not on white keys', () => {
    const plan: Planned[] = [69, 70, 69, 62, 63, 62, 60, 61, 62].map((pitch, i) => ({
      pitch,
      start: i,
      duration: 1,
      hand: 'right' as const
    }))
    const result = songFromVideoNotes(played(plan, 100, 1), OPTIONS)
    for (const n of result.song.notes) {
      const black = [1, 3, 6, 8, 10].includes(n.pitch % 12)
      expect(n.spelling, `pitch ${n.pitch}`).toBe(black ? result.spelling[n.id] : undefined)
    }
    expect(result.song.notes.some((n) => n.spelling !== undefined)).toBe(true)
    expect(validateSong(result.song).ok).toBe(true)
  })


  it('returns a spelling for every black-key note and none for white keys', () => {
    const plan: Planned[] = [60, 61, 62, 63, 64, 65, 66, 67].map((pitch, i) => ({
      pitch,
      start: i,
      duration: 1,
      hand: 'right' as const
    }))
    const result = songFromVideoNotes(played(plan, 100, 1), OPTIONS)
    for (const n of result.song.notes) {
      const black = [1, 3, 6, 8, 10].includes(n.pitch % 12)
      expect(result.spelling[n.id] !== undefined, `pitch ${n.pitch}`).toBe(black)
    }
  })

  it('spells with flats in a flat key (F major Bb)', () => {
    const scale = [65, 67, 69, 70, 72, 74, 76, 77]
    const plan: Planned[] = Array.from({ length: 24 }, (_, i) => ({
      pitch: scale[i % 8],
      start: i,
      duration: 1,
      hand: 'right' as const
    }))
    const result = songFromVideoNotes(played(plan, 100, 1), OPTIONS)
    const bb = result.song.notes.find((n) => n.pitch === 70)
    expect(result.spelling[bb?.id ?? '']).toBe('flat')
  })
})

describe('songFromVideoNotes: tempoUnsure and guesses', () => {
  it('is false for a clean tune at a usual tempo', () => {
    expect(songFromVideoNotes(played(tune(), 100, 1), OPTIONS).tempoUnsure).toBe(false)
  })

  it('is true when there is nothing to go on', () => {
    expect(songFromVideoNotes([], OPTIONS).tempoUnsure).toBe(true)
  })

  it('tempoDoubtful: low quality, slow with a plausible double, fast with a plausible half', () => {
    expect(tempoDoubtful(100, 0.9)).toBe(false)
    expect(tempoDoubtful(100, 0.1)).toBe(true)
    expect(tempoDoubtful(55, 0.9)).toBe(true)
    expect(tempoDoubtful(200, 0.9)).toBe(true)
    expect(tempoDoubtful(60, 0.9)).toBe(false)
    expect(tempoDoubtful(180, 0.9)).toBe(false)
  })

  it('reports the guessed meter, pickup (sixteenths) and key', () => {
    const result = songFromVideoNotes(played(tune(), 100, 1), OPTIONS)
    expect(result.guess).toEqual({
      bpm: 100,
      beatsPerBar: 4,
      pickup: 0,
      keyFifths: 0
    })
  })
})

describe('songFromVideoNotes: overrides for a re-run from the review', () => {
  const base = (): VideoNote[] => played(tune(), 100, 2)
  const at = (r: ReturnType<typeof songFromVideoNotes>, pitch: number, start: number) =>
    r.song.notes.find((n) => n.pitch === pitch && Math.abs(n.start - start) < 1e-9)

  it('bpm 50 (the video notes read as slower) halves every start and length in beats', () => {
    const r = songFromVideoNotes(base(), OPTIONS, { bpm: 50 })
    expect(r.bpm).toBe(50)
    expect(r.song.tempos).toEqual([{ start: 0, bpm: 50 }])
    expect(at(r, 48, 0)?.duration).toBe(1)
    expect(at(r, 55, 1)?.duration).toBe(1)
    expect(r.guess.bpm).toBe(100)
    expect(r.tempoUnsure).toBe(false)
  })

  it('bpm 200 doubles every start and length in beats', () => {
    const r = songFromVideoNotes(base(), OPTIONS, { bpm: 200 })
    expect(r.bpm).toBe(200)
    expect(at(r, 48, 0)?.duration).toBe(4)
    expect(at(r, 55, 4)?.duration).toBe(4)
  })

  it('keeps the guess when no override is given, and ignores a bad bpm', () => {
    expect(songFromVideoNotes(base(), OPTIONS, {}).bpm).toBe(100)
    expect(songFromVideoNotes(base(), OPTIONS, { bpm: Number.NaN }).bpm).toBe(100)
  })

  it('meter: beatsPerBar 3 builds 3/4 bars', () => {
    const r = songFromVideoNotes(base(), OPTIONS, { beatsPerBar: 3 })
    expect(r.song.measures[0].timeSignature).toEqual({ beats: 3, beatUnit: 4 })
    expect(r.song.measures[1].start).toBe(3)
    expect(r.guess.beatsPerBar).toBe(4)
  })

  it('pickup: 4 sixteenths means the first note sits on beat 3 of a 4/4 bar', () => {
    const r = songFromVideoNotes(base(), OPTIONS, { pickup: 4 })
    expect(Math.min(...r.song.notes.map((n) => n.start))).toBe(3)
    expect(r.startS).toBeCloseTo(2 - 3 * 0.6, 1)
    expect(r.guess.pickup).toBe(0)
  })

  it('pickup: 6 sixteenths is a bar and a half-beat shift, 0 means none', () => {
    const six = songFromVideoNotes(base(), OPTIONS, { pickup: 6 })
    expect(Math.min(...six.song.notes.map((n) => n.start))).toBe(2.5)
    const none = songFromVideoNotes(base(), OPTIONS, { pickup: 0 })
    expect(Math.min(...none.song.notes.map((n) => n.start))).toBe(0)
  })

  it('key: keyFifths sets the key and the spelling follows it', () => {
    const plan: Planned[] = [70, 71, 70, 69].map((pitch, i) => ({
      pitch,
      start: i,
      duration: 1,
      hand: 'right' as const
    }))
    const r = songFromVideoNotes(played(plan, 100, 1), OPTIONS, {
      keyFifths: 3
    })
    expect(r.song.keyFifths).toBe(3)
    expect(Object.values(r.spelling)).toEqual(['sharp', 'sharp'])
    const f = songFromVideoNotes(played(plan, 100, 1), OPTIONS, {
      keyFifths: -3
    })
    expect(Object.values(f.spelling)).toEqual(['flat', 'flat'])
    expect(r.guess.keyFifths).toBe(f.guess.keyFifths)
  })

  it('the result is still a valid song with overrides', () => {
    const r = songFromVideoNotes(base(), OPTIONS, {
      bpm: 50,
      beatsPerBar: 3,
      pickup: 4,
      keyFifths: -2
    })
    expect(validateSong(r.song).ok).toBe(true)
  })
})
