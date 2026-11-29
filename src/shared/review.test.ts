import { describe, expect, it } from 'vitest'
import {
  addNote,
  barAtBeat,
  barRange,
  buildDraft,
  canRedo,
  canUndo,
  createHistory,
  draftFromSong,
  deleteNote,
  lengthName,
  lengthWithBeats,
  lineSong,
  noteName,
  notesOfLine,
  nudgePitch,
  pushHistory,
  redoDraft,
  redoHistory,
  setDuration,
  setHand,
  setPitch,
  soundingAtBeat,
  stepDuration,
  undoDraft,
  undoHistory,
  unsureNotes,
  type Draft
} from './review'
import type { LineReading, ReadItem, ReadMeasure } from './scanResult'
import { validateSong } from './song'
import { songToMusicXml } from './song/toMusicXml'

const META = { id: 'scan-1', title: 'Test piece', fileName: 'scan.pdf' }

function note(pitch: string, start: number, duration: number, extra: Partial<ReadItem> = {}) {
  return { kind: 'note', pitches: [pitch], start, duration, ...extra } as ReadItem
}

function bar(number: number, items: ReadItem[]): ReadMeasure {
  return { number, voices: [{ voice: 1, items }] }
}

function reading(
  treble: ReadMeasure[],
  bass: ReadMeasure[] = [],
  extra: Partial<LineReading> = {}
): LineReading {
  const staves: LineReading['staves'] = [{ staff: 'treble', measures: treble }]
  if (bass.length > 0) staves.push({ staff: 'bass', measures: bass })
  return {
    clef: { treble: 'treble', bass: 'bass' },
    keyFifths: 0,
    startMeasure: 1,
    measureCount: treble.length,
    staves,
    ...extra
  }
}

// Two bars of 4/4. Bar 1: C4 (sure), E4 (unsure). Bar 2: G4. Left hand: C3 whole note in bar 1.
function sample(): Draft {
  return buildDraft(
    [
      {
        page: 1,
        line: 1,
        reading: reading(
          [
            bar(1, [note('C4', 0, 2), note('E4', 2, 2, { unsure: 'blurry' })]),
            bar(2, [note('G4', 0, 4)])
          ],
          [bar(1, [note('C3', 0, 4)]), bar(2, [])]
        )
      }
    ],
    META
  )
}

const idOf = (d: Draft, pitch: number) => d.song.notes.find((n) => n.pitch === pitch)!.id
const byId = (d: Draft, id: string) => d.song.notes.find((n) => n.id === id)

function expectValid(d: Draft) {
  const r = validateSong(d.song)
  expect(r.ok ? [] : r.errors).toEqual([])
}

describe('buildDraft', () => {
  it('joins the lines into a valid song and a span per line with its page and line', () => {
    const d = buildDraft(
      [
        { page: 1, line: 1, reading: reading([bar(1, [note('C4', 0, 4)])]) },
        { page: 1, line: 2, reading: reading([bar(2, [note('D4', 0, 4)])]) }
      ],
      META
    )
    expectValid(d)
    expect(d.lines).toEqual([
      { page: 1, line: 1, startBeat: 0, endBeat: 4, firstMeasure: 0, lastMeasure: 0 },
      { page: 1, line: 2, startBeat: 4, endBeat: 8, firstMeasure: 1, lastMeasure: 1 }
    ])
  })

  it('puts a bar cut by a line break in both lines', () => {
    const d = buildDraft(
      [
        {
          page: 1,
          line: 1,
          reading: reading([bar(1, [note('C4', 0, 4)]), bar(2, [note('D4', 0, 2)])], [], {
            endsMidMeasure: true
          })
        },
        {
          page: 2,
          line: 1,
          reading: reading([bar(2, [note('E4', 0, 2)]), bar(3, [note('F4', 0, 4)])], [], {
            startsMidMeasure: true
          })
        }
      ],
      META
    )
    expect(d.lines.map((l) => [l.firstMeasure, l.lastMeasure])).toEqual([
      [0, 1],
      [1, 2]
    ])
    const first = notesOfLine(d, 0).map((g) => g.measure)
    const second = notesOfLine(d, 1).map((g) => g.measure)
    expect(first).toEqual([0, 1])
    expect(second).toEqual([1, 2])
  })

  it('leaves out a reading with no bars', () => {
    const d = buildDraft(
      [
        { page: 1, line: 1, reading: reading([], [], { measureCount: 0, staves: [] }) },
        { page: 1, line: 2, reading: reading([bar(1, [note('C4', 0, 4)])]) }
      ],
      META
    )
    expect(d.lines).toHaveLength(1)
    expect(d.lines[0].line).toBe(2)
  })

  it('gives an empty draft a valid song and no lines', () => {
    const d = buildDraft([], META)
    expectValid(d)
    expect(d.lines).toEqual([])
  })
})

describe('noteName', () => {
  it('names notes with sharps and the octave', () => {
    expect(noteName(60)).toBe('C4')
    expect(noteName(61)).toBe('C#4')
    expect(noteName(21)).toBe('A0')
    expect(noteName(108)).toBe('C8')
  })

  it('names black keys with flats when asked, and leaves white keys alone', () => {
    expect(noteName(61, true)).toBe('Db4')
    expect(noteName(70, true)).toBe('Bb4')
    expect(noteName(66, true)).toBe('Gb4')
    expect(noteName(60, true)).toBe('C4')
    expect(noteName(61, false)).toBe('C#4')
  })
})

describe('lengthName', () => {
  it('names the usual note values', () => {
    expect(lengthName(1)).toBe('quarter')
    expect(lengthName(4)).toBe('whole')
    expect(lengthName(0.125)).toBe('thirty-second')
  })

  it('names triplets instead of showing a long decimal', () => {
    expect(lengthName(1 / 3)).toBe('triplet eighth')
    expect(lengthName(2 / 3)).toBe('triplet quarter')
    expect(lengthName(1 / 6)).toBe('triplet sixteenth')
    expect(lengthName(4 / 3)).toBe('triplet half')
  })

  it('rounds a length it has no name for', () => {
    expect(lengthName(0.43333333)).toBe('0.43 beats')
    expect(lengthName(5)).toBe('5 beats')
  })
})

describe('lengthWithBeats', () => {
  it('adds the number of beats', () => {
    expect(lengthWithBeats(1)).toBe('quarter (1 beat)')
    expect(lengthWithBeats(4)).toBe('whole (4 beats)')
    expect(lengthWithBeats(1.5)).toBe('dotted quarter (1.5 beats)')
    expect(lengthWithBeats(0.5)).toBe('eighth (0.5 beats)')
  })

  it('names a triplet with its beats rounded', () => {
    expect(lengthWithBeats(1 / 3)).toBe('triplet eighth (0.33 beats)')
  })

  it('does not say the beats twice for an unnamed length', () => {
    expect(lengthWithBeats(5)).toBe('5 beats')
  })
})

describe('setPitch and nudgePitch', () => {
  it('sets the pitch and marks the note as checked', () => {
    const d = sample()
    const id = idOf(d, 64)
    const e = setPitch(d, id, 66)
    expect(byId(e, id)).toMatchObject({ pitch: 66, confidence: 1 })
    expect(byId(d, id)).toMatchObject({ pitch: 64, confidence: 0.4 })
    expectValid(e)
  })

  it('keeps the printed finger source', () => {
    const d = buildDraft(
      [{ page: 1, line: 1, reading: reading([bar(1, [note('C4', 0, 4, { finger: [3] })])]) }],
      META
    )
    const e = setPitch(d, 'n1', 62)
    expect(byId(e, 'n1')).toMatchObject({ finger: 3, fingerSource: 'printed' })
  })

  it('ignores a pitch outside the piano or an unknown id', () => {
    const d = sample()
    expect(setPitch(d, idOf(d, 64), 20)).toBe(d)
    expect(setPitch(d, idOf(d, 64), 109)).toBe(d)
    expect(setPitch(d, idOf(d, 64), 60.5)).toBe(d)
    expect(setPitch(d, 'nope', 60)).toBe(d)
  })

  it('moves by semitones and refuses to leave the piano', () => {
    const d = sample()
    const id = idOf(d, 60)
    expect(byId(nudgePitch(d, id, 12), id)!.pitch).toBe(72)
    expect(byId(nudgePitch(d, id, -1), id)!.pitch).toBe(59)
    const low = setPitch(d, id, 21)
    expect(nudgePitch(low, id, -1)).toBe(low)
  })

  it('keeps the notes in song order', () => {
    const d = sample()
    const id = idOf(d, 64)
    const e = setPitch(d, id, 50)
    const starts = e.song.notes.map((n) => n.start)
    expect(starts).toEqual([...starts].sort((a, b) => a - b))
  })
})

describe('setHand', () => {
  it('changes the hand and marks the note as checked', () => {
    const d = sample()
    const id = idOf(d, 64)
    const e = setHand(d, id, 'left')
    expect(byId(e, id)).toMatchObject({ hand: 'left', confidence: 1 })
    expectValid(e)
  })

  it('ignores an unknown id', () => {
    const d = sample()
    expect(setHand(d, 'nope', 'left')).toBe(d)
  })
})

describe('setDuration and stepDuration', () => {
  it('sets the length', () => {
    const d = sample()
    const id = idOf(d, 64)
    expect(byId(setDuration(d, id, 1.5), id)).toMatchObject({ duration: 1.5, confidence: 1 })
  })

  it('refuses a length of 0 or less or not a number', () => {
    const d = sample()
    const id = idOf(d, 64)
    expect(setDuration(d, id, 0)).toBe(d)
    expect(setDuration(d, id, -1)).toBe(d)
    expect(setDuration(d, id, Number.NaN)).toBe(d)
  })

  it('steps longer and shorter along the note values', () => {
    const d = sample()
    const id = idOf(d, 64) // 2 beats
    const longer = stepDuration(d, id, 1)
    expect(byId(longer, id)!.duration).toBe(3)
    expect(byId(stepDuration(longer, id, 1), id)!.duration).toBe(4)
    expect(byId(stepDuration(d, id, -1), id)!.duration).toBe(1.5)
  })

  it('goes to the next step from a length between steps', () => {
    const d = setDuration(sample(), idOf(sample(), 64), 1.25)
    const id = idOf(d, 64)
    expect(byId(stepDuration(d, id, 1), id)!.duration).toBe(1.5)
    expect(byId(stepDuration(d, id, -1), id)!.duration).toBe(1)
  })

  it('stops at the longest and the shortest value', () => {
    const d = sample()
    const id = idOf(d, 60)
    const whole = setDuration(d, id, 4)
    expect(stepDuration(whole, id, 1)).toBe(whole)
    const tiny = setDuration(d, id, 0.125)
    expect(stepDuration(tiny, id, -1)).toBe(tiny)
  })
})

describe('deleteNote', () => {
  it('removes the note and leaves the rest alone', () => {
    const d = sample()
    const id = idOf(d, 64)
    const e = deleteNote(d, id)
    expect(e.song.notes).toHaveLength(d.song.notes.length - 1)
    expect(byId(e, id)).toBeUndefined()
    expectValid(e)
  })

  it('ignores an unknown id', () => {
    const d = sample()
    expect(deleteNote(d, 'nope')).toBe(d)
  })

  it('never gives a deleted id to a new note', () => {
    const d = sample()
    const last = d.song.notes.map((n) => n.id).sort()[d.song.notes.length - 1]
    const e = deleteNote(d, last)
    const { draft, id } = addNote(e, { afterId: idOf(e, 60) })
    expect(id).not.toBe(last)
    expect(draft.song.notes.map((n) => n.id)).not.toContain(last)
  })
})

describe('addNote', () => {
  it('adds a C4 quarter note after the given note, same hand, and reports its id', () => {
    const d = sample()
    const after = idOf(d, 60) // right hand, starts 0, 2 beats long
    const { draft, id } = addNote(d, { afterId: after })
    const added = byId(draft, id!)!
    expect(added).toMatchObject({
      pitch: 60,
      hand: 'right',
      start: 2,
      duration: 1,
      confidence: 1
    })
    expect(draft.song.notes).toHaveLength(d.song.notes.length + 1)
    expectValid(draft)
  })

  it('adds at the end of the bar notes of a hand when given a bar and a hand', () => {
    const d = sample()
    const { draft, id } = addNote(d, { measure: 0, hand: 'right' })
    // The right hand notes in bar 0 end at beat 4, so it is pulled back to fit inside the bar.
    expect(byId(draft, id!)).toMatchObject({ hand: 'right', start: 3, duration: 1 })
    const empty = addNote(d, { measure: 1, hand: 'left' })
    expect(byId(empty.draft, empty.id!)).toMatchObject({ hand: 'left', start: 4 })
    expectValid(empty.draft)
  })

  it('starts inside the bar when the notes stop early', () => {
    const d = deleteNote(sample(), idOf(sample(), 64))
    const { draft, id } = addNote(d, { measure: 0, hand: 'right' })
    expect(byId(draft, id!)!.start).toBe(2)
  })

  it('gives each new note its own id', () => {
    const d = sample()
    const a = addNote(d, { measure: 1, hand: 'right' })
    const b = addNote(a.draft, { measure: 1, hand: 'right' })
    expect(a.id).not.toBe(b.id)
    expectValid(b.draft)
  })

  it('does nothing for an unknown note or bar', () => {
    const d = sample()
    expect(addNote(d, { afterId: 'nope' })).toEqual({ draft: d, id: undefined })
    expect(addNote(d, { measure: 9, hand: 'right' })).toEqual({ draft: d, id: undefined })
  })
})

describe('notesOfLine', () => {
  it('skips bars the song does not have instead of throwing', () => {
    const d = sample()
    const broken: Draft = { ...d, lines: [{ ...d.lines[0], firstMeasure: 1, lastMeasure: 5 }] }
    expect(notesOfLine(broken, 0).map((g) => g.measure)).toEqual([1])
  })

  it('groups by bar and hand and sorts by time then pitch', () => {
    const d = sample()
    const groups = notesOfLine(d, 0)
    expect(groups.map((g) => g.measure)).toEqual([0, 1])
    expect(groups[0].right.map((n) => n.pitch)).toEqual([60, 64])
    expect(groups[0].left.map((n) => n.pitch)).toEqual([48])
    expect(groups[1].right.map((n) => n.pitch)).toEqual([67])
    expect(groups[1].left).toEqual([])
  })

  it('gives nothing for a line that does not exist', () => {
    expect(notesOfLine(sample(), 5)).toEqual([])
  })
})

describe('unsureNotes', () => {
  it('lists notes below full confidence in song order with their line', () => {
    const d = buildDraft(
      [
        { page: 1, line: 1, reading: reading([bar(1, [note('C4', 0, 4, { unsure: 'x' })])]) },
        { page: 1, line: 2, reading: reading([bar(2, [note('D4', 0, 4, { unsure: 'y' })])]) }
      ],
      META
    )
    expect(unsureNotes(d).map((u) => [u.note.pitch, u.lineIndex])).toEqual([
      [60, 0],
      [62, 1]
    ])
  })

  it('drops a note once it is edited', () => {
    const d = sample()
    expect(unsureNotes(d)).toHaveLength(1)
    expect(unsureNotes(setPitch(d, idOf(d, 64), 65))).toHaveLength(0)
  })
})

describe('History', () => {
  it('undoes and redoes', () => {
    let h = createHistory('a')
    h = pushHistory(h, 'b')
    h = pushHistory(h, 'c')
    expect(h.present).toBe('c')
    h = undoHistory(h)
    expect(h.present).toBe('b')
    h = undoHistory(h)
    expect(h.present).toBe('a')
    expect(canUndo(h)).toBe(false)
    expect(undoHistory(h)).toBe(h)
    h = redoHistory(h)
    expect(h.present).toBe('b')
    expect(canRedo(h)).toBe(true)
  })

  it('drops the redo list when something new is pushed', () => {
    let h = pushHistory(createHistory('a'), 'b')
    h = undoHistory(h)
    h = pushHistory(h, 'c')
    expect(canRedo(h)).toBe(false)
    expect(redoHistory(h)).toBe(h)
  })

  it('does not record a push of the same value', () => {
    const h = createHistory('a')
    expect(pushHistory(h, 'a')).toBe(h)
  })

  it('keeps at most 200 undo steps', () => {
    let h = createHistory(0)
    for (let i = 1; i <= 250; i++) h = pushHistory(h, i)
    let steps = 0
    while (canUndo(h)) {
      h = undoHistory(h)
      steps++
    }
    expect(steps).toBe(200)
    expect(h.present).toBe(50)
  })
})

describe('ids after undo', () => {
  it('does not reuse an id when you add, undo and add again', () => {
    const d = sample()
    const first = addNote(d, { measure: 1, hand: 'right' })
    let h = pushHistory(createHistory(d), first.draft)
    h = undoDraft(h)
    const second = addNote(h.present, { measure: 1, hand: 'right' })
    expect(second.id).not.toBe(first.id)
    h = pushHistory(h, second.draft)
    h = undoDraft(undoDraft(h))
    h = redoDraft(h)
    const third = addNote(h.present, { measure: 1, hand: 'right' })
    expect(third.id).not.toBe(first.id)
    expect(third.id).not.toBe(second.id)
  })

  it('still goes back to the earlier notes', () => {
    const d = sample()
    const h = undoDraft(pushHistory(createHistory(d), addNote(d, { measure: 1, hand: 'right' }).draft))
    expect(h.present.song.notes).toEqual(d.song.notes)
  })
})

describe('setDuration limit', () => {
  it('allows 64 beats and refuses more', () => {
    const d = sample()
    const id = idOf(d, 60)
    expect(byId(setDuration(d, id, 64), id)!.duration).toBe(64)
    expect(setDuration(d, id, 64.5)).toBe(d)
  })
})

describe('notes past the last line', () => {
  it('belong to the last line', () => {
    const d = buildDraft(
      [{ page: 1, line: 1, reading: reading([bar(1, [note('C4', 0, 4)])]) }],
      META
    )
    // The notes' last bar is bar 0; a bar after it is added by the song, not by the reading.
    const song = {
      ...d.song,
      measures: [...d.song.measures, { index: 1, start: 4, timeSignature: d.song.measures[0].timeSignature }],
      notes: [...d.song.notes, { id: 'n2', pitch: 62, start: 5, duration: 1, hand: 'right' as const, confidence: 0.4 }]
    }
    const e = draftFromSong(song, d.lines)
    expect(e.lines[0].lastMeasure).toBe(1)
    expect(e.lines[0].endBeat).toBe(8)
    expect(unsureNotes(e)[0].lineIndex).toBe(0)
    expect(notesOfLine(e, 0).map((g) => g.measure)).toEqual([0, 1])
  })

  it('extends the last line when building from readings', () => {
    const d = buildDraft(
      [{ page: 1, line: 1, reading: reading([bar(1, [note('C4', 0, 4)])]) }],
      META
    )
    expect(d.lines[0].endBeat).toBe(d.song.measures.length * 4)
  })
})

describe('draftFromSong', () => {
  it('sets nextId above the highest n-number id', () => {
    const d = sample()
    const song = { ...d.song, notes: d.song.notes.filter((n) => n.id !== 'n4').concat({ ...d.song.notes[0], id: 'n9' }) }
    expect(draftFromSong(song, d.lines).nextId).toBe(10)
  })

  it('ignores ids that are not n-numbers and starts at 1 for no notes', () => {
    const d = sample()
    const odd = { ...d.song, notes: d.song.notes.map((n) => ({ ...n, id: `x${n.id}` })) }
    expect(draftFromSong(odd, d.lines).nextId).toBe(1)
    expect(draftFromSong({ ...d.song, notes: [] }, []).nextId).toBe(1)
  })
})

describe('barRange and barAtBeat', () => {
  it('gives the first and last beat of a bar', () => {
    const d = sample()
    expect(barRange(d.song, 0)).toEqual({ startBeat: 0, endBeat: 4 })
    expect(barRange(d.song, 1)).toEqual({ startBeat: 4, endBeat: 8 })
  })

  it('gives nothing for a bar the song does not have', () => {
    expect(barRange(sample().song, 2)).toBeUndefined()
    expect(barRange(sample().song, -1)).toBeUndefined()
  })

  it('finds the bar a beat is in, and nothing before the start or after the end', () => {
    const d = sample()
    expect(barAtBeat(d.song, 0)).toBe(0)
    expect(barAtBeat(d.song, 3.99)).toBe(0)
    expect(barAtBeat(d.song, 4)).toBe(1)
    expect(barAtBeat(d.song, 8)).toBeUndefined()
    expect(barAtBeat(d.song, -1)).toBeUndefined()
  })
})

describe('soundingAtBeat', () => {
  it('lists the notes that sound at a beat, the left and the right hand together', () => {
    const d = sample()
    const at = soundingAtBeat(d.song, 2.5)
    expect(at.ids.sort()).toEqual([idOf(d, 48), idOf(d, 64)].sort())
    expect(at.bar).toBe(0)
    expect(at.newestStart).toBe(2)
  })

  it('counts the start of a note but not its end', () => {
    const d = sample()
    expect(soundingAtBeat(d.song, 2).ids).toContain(idOf(d, 64))
    expect(soundingAtBeat(d.song, 2).ids).not.toContain(idOf(d, 60))
    expect(soundingAtBeat(d.song, 8).ids).toEqual([])
  })

  it('gives the newest start among the sounding notes, so the staff follows the note that just began', () => {
    const d = sample()
    expect(soundingAtBeat(d.song, 1).newestStart).toBe(0)
    expect(soundingAtBeat(d.song, 2.5).newestStart).toBe(2)
  })

  it('says nothing sounds, but still names the bar, in a gap', () => {
    const d = setDuration(sample(), idOf(sample(), 67), 1)
    const gap = soundingAtBeat(d.song, 7)
    expect(gap.ids).toEqual([])
    expect(gap.newestStart).toBeUndefined()
    expect(gap.bar).toBe(1)
  })
})

describe('lineSong', () => {
  it('makes a song of just the line, starting at beat 0', () => {
    const d = sample()
    const two: Draft = {
      ...d,
      lines: [
        { ...d.lines[0], endBeat: 4, lastMeasure: 0 },
        { ...d.lines[0], startBeat: 4, endBeat: 8, firstMeasure: 1, lastMeasure: 1 }
      ]
    }
    const second = lineSong(two, 1)!
    expect(second.measures.map((m) => m.start)).toEqual([0])
    expect(second.notes.map((n) => [n.pitch, n.start])).toEqual([[67, 0]])
    expect(second.tempos[0].start).toBe(0)
    expect(validateSong(second).ok).toBe(true)
  })

  it('keeps the ids and the key, and leaves the draft alone', () => {
    const d = sample()
    const first = lineSong(d, 0)!
    expect(first.notes.map((n) => n.id).sort()).toEqual(d.song.notes.map((n) => n.id).sort())
    expect(first.keyFifths).toBe(d.song.keyFifths)
    expect(d.song.measures[0].start).toBe(0)
  })

  it('cuts a note held past the end of the line at the end, so it adds no extra bar', () => {
    const d = sample()
    const held: Draft = {
      ...d,
      song: { ...d.song, notes: d.song.notes.map((n) => (n.pitch === 64 ? { ...n, duration: 6 } : n)) },
      lines: [{ ...d.lines[0], endBeat: 4, lastMeasure: 0 }]
    }
    const first = lineSong(held, 0)!
    const long = first.notes.find((n) => n.pitch === 64)!
    expect(long.start + long.duration).toBe(4)
    expect(songToMusicXml(first).xml.match(/<measure /g)).toHaveLength(1)
  })

  it('gives nothing for a line that does not exist', () => {
    expect(lineSong(sample(), 3)).toBeUndefined()
  })
})
