// Simpler versions of a song made by Claude: the compact text we send, the JSON schema Claude
// must follow, a plain-words checker for the answer, and the code that builds the new Song.
// Pure: no DOM, no Node APIs.
import { pitchNameToMidi } from './scanResult'
import type { Hand, Measure, Note, Song, SongLevel } from './song'

/** The levels Claude makes. 'full' is always the original. */
export type SimplifyLevel = Exclude<SongLevel, 'full'>

/** One note of an answer, with the pitch already a MIDI number and the bar counted from 1. */
export interface SimplifiedNote {
  pitch: number
  hand: Hand
  /** Bar number, counted from 1. */
  bar: number
  /** Beats from the start of the bar (quarter note = 1). */
  start: number
  /** Length in beats. */
  duration: number
}

export const SIMPLIFY_LEVELS: SimplifyLevel[] = ['melody', 'melody-bass']
export const MAX_COMPACT_CHARS = 60000

const MAX_DURATION = 64
const MAX_NOTES_PER_BEAT = 8
const MAX_LEFT_PER_BAR = 2
const MIDDLE_C = 60
const MIN_MATCH = 0.5
const EPS = 1e-6
const MAX_ERRORS = 30
const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']

const round = (x: number): number => Math.round(x * 1e6) / 1e6

/** Thrown when the song is too long to send to Claude. */
export class SimplifyTooLong extends Error {
  constructor() {
    super('This song is too long to simplify.')
    this.name = 'SimplifyTooLong'
  }
}

function midiToName(midi: number, flats: boolean): string {
  const names = flats ? FLAT_NAMES : SHARP_NAMES
  return `${names[midi % 12]}${Math.floor(midi / 12) - 1}`
}

const barLength = (m: Measure): number => (m.timeSignature.beats * 4) / m.timeSignature.beatUnit

/** Index of the last measure that starts at or before `beat` (0 when none). */
function barAt(measures: Measure[], beat: number): number {
  let lo = 0
  let hi = measures.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (measures[mid].start <= beat + EPS) lo = mid
    else hi = mid - 1
  }
  return lo
}

// ---------- the text we send ----------

/**
 * The song as compact text: a key line, a tempo line, then per bar its number (from 1) and time
 * signature and its notes as `hand pitchName start duration` (start in beats from the bar start,
 * right hand first). Throws `SimplifyTooLong` when the text would pass 60 000 characters.
 */
export function songToCompactText(song: Song): string {
  const flats = song.keyFifths < 0
  const perBar: string[][] = song.measures.map(() => [])
  const order = [...song.notes].sort(
    (a, b) =>
      (a.hand === b.hand ? 0 : a.hand === 'right' ? -1 : 1) ||
      a.start - b.start ||
      a.pitch - b.pitch
  )
  for (const n of order) {
    const i = barAt(song.measures, n.start)
    const rel = round(n.start - song.measures[i].start)
    perBar[i].push(`${n.hand} ${midiToName(n.pitch, flats)} ${rel} ${round(n.duration)}`)
  }
  const lines = [`key ${song.keyFifths}`, `tempo ${song.tempos[0]?.bpm ?? 100}`]
  let size = lines.join('\n').length
  const add = (line: string): void => {
    size += line.length + 1
    if (size > MAX_COMPACT_CHARS) throw new SimplifyTooLong()
    lines.push(line)
  }
  song.measures.forEach((m, i) => {
    add(`bar ${i + 1} ${m.timeSignature.beats}/${m.timeSignature.beatUnit}`)
    for (const line of perBar[i]) add(line)
  })
  return lines.join('\n')
}

// ---------- the schema Claude must follow ----------

export const SIMPLIFY_SCHEMA = {
  type: 'object',
  properties: {
    level: { type: 'string', enum: ['melody', 'melody-bass'] },
    notes: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        properties: {
          pitch: {
            type: 'string',
            description: 'Note name with octave as it sounds, like C4 or F#3'
          },
          hand: { type: 'string', enum: ['right', 'left'] },
          bar: {
            type: 'integer',
            minimum: 1,
            description: 'Bar number, the first bar is 1'
          },
          start: {
            type: 'number',
            minimum: 0,
            description: 'Beats from the start of the bar (a quarter note is 1)'
          },
          duration: {
            type: 'number',
            exclusiveMinimum: 0,
            maximum: MAX_DURATION,
            description: 'Length in beats'
          }
        },
        required: ['pitch', 'hand', 'bar', 'start', 'duration']
      }
    }
  },
  required: ['level', 'notes']
}

// ---------- checking an answer ----------

export type SimplifyCheckResult =
  | { ok: true; notes: SimplifiedNote[] }
  | { ok: false; errors: string[] }

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

function totalBeats(song: Song): number {
  const last = song.measures[song.measures.length - 1]
  return last ? last.start + barLength(last) : 0
}

/** True when the notes (sorted by start) never sound at the same time. */
function noOverlap(notes: { abs: number; duration: number }[]): boolean {
  const sorted = [...notes].sort((a, b) => a.abs - b.abs)
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].abs < sorted[i - 1].abs + sorted[i - 1].duration - EPS) return false
  }
  return true
}

/** Checks the JSON Claude gave back against the song. Lists every problem in plain words. */
export function checkSimplified(
  value: unknown,
  song: Song,
  level: SimplifyLevel
): SimplifyCheckResult {
  if (!isObj(value)) return { ok: false, errors: ['The answer must be a JSON object.'] }
  const errors: string[] = []
  const fail = (message: string): void => {
    if (errors.length < MAX_ERRORS) errors.push(message)
  }
  if (value.level !== level) fail(`level must be ${level}.`)
  if (!Array.isArray(value.notes)) {
    fail('notes must be a list.')
    return { ok: false, errors }
  }
  if (value.notes.length === 0) fail('Give at least one note.')
  const limit = Math.floor(totalBeats(song) * MAX_NOTES_PER_BEAT)
  if (value.notes.length > limit) {
    fail(
      `There are too many notes: at most ${MAX_NOTES_PER_BEAT} per beat of the song (${limit} in all).`
    )
    return { ok: false, errors }
  }

  const good: SimplifiedNote[] = []
  const absOf = new Map<SimplifiedNote, number>()
  value.notes.forEach((raw: unknown, i: number) => {
    const where = `Note ${i + 1}`
    if (!isObj(raw)) return fail(`${where}: must be an object.`)
    let ok = true
    const bad = (message: string): void => {
      ok = false
      fail(`${where}: ${message}`)
    }
    const pitch = typeof raw.pitch === 'string' ? pitchNameToMidi(raw.pitch) : undefined
    if (pitch === undefined) {
      const shown = typeof raw.pitch === 'string' ? ` but got '${raw.pitch.slice(0, 20)}'` : ''
      bad(`pitch must be a note name like C4 or F#3 on the piano${shown}.`)
    }
    if (raw.hand !== 'right' && raw.hand !== 'left') bad("hand must be 'right' or 'left'.")
    const bar = raw.bar
    const measure =
      typeof bar === 'number' && Number.isInteger(bar) ? song.measures[bar - 1] : undefined
    if (!measure) bad(`bar must be a whole number from 1 to ${song.measures.length}.`)
    const start = raw.start
    if (!isNum(start)) {
      bad('start must be a number.')
    } else if (measure && (start < 0 || start >= barLength(measure))) {
      bad(`start must be 0 or more and less than ${barLength(measure)} beats (the bar length).`)
    } else if (!measure && start < 0) {
      bad('start must be 0 or more.')
    }
    const duration = raw.duration
    if (!isNum(duration) || duration <= 0 || duration > MAX_DURATION) {
      bad(`duration must be more than 0 and at most ${MAX_DURATION} beats.`)
    }
    if (!ok || pitch === undefined || !measure) return
    const note: SimplifiedNote = {
      pitch,
      hand: raw.hand as Hand,
      bar: bar as number,
      start: start as number,
      duration: duration as number
    }
    good.push(note)
    absOf.set(note, measure.start + note.start)
  })

  const abs = (n: SimplifiedNote): { abs: number; duration: number } => ({
    abs: absOf.get(n) ?? 0,
    duration: n.duration
  })
  const right = good.filter((n) => n.hand === 'right')
  const left = good.filter((n) => n.hand === 'left')

  if (level === 'melody' && left.length > 0) {
    fail('The melody level may only use the right hand.')
  }
  if (!noOverlap(right.map(abs))) fail('The right hand notes overlap in time; play one at a time.')
  if (level === 'melody-bass') {
    if (left.some((n) => n.pitch >= MIDDLE_C)) fail('The left hand notes must be below middle C.')
    if (!noOverlap(left.map(abs))) fail('The left hand notes overlap in time; play one at a time.')
    const counts = new Map<number, number>()
    for (const n of left) counts.set(n.bar, (counts.get(n.bar) ?? 0) + 1)
    for (const [bar, count] of counts) {
      if (count > MAX_LEFT_PER_BAR) {
        fail(
          `Bar ${bar} has ${count} left hand notes; use at most ${MAX_LEFT_PER_BAR} left hand notes per bar.`
        )
      }
    }
  }

  // Melody sanity: the tune must come from the song, not be invented.
  if (right.length > 0 && errors.length === 0) {
    const starts: number[][] = Array.from({ length: 12 }, () => [])
    for (const n of song.notes) starts[n.pitch % 12].push(n.start)
    for (const list of starts) list.sort((a, b) => a - b)
    const near = (pc: number, at: number): boolean => {
      const list = starts[pc]
      let lo = 0
      let hi = list.length
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (list[mid] < at - 1 - EPS) lo = mid + 1
        else hi = mid
      }
      return lo < list.length && list[lo] <= at + 1 + EPS
    }
    const matched = right.filter((n) => near(n.pitch % 12, abs(n).abs)).length
    if (matched / right.length < MIN_MATCH) {
      fail(
        "The melody is not made of the song's notes: at least half of its notes must match a note of the song within one beat."
      )
    }
  }

  if (errors.length > 0) return { ok: false, errors }
  return { ok: true, notes: good }
}

// ---------- building the new song ----------

/**
 * Builds the simpler Song. Notes get absolute beats from their bar, ids n1.., confidence 1 and no
 * fingers. Title, composer, key, bars, tempo and source come from the original; the group is the
 * original's `groupId ?? id`. The original is not changed.
 */
export function buildLevelSong(
  full: Song,
  notes: SimplifiedNote[],
  level: SimplifyLevel,
  newId: string
): Song {
  const end = totalBeats(full)
  const built = notes
    .map((n) => {
      const start = round((full.measures[n.bar - 1]?.start ?? 0) + n.start)
      // No note may run past the last bar.
      return {
        pitch: n.pitch,
        hand: n.hand,
        start,
        duration: round(Math.min(n.duration, end - start))
      }
    })
    .filter((n) => n.duration > 0)
    .sort((a, b) => a.start - b.start || a.pitch - b.pitch)
  const out: Note[] = built.map((n, i) => ({
    id: `n${i + 1}`,
    ...n,
    confidence: 1
  }))
  return {
    formatVersion: 1,
    id: newId,
    title: full.title,
    ...(full.composer ? { composer: full.composer } : {}),
    keyFifths: full.keyFifths,
    measures: full.measures.map((m) => ({
      ...m,
      timeSignature: { ...m.timeSignature }
    })),
    tempos: full.tempos.map((t) => ({ ...t })),
    notes: out,
    source: { ...full.source },
    level,
    groupId: full.groupId ?? full.id
  }
}

/** The levels a family does not have yet, in order. A song with no level counts as 'full'. */
export function levelsMissing(familySongs: Song[]): SimplifyLevel[] {
  return SIMPLIFY_LEVELS.filter((l) => !familySongs.some((s) => s.level === l))
}
