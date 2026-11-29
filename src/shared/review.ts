// The review draft: the song Claude read from a scan, plus which beats each line of the picture
// covers, and the small pure edits Bar can make (pitch, hand, length, delete, add) with undo and
// redo. Pure: no DOM, no Node APIs. An edit that would make the song invalid returns the draft
// unchanged (the same object), so callers can tell nothing happened.
import {
  assembleSongWithSpans,
  type AssembleMeta,
  type LineReading
} from './scanResult'
import { validateSong, type Hand, type Note, type Song } from './song'

export interface LineSpan {
  page: number
  line: number
  startBeat: number
  endBeat: number
  firstMeasure: number
  lastMeasure: number
}

export interface Draft {
  song: Song
  /** One per reading that has bars, in order. A bar cut by a line break is in two lines. */
  lines: LineSpan[]
  /** The number the next new note id uses. It only goes up, so a deleted id is never reused. */
  nextId: number
}

export interface PlacedReading {
  page: number
  line: number
  reading: LineReading
}

/** Note values in beats, longest first (quarter note = 1). */
export const DURATION_STEPS = [4, 3, 2, 1.5, 1, 0.75, 0.5, 0.375, 0.25, 0.125]

const LOWEST = 21
const HIGHEST = 108
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']
const MAX_DURATION = 64
const DEFAULT_PITCH = 60
const DEFAULT_DURATION = 1
const round = (x: number): number => Math.round(x * 1e6) / 1e6

/** Names a MIDI number with sharps, e.g. 61 is 'C#4'; with `flats` it is 'Db4' (for keys with flats). */
export function noteName(midi: number, flats = false): string {
  return `${(flats ? FLAT_NAMES : NAMES)[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`
}

// Note values in beats (a quarter note is 1), with their names. Triplet values are a third of the plain one.
const LENGTH_NAMES: Array<[number, string]> = [
  [4, 'whole'],
  [3, 'dotted half'],
  [2, 'half'],
  [1.5, 'dotted quarter'],
  [1, 'quarter'],
  [0.75, 'dotted eighth'],
  [0.5, 'eighth'],
  [0.375, 'dotted sixteenth'],
  [0.25, 'sixteenth'],
  [0.125, 'thirty-second'],
  [4 / 3, 'triplet half'],
  [2 / 3, 'triplet quarter'],
  [1 / 3, 'triplet eighth'],
  [1 / 6, 'triplet sixteenth']
]

/** The note value's name, or undefined when it has none (for example 0.43 beats). */
export function namedLength(beats: number): string | undefined {
  return LENGTH_NAMES.find(([value]) => Math.abs(value - beats) < 1e-4)?.[1]
}

const beatsWord = (beats: number): string => {
  const shown = Number(beats.toFixed(2))
  return `${shown} ${shown === 1 ? 'beat' : 'beats'}`
}

/** A length in words: 'quarter', 'triplet eighth', or a rounded '0.43 beats' when it has no name. */
export function lengthName(beats: number): string {
  return namedLength(beats) ?? beatsWord(beats)
}

/** Like lengthName, with the beats after the name: 'quarter (1 beat)'. */
export function lengthWithBeats(beats: number): string {
  const name = namedLength(beats)
  return name === undefined ? beatsWord(beats) : `${name} (${beatsWord(beats)})`
}

// ---------- building ----------

/** Joins the readings (in order) into a draft. Readings with no bars are left out of `lines`. */
export function buildDraft(readings: PlacedReading[], meta: AssembleMeta): Draft {
  const { song, spans } = assembleSongWithSpans(
    readings.map((r) => r.reading),
    meta
  )
  const lines: LineSpan[] = []
  spans.forEach((span, i) => {
    if (span) lines.push({ page: readings[i].page, line: readings[i].line, ...span })
  })
  return draftFromSong(song, lines)
}

/**
 * Makes a draft from a song and its lines (for example a saved one). `nextId` goes above the
 * highest n<number> id. The last line is stretched to the end of the song, so notes past it
 * still belong to a line.
 */
export function draftFromSong(song: Song, lines: LineSpan[]): Draft {
  let highest = 0
  for (const n of song.notes) {
    const m = /^n(\d+)$/.exec(n.id)
    if (m) highest = Math.max(highest, Number(m[1]))
  }
  const last = lines.length - 1
  const stretched =
    last < 0
      ? lines
      : lines.map((l, i) =>
          i === last
            ? {
                ...l,
                lastMeasure: song.measures.length - 1,
                endBeat: Math.max(l.endBeat, round(measureEnd(song, song.measures.length - 1)))
              }
            : l
        )
  return { song, lines: stretched, nextId: highest + 1 }
}

// ---------- edits ----------

function sortNotes(notes: Note[]): Note[] {
  return [...notes].sort(
    (a, b) => a.start - b.start || a.pitch - b.pitch || a.hand.localeCompare(b.hand)
  )
}

/** Gives back the draft with the new notes if the song is still valid, else the old draft. */
function withNotes(draft: Draft, notes: Note[], nextId = draft.nextId): Draft {
  const song: Song = { ...draft.song, notes: sortNotes(notes) }
  if (!validateSong(song).ok) return draft
  return { ...draft, song, nextId }
}

function edit(draft: Draft, id: string, change: Partial<Note>): Draft {
  if (!draft.song.notes.some((n) => n.id === id)) return draft
  return withNotes(
    draft,
    draft.song.notes.map((n) => (n.id === id ? { ...n, ...change, confidence: 1 } : n))
  )
}

export function setPitch(draft: Draft, id: string, midi: number): Draft {
  if (!Number.isInteger(midi) || midi < LOWEST || midi > HIGHEST) return draft
  return edit(draft, id, { pitch: midi })
}

export function nudgePitch(draft: Draft, id: string, semitones: number): Draft {
  const note = draft.song.notes.find((n) => n.id === id)
  return note ? setPitch(draft, id, note.pitch + semitones) : draft
}

export function setHand(draft: Draft, id: string, hand: Hand): Draft {
  return edit(draft, id, { hand })
}

export function setDuration(draft: Draft, id: string, beats: number): Draft {
  if (!Number.isFinite(beats) || beats <= 0 || beats > MAX_DURATION) return draft
  return edit(draft, id, { duration: beats })
}

/** +1 goes to the next longer note value, -1 to the next shorter one. Stays put at either end. */
export function stepDuration(draft: Draft, id: string, direction: 1 | -1): Draft {
  const note = draft.song.notes.find((n) => n.id === id)
  if (!note) return draft
  const next =
    direction === 1
      ? [...DURATION_STEPS].reverse().find((s) => s > note.duration)
      : DURATION_STEPS.find((s) => s < note.duration)
  return next === undefined ? draft : setDuration(draft, id, next)
}

export function deleteNote(draft: Draft, id: string): Draft {
  if (!draft.song.notes.some((n) => n.id === id)) return draft
  return withNotes(
    draft,
    draft.song.notes.filter((n) => n.id !== id)
  )
}

function measureIndexAt(song: Song, beat: number): number {
  let found = 0
  song.measures.forEach((m, i) => {
    if (m.start <= beat) found = i
  })
  return found
}

function measureEnd(song: Song, index: number): number {
  const m = song.measures[index]
  return m.start + (m.timeSignature.beats * 4) / m.timeSignature.beatUnit
}

/** First and last beat of a bar, or undefined when the song has no such bar. */
export function barRange(song: Song, measure: number): { startBeat: number; endBeat: number } | undefined {
  if (!song.measures[measure]) return undefined
  return { startBeat: song.measures[measure].start, endBeat: round(measureEnd(song, measure)) }
}

/** The bar a beat is in, or undefined before the song or after its last bar. */
export function barAtBeat(song: Song, beat: number): number | undefined {
  if (song.measures.length === 0 || beat < song.measures[0].start) return undefined
  const at = measureIndexAt(song, beat)
  return beat < measureEnd(song, at) ? at : undefined
}

export interface Sounding {
  /** The notes that sound at the beat. */
  ids: string[]
  /** The bar the beat is in. */
  bar: number | undefined
  /** The latest start among the sounding notes (where the staff mark goes), or undefined in a gap. */
  newestStart: number | undefined
}

/** Which notes sound at a song beat: a note counts from its start up to, but not including, its end. */
export function soundingAtBeat(song: Song, beat: number): Sounding {
  const ids: string[] = []
  let newestStart: number | undefined
  for (const n of song.notes) {
    if (n.start <= beat && beat < n.start + n.duration) {
      ids.push(n.id)
      newestStart = newestStart === undefined ? n.start : Math.max(newestStart, n.start)
    }
  }
  return { ids, bar: barAtBeat(song, beat), newestStart }
}

/**
 * A small song of one line, starting at beat 0, for drawing it as a staff. The note ids and the key are
 * kept. Undefined when the line does not exist or has no bars.
 */
export function lineSong(draft: Draft, spanIndex: number): Song | undefined {
  const span = draft.lines[spanIndex]
  if (!span) return undefined
  const measures = draft.song.measures.slice(span.firstMeasure, span.lastMeasure + 1)
  if (measures.length === 0) return undefined
  const from = measures[0].start
  const to = measureEnd(draft.song, span.lastMeasure)
  return {
    ...draft.song,
    measures: measures.map((m, i) => ({ ...m, index: i, start: round(m.start - from) })),
    tempos: [{ start: 0, bpm: draft.song.tempos[0]?.bpm ?? 120 }],
    notes: draft.song.notes
      .filter((n) => n.start >= from && n.start < to)
      // A note held past the end of the line is cut there, so the staff has no extra bar.
      .map((n) => ({ ...n, start: round(n.start - from), duration: round(Math.min(n.duration, to - n.start)) }))
  }
}

export type AddTarget = { afterId: string } | { measure: number; hand: Hand }

/**
 * Adds a C4 quarter note: right after the given note (same bar, same hand), or at the end of a
 * hand's notes in a bar. It is pulled back so it starts inside the bar. `id` is the new note's id,
 * or undefined when nothing was added.
 */
export function addNote(draft: Draft, target: AddTarget): { draft: Draft; id: string | undefined } {
  const song = draft.song
  let measure: number
  let hand: Hand
  let wanted: number
  if ('afterId' in target) {
    const after = song.notes.find((n) => n.id === target.afterId)
    if (!after) return { draft, id: undefined }
    measure = measureIndexAt(song, after.start)
    hand = after.hand
    wanted = after.start + after.duration
  } else {
    if (!Number.isInteger(target.measure) || !song.measures[target.measure]) {
      return { draft, id: undefined }
    }
    measure = target.measure
    hand = target.hand
    const from = song.measures[measure].start
    const to = measureEnd(song, measure)
    wanted = song.notes
      .filter((n) => n.hand === hand && n.start >= from && n.start < to)
      .reduce((max, n) => Math.max(max, n.start + n.duration), from)
  }
  const from = song.measures[measure].start
  const start = round(Math.max(from, Math.min(wanted, measureEnd(song, measure) - DEFAULT_DURATION)))
  const id = `n${draft.nextId}`
  const added: Note = {
    id,
    pitch: DEFAULT_PITCH,
    start,
    duration: DEFAULT_DURATION,
    hand,
    confidence: 1
  }
  const result = withNotes(draft, [...song.notes, added], draft.nextId + 1)
  return result === draft ? { draft, id: undefined } : { draft: result, id }
}

// ---------- selectors ----------

export interface MeasureGroup {
  measure: number
  right: Note[]
  left: Note[]
}

/** The notes a line covers, bar by bar (every bar of the line, even an empty one), by hand. */
export function notesOfLine(draft: Draft, spanIndex: number): MeasureGroup[] {
  const span = draft.lines[spanIndex]
  if (!span) return []
  const groups: MeasureGroup[] = []
  for (let m = span.firstMeasure; m <= span.lastMeasure; m++) {
    if (!draft.song.measures[m]) continue
    const from = draft.song.measures[m].start
    const to = measureEnd(draft.song, m)
    const inBar = sortNotes(draft.song.notes.filter((n) => n.start >= from && n.start < to))
    groups.push({
      measure: m,
      right: inBar.filter((n) => n.hand === 'right'),
      left: inBar.filter((n) => n.hand === 'left')
    })
  }
  return groups
}

export interface UnsureNote {
  note: Note
  /** Index into `draft.lines` of the first line that covers the note, or -1 if none does. */
  lineIndex: number
}

/** Notes with confidence below 1, in song order. */
export function unsureNotes(draft: Draft): UnsureNote[] {
  return draft.song.notes
    .filter((n) => (n.confidence ?? 1) < 1)
    .map((note) => ({
      note,
      lineIndex: draft.lines.findIndex((l) => note.start >= l.startBeat && note.start < l.endBeat)
    }))
}

// ---------- undo and redo ----------

export interface History<T> {
  past: T[]
  present: T
  future: T[]
}

const HISTORY_LIMIT = 200

/** Undo for drafts: goes back, but keeps the highest `nextId` seen so an id is never reused. */
export function undoDraft(h: History<Draft>): History<Draft> {
  return keepHighestId(h, undoHistory(h))
}

/** Redo for drafts, with the same id rule as `undoDraft`. */
export function redoDraft(h: History<Draft>): History<Draft> {
  return keepHighestId(h, redoHistory(h))
}

function keepHighestId(before: History<Draft>, after: History<Draft>): History<Draft> {
  if (after === before) return before
  const highest = Math.max(
    ...[...before.past, before.present, ...before.future].map((d) => d.nextId)
  )
  if (after.present.nextId >= highest) return after
  return { ...after, present: { ...after.present, nextId: highest } }
}

export function createHistory<T>(present: T): History<T> {
  return { past: [], present, future: [] }
}

/** Makes `value` the present. Pushing the value that is already there changes nothing. */
export function pushHistory<T>(h: History<T>, value: T): History<T> {
  if (Object.is(value, h.present)) return h
  return { past: [...h.past, h.present].slice(-HISTORY_LIMIT), present: value, future: [] }
}

export const canUndo = <T>(h: History<T>): boolean => h.past.length > 0
export const canRedo = <T>(h: History<T>): boolean => h.future.length > 0

export function undoHistory<T>(h: History<T>): History<T> {
  if (h.past.length === 0) return h
  return {
    past: h.past.slice(0, -1),
    present: h.past[h.past.length - 1],
    future: [h.present, ...h.future]
  }
}

export function redoHistory<T>(h: History<T>): History<T> {
  if (h.future.length === 0) return h
  return { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) }
}
