// What Claude reads from one picture of one line of music (LineReading), the JSON
// schema that asks for it, a plain-words checker, and the code that joins all the
// line readings of a scan into one Song. Pure: no DOM, no Node APIs.
import type { Finger, Hand, Measure, Note, Song, TempoChange, TimeSignature } from './song'

export type StaffName = 'treble' | 'bass'
export type ClefName = 'treble' | 'bass' | 'alto' | 'tenor'

export interface ReadItem {
  kind: 'note' | 'chord' | 'rest'
  /** Scientific pitch names as they sound, e.g. 'C4', 'F#3', 'Bb2'. None for a rest. */
  pitches?: string[]
  /** Beats from the start of this piece of the measure (quarter note = 1). */
  start: number
  /** Length in beats (quarter note = 1). */
  duration: number
  tieToNext?: boolean
  /** Printed finger numbers, in the same order as pitches. */
  finger?: Finger[]
  /** A short reason when this is not clearly legible. */
  unsure?: string
}

export interface ReadVoice {
  voice: number
  items: ReadItem[]
}

export interface ReadMeasure {
  /** The printed measure number (0 for a pickup bar). */
  number: number
  voices: ReadVoice[]
}

export interface ReadStaff {
  staff: StaffName
  measures: ReadMeasure[]
}

export interface LineReading {
  /** The clef printed on the upper (treble) and lower (bass) staff of this line. */
  clef: { treble?: ClefName; bass?: ClefName }
  keyFifths: number
  timeSignature?: { beats: number; beatUnit: number }
  tempo?: number
  startMeasure: number
  startsMidMeasure?: boolean
  endsMidMeasure?: boolean
  staves: ReadStaff[]
  measureCount: number
  notes?: string
}

export interface AssembleMeta {
  /** The id of the finished song. The caller decides it, so the result is repeatable. */
  id: string
  title: string
  composer?: string
  fileName: string
  /** Used when the music gives no tempo. Default 100. */
  defaultBpm?: number
}

const LOWEST = 21
const HIGHEST = 108
const DEFAULT_BPM = 100
const LOW_CONFIDENCE = 0.4
const MAX_MEASURES = 20000
// Limits for one line, so a wrong reading can never make huge numbers or thousands of bars.
const MAX_BEATS = 64
const MAX_LINE_MEASURES = 64
const MAX_ADDED_MEASURES = 256
const BEAT_UNITS = [1, 2, 4, 8, 16]
const CLEFS = ['treble', 'bass', 'alto', 'tenor']
const STAFF_NAMES = ['treble', 'bass']
const KINDS = ['note', 'chord', 'rest']
const STEP_SEMITONES: Record<string, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11
}
const ALTER: Record<string, number> = {
  '': 0,
  n: 0,
  '♮': 0,
  '#': 1,
  '♯': 1,
  '##': 2,
  x: 2,
  b: -1,
  '♭': -1,
  bb: -2
}

const round = (x: number): number => Math.round(x * 1e6) / 1e6

/** Turns 'C#4' into a MIDI number (C4 = 60). Gives undefined outside the piano (21..108) or for bad names. */
export function pitchNameToMidi(name: string): number | undefined {
  const m = /^([A-G])(##|bb|[#b♯♭♮nx]?)(-?\d{1,2})$/.exec(name.trim())
  if (!m) return undefined
  const midi = (Number(m[3]) + 1) * 12 + STEP_SEMITONES[m[1]] + ALTER[m[2]]
  return midi >= LOWEST && midi <= HIGHEST ? midi : undefined
}

// ---------- the schema Claude must follow ----------

const ITEM_SCHEMA = {
  type: 'object',
  properties: {
    kind: { type: 'string', enum: KINDS },
    pitches: {
      type: 'array',
      items: { type: 'string' },
      description: 'Note names with octave as they sound, like C4 or F#3. Not for rests.'
    },
    start: {
      type: 'number',
      minimum: 0,
      description: 'Beats from the start of the measure piece'
    },
    duration: {
      type: 'number',
      description: 'Length in beats, a quarter note is 1. More than 0.'
    },
    tieToNext: { type: 'boolean' },
    finger: {
      type: 'array',
      items: { type: 'integer', minimum: 1, maximum: 5 },
      description: 'Printed finger numbers, in the same order as pitches'
    },
    unsure: {
      type: 'string',
      description: 'Short reason, only when not clearly legible'
    }
  },
  required: ['kind', 'start', 'duration']
}

export const LINE_READING_SCHEMA = {
  type: 'object',
  properties: {
    clef: {
      type: 'object',
      properties: {
        treble: { type: 'string', enum: CLEFS },
        bass: { type: 'string', enum: CLEFS }
      }
    },
    keyFifths: { type: 'integer', minimum: -7, maximum: 7 },
    timeSignature: {
      type: 'object',
      properties: {
        beats: { type: 'integer', minimum: 1 },
        beatUnit: { type: 'integer', enum: BEAT_UNITS }
      },
      required: ['beats', 'beatUnit']
    },
    tempo: { type: 'number', minimum: 20, maximum: 300 },
    startMeasure: { type: 'integer', minimum: 0 },
    startsMidMeasure: { type: 'boolean' },
    endsMidMeasure: { type: 'boolean' },
    staves: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          staff: { type: 'string', enum: STAFF_NAMES },
          measures: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                number: { type: 'integer', minimum: 0 },
                voices: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      voice: { type: 'integer', minimum: 1 },
                      items: { type: 'array', items: ITEM_SCHEMA }
                    },
                    required: ['voice', 'items']
                  }
                }
              },
              required: ['number', 'voices']
            }
          }
        },
        required: ['staff', 'measures']
      }
    },
    measureCount: { type: 'integer', minimum: 0 },
    notes: { type: 'string' }
  },
  required: ['clef', 'keyFifths', 'startMeasure', 'staves', 'measureCount']
}

// ---------- checking a reading ----------

export type LineCheckResult = { ok: true; reading: LineReading } | { ok: false; errors: string[] }

type Obj = Record<string, unknown>

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isWhole = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v)

/** Checks the JSON Claude gave back. Lists every problem in plain words (it does not stop at the first). */
export function checkLineReading(value: unknown): LineCheckResult {
  if (!isObj(value)) return { ok: false, errors: ['The reading must be a JSON object.'] }
  const errors: string[] = []
  const fail = (where: string, message: string): void => {
    errors.push(where === '' ? message : `${where}: ${message}`)
  }

  if (!isObj(value.clef)) {
    fail('', 'clef must be an object like {treble, bass}.')
  } else {
    for (const side of ['treble', 'bass']) {
      const c = value.clef[side]
      if (c !== undefined && (typeof c !== 'string' || !CLEFS.includes(c))) {
        fail('', `clef.${side} must be treble, bass, alto or tenor.`)
      }
    }
  }
  if (!isWhole(value.keyFifths) || value.keyFifths < -7 || value.keyFifths > 7) {
    fail('', 'keyFifths must be a whole number from -7 to 7.')
  }
  const ts = value.timeSignature
  if (ts !== undefined) {
    if (!isObj(ts)) {
      fail('', 'timeSignature must be an object like {beats, beatUnit}.')
    } else {
      if (!isWhole(ts.beats) || ts.beats < 1 || ts.beats > MAX_BEATS) {
        fail('', `timeSignature.beats must be a whole number from 1 to ${MAX_BEATS}.`)
      }
      if (!isWhole(ts.beatUnit) || !BEAT_UNITS.includes(ts.beatUnit)) {
        fail('', 'timeSignature.beatUnit must be 1, 2, 4, 8 or 16.')
      }
    }
  }
  if (value.tempo !== undefined && (!isNum(value.tempo) || value.tempo < 20 || value.tempo > 300)) {
    fail('', 'tempo must be a number from 20 to 300.')
  }
  if (!isWhole(value.startMeasure) || value.startMeasure < 0) {
    fail('', 'startMeasure must be a whole number, 0 or more.')
  }
  for (const flag of ['startsMidMeasure', 'endsMidMeasure']) {
    if (value[flag] !== undefined && typeof value[flag] !== 'boolean')
      fail('', `${flag} must be true or false.`)
  }
  if (value.notes !== undefined && typeof value.notes !== 'string') fail('', 'notes must be text.')
  if (
    !isWhole(value.measureCount) ||
    value.measureCount < 0 ||
    value.measureCount > MAX_LINE_MEASURES
  ) {
    fail('', `measureCount must be a whole number from 0 to ${MAX_LINE_MEASURES}.`)
  }

  if (!Array.isArray(value.staves)) {
    fail('', 'staves must be a list.')
  } else {
    const seen = new Set<string>()
    value.staves.forEach((s: unknown, si: number) => {
      const sLabel = `Staff ${si + 1}`
      if (!isObj(s)) return fail(sLabel, 'must be an object.')
      if (typeof s.staff !== 'string' || !STAFF_NAMES.includes(s.staff)) {
        fail(sLabel, "staff must be 'treble' or 'bass'.")
      } else if (seen.has(s.staff)) {
        fail(sLabel, `staff '${s.staff}' appears twice.`)
      } else {
        seen.add(s.staff)
      }
      if (!Array.isArray(s.measures)) return fail(sLabel, 'measures must be a list.')
      if (isWhole(value.measureCount) && s.measures.length !== value.measureCount) {
        fail(
          sLabel,
          `measureCount is ${value.measureCount} but this staff has ${s.measures.length} measures.`
        )
      }
      s.measures.forEach((m: unknown, mi: number) => {
        const mLabel = `${sLabel}, measure ${mi + 1}`
        if (!isObj(m)) return fail(mLabel, 'must be an object.')
        if (!isWhole(m.number) || m.number < 0)
          fail(mLabel, 'number must be a whole number, 0 or more.')
        if (!Array.isArray(m.voices)) return fail(mLabel, 'voices must be a list.')
        m.voices.forEach((v: unknown, vi: number) => {
          const vLabel = `${mLabel}, voice ${vi + 1}`
          if (!isObj(v)) return fail(vLabel, 'must be an object.')
          if (!isWhole(v.voice) || v.voice < 1)
            fail(vLabel, 'voice must be a whole number, 1 or more.')
          if (!Array.isArray(v.items)) return fail(vLabel, 'items must be a list.')
          v.items.forEach((it: unknown, ii: number) => {
            checkItem(it, `${vLabel}, item ${ii + 1}`, fail)
          })
        })
      })
    })
  }

  if (errors.length > 0) return { ok: false, errors }
  return { ok: true, reading: value as unknown as LineReading }
}

function checkItem(
  it: unknown,
  where: string,
  fail: (where: string, message: string) => void
): void {
  if (!isObj(it)) return fail(where, 'must be an object.')
  const kind = it.kind
  if (typeof kind !== 'string' || !KINDS.includes(kind))
    fail(where, "kind must be 'note', 'chord' or 'rest'.")
  if (!isNum(it.start) || it.start < 0 || it.start >= MAX_BEATS) {
    fail(where, `start must be a number from 0 up to ${MAX_BEATS} beats.`)
  }
  if (!isNum(it.duration) || it.duration <= 0 || it.duration > MAX_BEATS) {
    fail(where, `duration must be more than 0 and at most ${MAX_BEATS} beats.`)
  }
  if (it.tieToNext !== undefined && typeof it.tieToNext !== 'boolean')
    fail(where, 'tieToNext must be true or false.')
  if (it.unsure !== undefined && (typeof it.unsure !== 'string' || it.unsure.trim() === '')) {
    fail(where, 'unsure must be a short reason in words.')
  }

  const pitches = it.pitches
  if (
    pitches !== undefined &&
    (!Array.isArray(pitches) || pitches.some((p) => typeof p !== 'string'))
  ) {
    fail(where, 'pitches must be a list of note names.')
  } else {
    const list = (pitches ?? []) as string[]
    for (const p of list) {
      if (pitchNameToMidi(p) === undefined) {
        fail(
          where,
          `pitches must be note names like C4 or F#3 on the piano, but got '${p.slice(0, 20)}'.`
        )
      }
    }
    if (kind === 'rest' && list.length > 0) fail(where, 'a rest must not have pitches.')
    if (kind === 'note' && list.length !== 1) fail(where, 'a note needs exactly one pitch.')
    if (kind === 'chord' && list.length < 1) fail(where, 'a chord needs pitches.')
  }

  const finger = it.finger
  if (finger !== undefined) {
    if (!Array.isArray(finger) || finger.some((f) => !isWhole(f) || f < 1 || f > 5)) {
      fail(where, 'finger must be a list of numbers from 1 to 5.')
    }
  }
}

// ---------- joining the lines into a song ----------

interface Raw {
  hand: Hand
  pitch: number
  start: number
  end: number
  finger?: Finger
  confidence: number
}

const TIE_TOLERANCE = 1e-3

function validSignature(ts: LineReading['timeSignature']): TimeSignature | undefined {
  if (
    !ts ||
    !isWhole(ts.beats) ||
    ts.beats < 1 ||
    ts.beats > MAX_BEATS ||
    !BEAT_UNITS.includes(ts.beatUnit)
  )
    return undefined
  return {
    beats: ts.beats,
    beatUnit: ts.beatUnit as TimeSignature['beatUnit']
  }
}

function lengthOf(ts: TimeSignature): number {
  return (ts.beats * 4) / ts.beatUnit
}

function usableItems(reading: LineReading, j: number): { staff: StaffName; item: ReadItem }[] {
  const out: { staff: StaffName; item: ReadItem }[] = []
  for (const s of reading.staves) {
    for (const voice of s.measures[j]?.voices ?? []) {
      for (const item of voice.items ?? []) {
        if (
          isNum(item.start) &&
          item.start >= 0 &&
          item.start < MAX_BEATS &&
          isNum(item.duration) &&
          item.duration > 0 &&
          item.duration <= MAX_BEATS
        ) {
          out.push({ staff: s.staff, item })
        }
      }
    }
  }
  return out
}

/**
 * Joins the readings of every line (in order) into one Song. Measures are numbered from 0 and
 * follow the time signatures. Treble is the right hand and bass the left. Ties become one longer
 * note. A bar cut by a line break is joined; a pickup bar is padded so its notes end at the bar line.
 * Bar sums are not checked here, but the result is structurally valid for `validateSong`.
 */
export function assembleSong(readings: LineReading[], meta: AssembleMeta): Song {
  return assembleSongWithSpans(readings, meta).song
}

/** The beats and bars one reading covers in the joined song. A bar cut by a line break is in both lines. */
export interface ReadingSpan {
  startBeat: number
  endBeat: number
  firstMeasure: number
  lastMeasure: number
}

/**
 * Same as `assembleSong`, and also says which beats and bars each reading covers. `spans` has one
 * entry per reading, in order; it is undefined for a reading with no bars.
 */
export function assembleSongWithSpans(
  readings: LineReading[],
  meta: AssembleMeta
): { song: Song; spans: (ReadingSpan | undefined)[] } {
  const spans: (ReadingSpan | undefined)[] = []
  const measures: Measure[] = []
  const tempos: TempoChange[] = []
  const defaultBpm = Math.min(300, Math.max(20, meta.defaultBpm ?? DEFAULT_BPM))
  let signature: TimeSignature = { beats: 4, beatUnit: 4 }
  let pendingSignature: TimeSignature | undefined
  let end = 0
  let openExtent = 0
  let keyFifths: number | undefined
  let previous: LineReading | undefined
  const raws: Raw[] = []
  const tied: Raw[] = []

  for (const reading of readings) {
    const count = Math.min(
      MAX_LINE_MEASURES,
      Math.max(0, ...reading.staves.map((s) => s.measures.length))
    )
    if (count === 0) {
      spans.push(undefined)
      continue
    }

    if (keyFifths === undefined && isWhole(reading.keyFifths)) {
      keyFifths = Math.min(7, Math.max(-7, reading.keyFifths))
    }
    const join =
      previous !== undefined &&
      measures.length > 0 &&
      (previous.endsMidMeasure === true || reading.startsMidMeasure === true)
    const pickup = previous === undefined && reading.startsMidMeasure === true
    const firstMeasure = join ? measures.length - 1 : measures.length
    pendingSignature = validSignature(reading.timeSignature) ?? pendingSignature

    for (let j = 0; j < count; j++) {
      let offset = 0
      if (j === 0 && join) {
        offset = openExtent
      } else {
        if (pendingSignature) {
          signature = pendingSignature
          pendingSignature = undefined
        }
        measures.push({
          index: measures.length,
          start: round(end),
          timeSignature: signature
        })
        end += lengthOf(signature)
      }
      const measure = measures[measures.length - 1]
      const items = usableItems(reading, j)

      if (j === 0 && pickup) {
        const extent = Math.max(0, ...items.map((x) => x.item.start + x.item.duration))
        const length = lengthOf(measure.timeSignature)
        if (extent > 0 && extent < length) offset = round(length - extent)
      }

      if (j === 0 && isNum(reading.tempo) && reading.tempo > 0) {
        const bpm = Math.round(Math.min(300, Math.max(20, reading.tempo)) * 100) / 100
        const start = pickup ? measure.start : round(measure.start + offset)
        if (tempos.length === 0 && start > 0) tempos.push({ start: 0, bpm: defaultBpm })
        const last = tempos[tempos.length - 1]
        if (last && last.start === start) last.bpm = bpm
        else if (!last || last.bpm !== bpm) tempos.push({ start, bpm })
      }

      let extentHere = offset
      for (const { staff, item } of items) {
        extentHere = Math.max(extentHere, offset + item.start + item.duration)
        if (item.kind === 'rest') continue
        const pitches = Array.isArray(item.pitches) ? item.pitches : []
        pitches.forEach((name, pi) => {
          const pitch = typeof name === 'string' ? pitchNameToMidi(name) : undefined
          if (pitch === undefined) return
          const start = round(measure.start + offset + item.start)
          const f = item.finger?.[pi]
          const raw: Raw = {
            hand: staff === 'treble' ? 'right' : 'left',
            pitch,
            start,
            end: round(start + item.duration),
            confidence: item.unsure !== undefined ? LOW_CONFIDENCE : 1
          }
          if (isWhole(f) && f >= 1 && f <= 5) raw.finger = f as Finger

          const idx = tied.findIndex(
            (t) =>
              t.hand === raw.hand && t.pitch === pitch && Math.abs(t.end - start) < TIE_TOLERANCE
          )
          let target = raw
          if (idx >= 0) {
            target = tied[idx]
            target.end = raw.end
            target.confidence = Math.min(target.confidence, raw.confidence)
            tied.splice(idx, 1)
          } else {
            raws.push(raw)
          }
          if (item.tieToNext === true) tied.push(target)
        })
      }
      openExtent = extentHere
    }
    previous = reading
    spans.push({
      startBeat: measures[firstMeasure].start,
      endBeat: 0,
      firstMeasure,
      lastMeasure: measures.length - 1
    })
  }

  if (measures.length === 0) {
    measures.push({ index: 0, start: 0, timeSignature: signature })
    end = lengthOf(signature)
  }

  raws.sort((a, b) => a.start - b.start || a.pitch - b.pitch || a.hand.localeCompare(b.hand))
  const notes: Note[] = []
  const merged: Raw[] = []
  for (const r of raws) {
    if (!(r.end > r.start)) continue
    // The same note written twice (two voices sharing a notehead) is one note.
    const same = merged[merged.length - 1]
    if (same && same.hand === r.hand && same.pitch === r.pitch && same.start === r.start) {
      same.end = Math.max(same.end, r.end)
      same.confidence = Math.min(same.confidence, r.confidence)
      same.finger = same.finger ?? r.finger
      continue
    }
    merged.push(r)
  }
  for (const r of merged) {
    const note: Note = {
      id: `n${notes.length + 1}`,
      pitch: r.pitch,
      start: r.start,
      duration: round(r.end - r.start),
      hand: r.hand,
      confidence: r.confidence
    }
    if (r.finger !== undefined) {
      note.finger = r.finger
      note.fingerSource = 'printed'
    }
    notes.push(note)
  }

  // A note must start inside a bar: add bars when the music runs past the last one.
  const lastStart = notes.reduce((max, n) => Math.max(max, n.start), 0)
  const addLimit = Math.min(MAX_MEASURES, measures.length + MAX_ADDED_MEASURES)
  while (end <= lastStart && measures.length < addLimit) {
    const ts = measures[measures.length - 1].timeSignature
    measures.push({
      index: measures.length,
      start: round(end),
      timeSignature: ts
    })
    end += lengthOf(ts)
  }

  // Anything that still starts past the last bar is dropped, so the song stays valid.
  for (let i = notes.length - 1; i >= 0; i--) if (notes[i].start >= end) notes.splice(i, 1)

  if (tempos.length === 0 || tempos[0].start !== 0) tempos.unshift({ start: 0, bpm: defaultBpm })

  // The end of each reading is the end of its last bar.
  for (const span of spans) {
    if (!span) continue
    const last = measures[span.lastMeasure]
    span.endBeat = round(last.start + lengthOf(last.timeSignature))
  }

  const composer = meta.composer?.trim()
  const song: Song = {
    formatVersion: 1,
    id: meta.id,
    title: meta.title.trim() || 'Untitled',
    ...(composer ? { composer } : {}),
    keyFifths: keyFifths ?? 0,
    measures,
    tempos,
    notes,
    source: { kind: 'sheet', fileName: meta.fileName.trim() || 'scan' }
  }
  return { song, spans }
}
