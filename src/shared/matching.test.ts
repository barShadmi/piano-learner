import { describe, expect, it } from 'vitest'
import { createMatcher, DEFAULT_WINDOW_S, hitWindowS, matchNotesFor, type MatchNote } from './matching'
import { songNotesInSeconds } from './songTime'
import type { Song } from './song/types'

function n(id: string, pitch: number, startS: number, hand: 'right' | 'left' = 'right'): MatchNote {
  return { id, pitch, startS, durationS: 0.5, hand }
}

describe('press timing', () => {
  it('is on time at delta 0 and at exactly +-0.12 s', () => {
    const m = createMatcher([n('a', 60, 1), n('b', 62, 2), n('c', 64, 3)])
    expect(m.press(60, 1)).toEqual({ kind: 'hit', id: 'a', timing: 'on-time', deltaS: 0 })
    const early = m.press(62, 2 - 0.12)
    expect(early).toMatchObject({ kind: 'hit', id: 'b', timing: 'on-time' })
    const late = m.press(64, 3 + 0.12)
    expect(late).toMatchObject({ kind: 'hit', id: 'c', timing: 'on-time' })
  })

  it('is early just before the on-time band and late just after it', () => {
    const m = createMatcher([n('a', 60, 1), n('b', 62, 2)])
    const e = m.press(60, 1 - 0.13)
    expect(e).toMatchObject({ kind: 'hit', timing: 'early' })
    if (e.kind === 'hit') expect(e.deltaS).toBeCloseTo(-0.13, 9)
    const l = m.press(62, 2 + 0.13)
    expect(l).toMatchObject({ kind: 'hit', timing: 'late' })
    if (l.kind === 'hit') expect(l.deltaS).toBeCloseTo(0.13, 9)
  })

  it('still matches at exactly -0.30 s and +0.30 s', () => {
    const m = createMatcher([n('a', 60, 1), n('b', 62, 2)])
    expect(m.press(60, 1 - 0.3)).toMatchObject({ kind: 'hit', timing: 'early' })
    expect(m.press(62, 2 + 0.3)).toMatchObject({ kind: 'hit', timing: 'late' })
  })

  it('is wrong when the press is outside the window', () => {
    const m = createMatcher([n('a', 60, 1)])
    expect(m.press(60, 1 - 0.31)).toEqual({ kind: 'wrong' })
    expect(m.press(60, 1 + 0.31)).toEqual({ kind: 'wrong' })
    expect(m.wrongPresses()).toEqual([
      { pitch: 60, atS: 1 - 0.31 },
      { pitch: 60, atS: 1 + 0.31 }
    ])
    expect(m.results()[0].status).toBe('waiting')
  })

  it('is wrong for a pitch that is not in the song', () => {
    const m = createMatcher([n('a', 60, 1)])
    expect(m.press(61, 1)).toEqual({ kind: 'wrong' })
    expect(m.summary().wrong).toBe(1)
  })

  it('works with custom onTimeS and windowS', () => {
    const m = createMatcher([n('a', 60, 1), n('b', 62, 2)], { onTimeS: 0.05, windowS: 0.1 })
    expect(m.press(60, 1.08)).toMatchObject({ kind: 'hit', timing: 'late' })
    expect(m.press(62, 2.11)).toEqual({ kind: 'wrong' })
  })

  it('works for lead-in notes at negative time', () => {
    const m = createMatcher([n('a', 60, -1)])
    expect(m.press(60, -1.05)).toMatchObject({ kind: 'hit', timing: 'on-time' })
  })
})

describe('chords and repeats', () => {
  it('matches all three notes of a chord, each on its own', () => {
    const m = createMatcher([n('c', 60, 1), n('e', 64, 1), n('g', 67, 1)])
    expect(m.press(64, 1.02)).toMatchObject({ kind: 'hit', id: 'e' })
    expect(m.press(60, 1.0)).toMatchObject({ kind: 'hit', id: 'c' })
    expect(m.press(67, 0.98)).toMatchObject({ kind: 'hit', id: 'g' })
    expect(m.summary()).toMatchObject({ total: 3, hit: 3, missed: 0, waiting: 0 })
  })

  it('marks the third chord note missed after the window when only two are pressed', () => {
    const m = createMatcher([n('c', 60, 1), n('e', 64, 1), n('g', 67, 1)])
    m.press(60, 1)
    m.press(64, 1)
    expect(m.tick(1.3)).toEqual([])
    expect(m.tick(1.31)).toEqual(['g'])
    expect(m.summary()).toMatchObject({ hit: 2, missed: 1, waiting: 0 })
  })

  it('matches two quick presses of the same pitch to two successive notes in order', () => {
    const m = createMatcher([n('a', 60, 1), n('b', 60, 1.2)])
    expect(m.press(60, 1.05)).toMatchObject({ id: 'a' })
    expect(m.press(60, 1.22)).toMatchObject({ id: 'b' })
  })

  it('gives two late hits for notes at 1.0 and 1.2 pressed at 1.15 and 1.35 (earliest note in the window first)', () => {
    const m = createMatcher([n('a', 60, 1), n('b', 60, 1.2)])
    const first = m.press(60, 1.15)
    expect(first).toMatchObject({ kind: 'hit', id: 'a', timing: 'late' })
    const second = m.press(60, 1.35)
    expect(second).toMatchObject({ kind: 'hit', id: 'b', timing: 'late' })
    expect(m.summary()).toMatchObject({ hit: 2, wrong: 0, late: 2 })
  })

  it('takes the earliest unmatched note in the window, even when a later one is nearer', () => {
    const m = createMatcher([n('a', 60, 1), n('b', 60, 1.2)])
    expect(m.press(60, 1.19)).toMatchObject({ id: 'a' })
  })

  it('gives the earliest unmatched note when two same-pitch notes are equally near', () => {
    const m = createMatcher([n('a', 60, 1), n('b', 60, 1.2)])
    expect(m.press(60, 1.1)).toMatchObject({ id: 'a' })
    expect(m.press(60, 1.1)).toMatchObject({ id: 'b' })
  })

  it('never lets one press match two notes', () => {
    const m = createMatcher([n('a', 60, 1), n('b', 60, 1.1)])
    m.press(60, 1.05)
    expect(m.summary()).toMatchObject({ hit: 1, waiting: 1 })
    expect(m.results().filter((r) => r.status === 'hit')).toHaveLength(1)
  })

  it('does not match the same note twice', () => {
    const m = createMatcher([n('a', 60, 1)])
    expect(m.press(60, 1)).toMatchObject({ kind: 'hit' })
    expect(m.press(60, 1.01)).toEqual({ kind: 'wrong' })
  })
})

describe('missed notes', () => {
  it('a late press after the note was marked missed is wrong, not a hit', () => {
    const m = createMatcher([n('a', 60, 1)])
    expect(m.tick(1.4)).toEqual(['a'])
    expect(m.press(60, 1.4)).toEqual({ kind: 'wrong' })
    expect(m.results()[0].status).toBe('missed')
    expect(m.summary()).toMatchObject({ missed: 1, hit: 0, wrong: 1 })
  })

  it('a missed note cannot be matched even by an old-timestamp press', () => {
    const m = createMatcher([n('a', 60, 1)])
    m.tick(5)
    expect(m.press(60, 1.1)).toEqual({ kind: 'wrong' })
  })

  it('tick is idempotent and returns each missed id once', () => {
    const m = createMatcher([n('a', 60, 1), n('b', 62, 2)])
    expect(m.tick(1.5)).toEqual(['a'])
    expect(m.tick(1.5)).toEqual([])
    expect(m.tick(1.4)).toEqual([])
    expect(m.tick(2.5)).toEqual(['b'])
    expect(m.tick(9)).toEqual([])
  })

  it('tick does not mark a hit note as missed', () => {
    const m = createMatcher([n('a', 60, 1)])
    m.press(60, 1)
    expect(m.tick(9)).toEqual([])
    expect(m.results()[0]).toMatchObject({ id: 'a', status: 'hit', timing: 'on-time' })
  })

  it('tick returns several newly missed ids in song order', () => {
    const m = createMatcher([n('b', 62, 2), n('a', 60, 1), n('c', 64, 3)])
    expect(m.tick(10)).toEqual(['a', 'b', 'c'])
  })
})

describe('results, summary and reset', () => {
  it('lists results in the order the notes were given, with timing and delta', () => {
    const m = createMatcher([n('b', 62, 2), n('a', 60, 1)])
    m.press(60, 1.2)
    const r = m.results()
    expect(r.map((x) => x.id)).toEqual(['b', 'a'])
    expect(r[0]).toEqual({ id: 'b', status: 'waiting' })
    expect(r[1].status).toBe('hit')
    expect(r[1].timing).toBe('late')
    expect(r[1].deltaS).toBeCloseTo(0.2, 9)
  })

  it('summary numbers add up: total = hit + missed + waiting, hit = onTime + early + late', () => {
    const m = createMatcher([n('a', 60, 1), n('b', 62, 2), n('c', 64, 3), n('d', 65, 4)])
    m.press(60, 1)
    m.press(62, 1.8)
    m.press(99, 2)
    m.tick(3.5)
    const s = m.summary()
    expect(s).toEqual({ total: 4, hit: 2, onTime: 1, early: 1, late: 0, missed: 1, wrong: 1, waiting: 1 })
    expect(s.total).toBe(s.hit + s.missed + s.waiting)
    expect(s.hit).toBe(s.onTime + s.early + s.late)
  })

  it('handles an empty song', () => {
    const m = createMatcher([])
    expect(m.press(60, 1)).toEqual({ kind: 'wrong' })
    expect(m.tick(5)).toEqual([])
    expect(m.summary()).toEqual({ total: 0, hit: 0, onTime: 0, early: 0, late: 0, missed: 0, wrong: 1, waiting: 0 })
  })

  it('reset puts every note back to waiting and clears wrong presses', () => {
    const m = createMatcher([n('a', 60, 1), n('b', 62, 2)])
    m.press(60, 1)
    m.press(99, 1)
    m.tick(5)
    m.reset()
    expect(m.results().every((r) => r.status === 'waiting' && r.timing === undefined)).toBe(true)
    expect(m.wrongPresses()).toEqual([])
    expect(m.summary()).toMatchObject({ total: 2, waiting: 2, hit: 0, missed: 0, wrong: 0 })
    // Works again after reset, including tick from the start.
    expect(m.press(60, 1)).toMatchObject({ kind: 'hit', id: 'a' })
    expect(m.tick(2.3)).toEqual([])
    expect(m.tick(2.31)).toEqual(['b'])
  })

  it('does not change when the caller changes the input array afterwards', () => {
    const notes = [n('a', 60, 1)]
    const m = createMatcher(notes)
    notes.length = 0
    expect(m.summary().total).toBe(1)
  })
})

describe('bad input', () => {
  it('ignores notes with a non-finite time or a pitch outside 21..108', () => {
    const m = createMatcher([
      n('ok', 60, 1),
      n('nan', 60, Number.NaN),
      n('inf', 60, Infinity),
      n('low', 20, 1),
      n('high', 109, 1),
      { id: 'dur', pitch: 62, startS: 1, durationS: Number.NaN, hand: 'right' }
    ])
    expect(m.summary().total).toBe(1)
    expect(m.results().map((r) => r.id)).toEqual(['ok'])
    expect(m.tick(99)).toEqual(['ok'])
  })

  it('answers wrong, without recording it, for a non-finite time or a bad pitch', () => {
    const m = createMatcher([n('a', 60, 1)])
    expect(m.press(60, Number.NaN)).toEqual({ kind: 'wrong' })
    expect(m.press(60, Infinity)).toEqual({ kind: 'wrong' })
    expect(m.press(Number.NaN, 1)).toEqual({ kind: 'wrong' })
    expect(m.press(20, 1)).toEqual({ kind: 'wrong' })
    expect(m.press(109, 1)).toEqual({ kind: 'wrong' })
    expect(m.wrongPresses()).toEqual([])
    expect(m.summary().wrong).toBe(0)
    expect(m.results()[0].status).toBe('waiting')
  })

  it('wrongPresses returns copies, so callers cannot change the matcher', () => {
    const m = createMatcher([])
    m.press(60, 1)
    const first = m.wrongPresses()
    ;(first[0] as { pitch: number }).pitch = 99
    expect(m.wrongPresses()[0]).toEqual({ pitch: 60, atS: 1 })
  })
})

describe('markWrong', () => {
  it('counts a wrong key without touching any note, even one of the same pitch that is close by', () => {
    const m = createMatcher([n('a', 60, 1)])
    m.markWrong(60, 0.9)
    expect(m.summary()).toMatchObject({ hit: 0, wrong: 1, waiting: 1 })
    expect(m.results()[0].status).toBe('waiting')
    expect(m.wrongPresses()).toEqual([{ pitch: 60, atS: 0.9 }])
  })

  it('ignores a pitch or time that is not usable', () => {
    const m = createMatcher([])
    m.markWrong(5, 1)
    m.markWrong(60, NaN)
    expect(m.summary().wrong).toBe(0)
  })
})

describe('speed', () => {
  it('a full pass over 5000 notes takes under 250 ms (loose, for slow machines)', () => {
    const notes: MatchNote[] = []
    for (let i = 0; i < 5000; i++) notes.push(n(`n${i}`, 40 + (i % 12), i * 0.1))
    const m = createMatcher(notes)
    const t0 = performance.now()
    for (let i = 0; i < 5000; i++) {
      if (i % 5 !== 0) m.press(40 + (i % 12), i * 0.1 + 0.02)
      m.tick(i * 0.1)
    }
    m.tick(1e6)
    m.summary()
    m.results()
    const dt = performance.now() - t0
    expect(dt).toBeLessThan(250)
    expect(m.summary()).toMatchObject({ total: 5000, hit: 4000, missed: 1000, waiting: 0 })
  })
})

describe('matchNotesFor', () => {
  it('builds match notes from a song and its timed notes', () => {
    const song: Song = {
      formatVersion: 1,
      id: 's',
      title: 'T',
      keyFifths: 0,
      measures: [{ index: 0, start: 0, timeSignature: { beats: 4, beatUnit: 4 } }],
      tempos: [{ start: 0, bpm: 120 }],
      notes: [
        { id: 'x', pitch: 60, start: 1, duration: 2, hand: 'right' },
        { id: 'y', pitch: 48, start: 0, duration: 1, hand: 'left' }
      ],
      source: { kind: 'midi', fileName: 'a.mid' }
    }
    const out = matchNotesFor(song, songNotesInSeconds(song))
    expect(out).toEqual([
      { id: 'y', pitch: 48, startS: 0, durationS: 0.5, hand: 'left' },
      { id: 'x', pitch: 60, startS: 0.5, durationS: 1, hand: 'right' }
    ])
  })
})

describe('hitWindowS', () => {
  it('is 0.3 s at 100 bpm (half a beat is 0.3 s)', () => {
    expect(hitWindowS(0.6)).toBeCloseTo(0.3, 12)
  })
  it('stays at the 0.3 s cap for slow beats', () => {
    expect(hitWindowS(1.2)).toBe(DEFAULT_WINDOW_S)
    expect(hitWindowS(10)).toBe(DEFAULT_WINDOW_S)
  })
  it('is half a beat for fast songs: 200 bpm gives 0.15 s', () => {
    expect(hitWindowS(0.3)).toBeCloseTo(0.15, 12)
  })
  it('never goes under 0.1 s', () => {
    expect(hitWindowS(0.2)).toBeCloseTo(0.1, 12)
    expect(hitWindowS(0.1)).toBe(0.1)
    expect(hitWindowS(0.01)).toBe(0.1)
  })
  it('gives 0.3 s for no beat, zero, negative or non-finite beats', () => {
    expect(hitWindowS(undefined)).toBe(0.3)
    expect(hitWindowS(0)).toBe(0.3)
    expect(hitWindowS(-1)).toBe(0.3)
    expect(hitWindowS(Number.NaN)).toBe(0.3)
    expect(hitWindowS(Number.POSITIVE_INFINITY)).toBe(0.3)
  })
})
