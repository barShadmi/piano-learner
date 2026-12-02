import { describe, expect, it } from 'vitest'
import { validateSong } from './song/validate'
import { songFromVideoNotes, type VideoNote } from './videoSong'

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
function played(plan: Planned[], bpm: number, offsetS: number, jitterS = 0.025): VideoNote[] {
  const beat = 60 / bpm
  const rand = lcg(bpm)
  return plan.map((n) => {
    const startS = offsetS + n.start * beat + rand() * jitterS
    const endS = offsetS + (n.start + n.duration * 0.9) * beat + rand() * jitterS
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
