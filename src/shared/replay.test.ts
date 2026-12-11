import { describe, expect, it } from 'vitest'
import type { RunDetail } from './history'
import type { NoteResult, WrongPress } from './matching'
import { buildReplay, detailFromMatcher, MARK_GLYPH, MARK_WORDS, OLD_RUN_WORDS, summaryWords, type Mark } from './replay'
import type { Note, Song } from './song/types'

describe('detailFromMatcher', () => {
  it('turns hits and misses into notes, keeping the delta of a hit', () => {
    const results: NoteResult[] = [
      { id: 'a', status: 'hit', timing: 'early', deltaS: -0.15 },
      { id: 'b', status: 'missed' }
    ]
    expect(detailFromMatcher(results, [])).toEqual({
      notes: [{ id: 'a', s: 'hit', d: -0.15 }, { id: 'b', s: 'missed' }],
      wrong: []
    })
  })

  it('leaves out d when the result has no delta (Learn), and skips notes still waiting', () => {
    const results: NoteResult[] = [
      { id: 'a', status: 'hit' },
      { id: 'w', status: 'waiting' }
    ]
    expect(detailFromMatcher(results, []).notes).toEqual([{ id: 'a', s: 'hit' }])
  })

  it('leaves every d out when deltas are not wanted (Learn credits notes at their own start)', () => {
    const results: NoteResult[] = [{ id: 'a', status: 'hit', timing: 'on-time', deltaS: 0 }]
    expect(detailFromMatcher(results, [], false).notes).toEqual([{ id: 'a', s: 'hit' }])
  })

  it('turns wrong presses into pitch and time', () => {
    const wrong: WrongPress[] = [{ pitch: 62, atS: 1.5 }]
    expect(detailFromMatcher([], wrong).wrong).toEqual([{ p: 62, t: 1.5 }])
  })

  it('rounds times to a thousandth of a second', () => {
    const detail = detailFromMatcher([{ id: 'a', status: 'hit', deltaS: 0.123456 }], [{ pitch: 60, atS: 2.34567 }])
    expect(detail.notes[0].d).toBe(0.123)
    expect(detail.wrong[0].t).toBe(2.346)
  })
})

// 120 beats a minute: one beat is half a second.
function note(id: string, pitch: number, start: number, hand: 'left' | 'right' = 'right', finger?: 1 | 2): Note {
  return { id, pitch, start, duration: 1, hand, ...(finger ? { finger } : {}) }
}
const song: Song = {
  formatVersion: 1,
  id: 's',
  title: 'T',
  keyFifths: 0,
  measures: [{ index: 0, start: 0, timeSignature: { beats: 4, beatUnit: 4 } }],
  tempos: [{ start: 0, bpm: 120 }],
  notes: [note('a', 64, 0, 'right', 2), note('b', 62, 1), note('c', 60, 2, 'left'), note('d', 67, 3)],
  source: { kind: 'midi', fileName: 'x.mid' }
}

describe('buildReplay', () => {
  it('puts every song note in the correct lane, in seconds', () => {
    const { lanes, durationS } = buildReplay(song, { notes: [], wrong: [] }, 100)
    expect(lanes.correct.map((n) => [n.id, n.pitch, n.hand, n.startS, n.endS])).toEqual([
      ['a', 64, 'right', 0, 0.5],
      ['b', 62, 'right', 0.5, 1],
      ['c', 60, 'left', 1, 1.5],
      ['d', 67, 'right', 1.5, 2]
    ])
    expect(lanes.correct[0].finger).toBe(2)
    expect(lanes.played).toEqual([])
    expect(durationS).toBe(2)
  })

  it('draws a hit note at its start plus its delta with the same length, and no counterpart for a missed note', () => {
    const detail: RunDetail = { notes: [{ id: 'a', s: 'hit', d: 0.2 }, { id: 'b', s: 'missed' }, { id: 'c', s: 'hit' }], wrong: [] }
    const { lanes } = buildReplay(song, detail, 100)
    expect(lanes.played.map((n) => [n.id, n.startS, n.endS])).toEqual([
      ['a', 0.2, 0.7],
      ['c', 1, 1.5]
    ])
  })

  it('makes each wrong press a short 0.2 s played note marked wrong', () => {
    const { lanes } = buildReplay(song, { notes: [], wrong: [{ p: 65, t: 1.25 }] }, 100)
    expect(lanes.played).toHaveLength(1)
    expect(lanes.played[0]).toMatchObject({ pitch: 65, startS: 1.25, wrong: true, press: 'wrong' })
    expect(lanes.played[0].endS).toBeCloseTo(1.45, 6)
  })

  it('stretches every time to the run tempo: half speed doubles the seconds', () => {
    const detail: RunDetail = { notes: [{ id: 'a', s: 'hit', d: 0.2 }], wrong: [{ p: 65, t: 1 }] }
    const { lanes, durationS } = buildReplay(song, detail, 50)
    expect(lanes.correct[1]).toMatchObject({ startS: 1, endS: 2 })
    expect(lanes.played.find((n) => n.id === 'a')).toMatchObject({ startS: 0.4, endS: 1.4 })
    expect(lanes.played.find((n) => n.wrong)?.startS).toBe(2)
    expect(durationS).toBe(4)
  })

  it('uses 100 percent when the tempo is not a positive number', () => {
    for (const bad of [0, -5, NaN, Infinity]) {
      expect(buildReplay(song, undefined, bad).lanes.correct[1].startS).toBe(0.5)
    }
  })

  it('marks missed, early, late and wrong with plain words, in time order', () => {
    const detail: RunDetail = {
      notes: [
        { id: 'a', s: 'hit', d: -0.15 },
        { id: 'b', s: 'hit', d: 0.2 },
        { id: 'c', s: 'missed' },
        { id: 'd', s: 'hit', d: 0.05 }
      ],
      wrong: [{ p: 65, t: 1.2 }]
    }
    const { marks } = buildReplay(song, detail, 100)
    expect(marks).toEqual([
      { kind: 'early', atS: 0, pitch: 64, noteId: 'a', words: 'E4 was early by 0.15 seconds.' },
      { kind: 'late', atS: 0.5, pitch: 62, noteId: 'b', words: 'D4 was late by 0.2 seconds.' },
      { kind: 'missed', atS: 1, pitch: 60, noteId: 'c', words: 'You did not play C4 here.' },
      { kind: 'wrong', atS: 1.2, pitch: 65, words: 'You played F4; the song wanted C4 here.' }
    ])
  })

  it('does not mark a hit exactly at the 0.12 s on-time window, but marks one just past it', () => {
    const detail: RunDetail = { notes: [{ id: 'a', s: 'hit', d: 0.12 }, { id: 'b', s: 'hit', d: -0.121 }], wrong: [] }
    expect(buildReplay(song, detail, 100).marks.map((m) => m.kind)).toEqual(['early'])
  })

  it('ignores a detail note that is not in the song, and gives no marks or played notes without detail', () => {
    const odd = buildReplay(song, { notes: [{ id: 'zzz', s: 'missed' }, { id: 'zzz2', s: 'hit', d: 1 }], wrong: [] }, 100)
    expect(odd.marks).toEqual([])
    expect(odd.lanes.played).toEqual([])
    const none = buildReplay(song, undefined, 100)
    expect(none.marks).toEqual([])
    expect(none.lanes.played).toEqual([])
    expect(none.lanes.correct).toHaveLength(4)
  })

  it('makes a duration that covers a late played note', () => {
    const { durationS } = buildReplay(song, { notes: [{ id: 'd', s: 'hit', d: 0.3 }], wrong: [] }, 100)
    expect(durationS).toBeCloseTo(2.3, 6)
  })

  it('never throws for a damaged detail', () => {
    const bad = { notes: [null, { id: 5 }, { id: 'a', s: 'hit', d: 'x' }], wrong: [null, { p: 'x', t: 1 }] } as unknown as RunDetail
    expect(() => buildReplay(song, bad, 100)).not.toThrow()
    expect(() => buildReplay(song, { notes: 3, wrong: 4 } as unknown as RunDetail, 100)).not.toThrow()
  })
})

describe('buildReplay: words for a wrong key', () => {
  const wrongMark = (p: number, t: number, tempo = 100) => buildReplay(song, { notes: [], wrong: [{ p, t }] }, tempo).marks[0]!
  it('says a key of a note that comes within a second was too early, with the seconds', () => {
    // D4 (62) is in the song from 0.5 s: a press of it at 0.2 s came 0.3 s early.
    expect(wrongMark(62, 0.2)).toMatchObject({ kind: 'early', words: 'You played D4 0.3 seconds early.' })
  })
  it('says a key of a note that has only just gone by was too late, with the seconds since it began', () => {
    expect(wrongMark(62, 1.3)).toMatchObject({ kind: 'late', words: 'You played D4 0.8 seconds late.' })
  })
  it('calls any press under 0 early, before the song started, even for a key the song does not open with', () => {
    expect(wrongMark(62, -0.3)).toMatchObject({ kind: 'early', words: 'You played D4 before the song started.' })
    expect(wrongMark(65, -0.5)).toMatchObject({ kind: 'early', words: 'You played F4 before the song started.' })
  })
  it('names the note the song wanted when one is within half a second', () => {
    expect(wrongMark(65, 0.1).words).toBe('You played F4; the song wanted E4 here.')
    expect(wrongMark(59, 1.2).words).toBe('You played B3; the song wanted C4 here.')
  })
  it('says there is no note when none is near', () => {
    expect(wrongMark(70, 5)).toMatchObject({ kind: 'wrong', words: 'You played A♯4 where the song has no note.' })
  })
  it('judges in the song seconds, so half speed finds the same note, and says the seconds of the run', () => {
    expect(wrongMark(62, 0.4, 50)).toMatchObject({ kind: 'early', words: 'You played D4 0.2 seconds early.' })
  })
  it('writes seconds in full and one second in the singular', () => {
    const detail: RunDetail = { notes: [{ id: 'a', s: 'hit', d: 1 }, { id: 'b', s: 'hit', d: -0.3 }], wrong: [] }
    expect(buildReplay(song, detail, 100).marks.map((m) => m.words)).toEqual(['E4 was late by 1 second.', 'D4 was early by 0.3 seconds.'])
  })
  it('says a press of a key that a hit note still sounds is a wrong key played again', () => {
    const r = buildReplay(song, { notes: [{ id: 'b', s: 'hit', d: 0 }], wrong: [{ p: 62, t: 0.7 }] }, 100)
    expect(r.marks.find((m) => m.pitch === 62 && m.kind !== 'missed' && m.words.includes('again'))).toMatchObject({
      kind: 'wrong',
      words: 'You played D4 again while it was still sounding.'
    })
    expect(r.lanes.played.find((n) => n.id === 'wrong-0')).toMatchObject({ press: 'wrong', wrong: true })
  })
})

describe('buildReplay: the hand of a press that is not a note', () => {
  const handOf = (p: number, t: number) => buildReplay(song, { notes: [], wrong: [{ p, t }] }, 100).lanes.played[0]!.hand
  it('takes the hand of the song note an early or late press matches, not the split of the keyboard', () => {
    // C4 (60) is a left-hand note of the song; the keyboard split would say right.
    expect(handOf(60, 0.5)).toBe('left')
    expect(handOf(60, 1.7)).toBe('left')
    expect(handOf(60, -0.2)).toBe('left')
  })
  it('takes the hand of the note the song wanted for a true wrong key', () => {
    expect(handOf(61, 1.2)).toBe('left')
  })
  it('falls back to the split of the keyboard when the song has no note near', () => {
    expect(handOf(70, 5)).toBe('right')
    expect(handOf(50, 5)).toBe('left')
  })
})

describe('buildReplay: a press too late for a missed note', () => {
  const detail: RunDetail = { notes: [{ id: 'b', s: 'missed' }], wrong: [{ p: 62, t: 1.1 }] }
  it('makes one late mark and no missed mark, counted once', () => {
    const { marks } = buildReplay(song, detail, 100)
    expect(marks).toHaveLength(1)
    expect(marks[0]).toMatchObject({ kind: 'late', pitch: 62, noteId: 'b', words: 'D4 was 0.6 seconds late, too late to count.' })
    expect(summaryWords(marks)).toBe('1 late.')
  })
  it('still draws the press as a late played note', () => {
    expect(buildReplay(song, detail, 100).lanes.played[0]).toMatchObject({ press: 'late' })
  })
  it('keeps the missed mark when the press was of another key', () => {
    const r = buildReplay(song, { notes: [{ id: 'b', s: 'missed' }], wrong: [{ p: 70, t: 1.1 }] }, 100)
    expect(r.marks.map((m) => m.kind).sort()).toEqual(['missed', 'wrong'])
  })
})

describe('buildReplay: a key pressed again just after a hit note ended', () => {
  const detail: RunDetail = { notes: [{ id: 'b', s: 'hit', d: 0 }], wrong: [{ p: 62, t: 1.3 }] }
  it('is played again, not late', () => {
    const r = buildReplay(song, detail, 100)
    expect(r.marks).toHaveLength(1)
    expect(r.marks[0]).toMatchObject({ kind: 'again', pitch: 62, words: 'You played D4 again, just after it ended.' })
    expect(r.lanes.played.find((n) => n.id === 'wrong-0')).toMatchObject({ press: 'again' })
    expect(r.lanes.played.find((n) => n.id === 'wrong-0')!.wrong).toBeUndefined()
  })
  it('is played again at 0.5 s after the note ended and late a hair after, in the song seconds', () => {
    // D4 ends at 1.0 s.
    const at = (t: number) => buildReplay(song, { notes: [{ id: 'b', s: 'hit', d: 0 }], wrong: [{ p: 62, t }] }, 100).marks[0]!.kind
    expect(at(1.5)).toBe('again')
    expect(at(1.501)).toBe('wrong')
  })
  it('is counted in words of its own', () => {
    expect(summaryWords(buildReplay(song, detail, 100).marks)).toBe('1 played again.')
  })
})

describe('buildReplay: a second late press of a merged missed note', () => {
  const detail: RunDetail = { notes: [{ id: 'b', s: 'missed' }], wrong: [{ p: 62, t: 1.1 }, { p: 62, t: 1.3 }] }
  it('adds no second late mark', () => {
    const { marks } = buildReplay(song, detail, 100)
    expect(marks.filter((m) => m.kind === 'late')).toHaveLength(1)
    expect(marks.filter((m) => m.kind === 'missed')).toHaveLength(0)
    expect(marks.map((m) => m.kind).sort()).toEqual(['again', 'late'])
  })
  it('says it in words that stand alone, since a Learn run hides the late press', () => {
    const again = buildReplay(song, detail, 100).marks.find((m) => m.kind === 'again')!
    expect(again.words).toBe('You played D4 again.')
  })
})

describe('buildReplay: an early or late press is a played note, not a wrong key', () => {
  const played = (p: number, t: number) => buildReplay(song, { notes: [], wrong: [{ p, t }] }, 100).lanes.played[0]!
  it('draws an early press as a normal played note carrying the early kind, with no cross', () => {
    expect(played(62, 0.2)).toMatchObject({ pitch: 62, press: 'early' })
    expect(played(62, 0.2).wrong).toBeUndefined()
  })
  it('draws a late press the same way with the late kind', () => {
    expect(played(62, 1.3)).toMatchObject({ press: 'late' })
    expect(played(62, 1.3).wrong).toBeUndefined()
  })
  it('keeps the cross for a real wrong key only', () => {
    expect(played(70, 5)).toMatchObject({ press: 'wrong', wrong: true })
  })
  it('agrees with the mark of the same press', () => {
    for (const [p, t] of [[62, 0.2], [62, 1.3], [70, 5], [65, -1]] as const) {
      const r = buildReplay(song, { notes: [], wrong: [{ p, t }] }, 100)
      expect(r.lanes.played[0]!.press).toBe(r.marks[0]!.kind)
    }
  })
})

describe('the shapes of the marks', () => {
  it('has one word and one glyph for each kind, the same everywhere', () => {
    expect(MARK_WORDS).toEqual({ missed: 'Missed', early: 'Early', late: 'Late', again: 'Played again', wrong: 'Wrong key' })
    expect(MARK_GLYPH).toEqual({ early: '◂', late: '▸', again: '↻', wrong: '✕' })
  })
})

describe('summaryWords', () => {
  const mark = (kind: Mark['kind']): Mark => ({ kind, atS: 0, pitch: 60, words: '' })
  it('counts each kind in plain words', () => {
    const marks = [mark('missed'), mark('missed'), mark('missed'), mark('late'), mark('late'), mark('again'), mark('wrong')]
    expect(summaryWords(marks)).toBe('3 notes missed, 2 late, 1 played again, 1 wrong key.')
  })
  it('uses the singular and lists early notes', () => {
    expect(summaryWords([mark('missed'), mark('early'), mark('wrong'), mark('wrong')])).toBe('1 note missed, 1 early, 2 wrong keys.')
  })
  it('says so when there is nothing to mark', () => {
    expect(summaryWords([])).toBe('No mistakes.')
  })
  it('has the sentence for a run saved before replays', () => {
    expect(OLD_RUN_WORDS).toBe('This run was saved before replays existed.')
  })
})
