import { describe, expect, it } from 'vitest'
import type { RunDetail } from './history'
import type { NoteResult, WrongPress } from './matching'
import { buildReplay, detailFromMatcher, OLD_RUN_WORDS, summaryWords, type Mark } from './replay'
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
    const { lanes } = buildReplay(song, { notes: [], wrong: [{ p: 62, t: 1.25 }] }, 100)
    expect(lanes.played).toHaveLength(1)
    expect(lanes.played[0]).toMatchObject({ pitch: 62, startS: 1.25, wrong: true })
    expect(lanes.played[0].endS).toBeCloseTo(1.45, 6)
  })

  it('stretches every time to the run tempo: half speed doubles the seconds', () => {
    const detail: RunDetail = { notes: [{ id: 'a', s: 'hit', d: 0.2 }], wrong: [{ p: 62, t: 1 }] }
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
      wrong: [{ p: 62, t: 1.2 }]
    }
    const { marks } = buildReplay(song, detail, 100)
    expect(marks).toEqual([
      { kind: 'early', atS: 0, pitch: 64, noteId: 'a', words: 'E4 was early by 0.15 s.' },
      { kind: 'late', atS: 0.5, pitch: 62, noteId: 'b', words: 'D4 was late by 0.2 s.' },
      { kind: 'missed', atS: 1, pitch: 60, noteId: 'c', words: 'You did not play C4 here.' },
      { kind: 'wrong', atS: 1.2, pitch: 62, words: 'You played D4, the song had no D4 here.' }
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

describe('summaryWords', () => {
  const mark = (kind: Mark['kind']): Mark => ({ kind, atS: 0, pitch: 60, words: '' })
  it('counts each kind in plain words', () => {
    const marks = [mark('missed'), mark('missed'), mark('missed'), mark('late'), mark('late'), mark('wrong')]
    expect(summaryWords(marks)).toBe('3 notes missed, 2 late, 1 wrong key.')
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
