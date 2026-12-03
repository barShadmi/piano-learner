// Turns the notes read from a falling-note video (in seconds) into a Song (in beats):
// finds the tempo, lines the notes up on a grid, and builds 3/4 or 4/4 bars, with a pickup when the notes show one.
// Pure TypeScript: no screen code and no Node APIs.
import type { Hand, Measure, Note, Song, SongSource } from './song'
import { HIGHEST_PITCH, LOWEST_PITCH, type VideoNote } from './video'

export interface VideoSongOptions {
  title: string
  source: Extract<SongSource, { kind: 'video' }>
  /** Song id. Missing means a new random one. */
  id?: string
}

export interface VideoSongResult {
  song: Song
  /** The tempo found, whole quarter notes per minute, 50..140. */
  bpm: number
  /** 0..1: how well the notes sat on the beat grid. Low means the tempo is a guess. */
  quality: number
  /** The time in the video, in seconds, of beat 0 of the song (the start of bar 1). Can be below 0 when the music starts at once after a pickup. */
  startS: number
}

const MIN_BPM = 50
const MAX_BPM = 140
const DEFAULT_BPM = 100
/** Notes of one hand that start this close together (seconds) are one chord. */
const CHORD_WINDOW_S = 0.055
/** Starts snap to a sixteenth note, which is a quarter of a beat. */
const STEP = 0.25
/** The tempo search looks at an eighth-note grid, which is half a beat. */
const SEARCH_STEP = 0.5
/** A tiny push towards a usual tempo (near 100) when two tempos fit equally well, like 50 and 100. */
const USUAL_BPM = 100
const USUAL_PREFERENCE = 0.003
/** Note ends in videos come a little early: a note shows about this share of its true length. */
const SHOWN_LENGTH = 0.9
/** Note lengths in beats: sixteenth up to two bars. */
const DURATIONS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8]

/** A note drawn at least this share of the time to the next note of its hand can show the usual cut of the video. */
const LEGATO_SHARE = 0.6
/** The time to the next note counts as a named note value when it is this close (as a share of the value). */
const NAMED_TOLERANCE = 0.08
/** A note drawn this much (seconds) longer than the time to the next note is held under the next notes. */
const HELD_SLACK_S = 0.03
/** How far (seconds, or this share of the usual cut) a cut may differ from the usual cut of the video and still match it. */
const CUT_SLACK_S = 0.04
const CUT_SLACK_SHARE = 0.25
/** A rest has to be at least this long (beats) to explain a note that is shorter than the time to the next one. */
const MIN_REST = 0.25
/** Note values that are dotted: in the doubt band the plain neighbour wins. */
const DOTTED = [0.75, 1.5, 3, 6]

/** A note is "unsure" when its start is more than this share of a sixteenth off the grid. */
const UNSURE_OFF = 0.4
/** Or when its length is this deep inside the gap between two note values (0.5 = exactly between). */
const UNSURE_LENGTH_MIN = 0.35
const UNSURE_LENGTH_MAX = 0.65
/** Or when it is shorter than this many beats. */
const UNSURE_SHORT = 0.15
/** A non-zero bar offset or a 3/4 meter must beat the plain choice by this factor. */
const OFFSET_MARGIN = 1.25
const METER_MARGIN = 1.3
/** Each accidental in a key must save more than this share of the notes to be worth it. */
const KEY_COST = 0.02

interface Cluster {
  hand: Hand
  time: number
  members: VideoNote[]
}

function usable(n: VideoNote): boolean {
  return (
    Number.isFinite(n.startS) &&
    Number.isFinite(n.endS) &&
    n.endS > n.startS &&
    Number.isInteger(n.pitch) &&
    n.pitch >= LOWEST_PITCH &&
    n.pitch <= HIGHEST_PITCH &&
    (n.hand === 'left' || n.hand === 'right')
  )
}

/** Groups notes of one hand whose starts are almost the same, so a chord is quantised as one. */
function clusterChords(notes: VideoNote[]): Cluster[] {
  const clusters: Cluster[] = []
  for (const hand of ['left', 'right'] as const) {
    const own = notes.filter((n) => n.hand === hand).sort((a, b) => a.startS - b.startS)
    let current: VideoNote[] = []
    const flush = (): void => {
      if (current.length === 0) return
      const time = current.reduce((sum, n) => sum + n.startS, 0) / current.length
      clusters.push({ hand, time, members: current })
      current = []
    }
    for (const n of own) {
      if (current.length > 0 && n.startS - current[0].startS > CHORD_WINDOW_S) flush()
      current.push(n)
    }
    flush()
  }
  return clusters.sort((a, b) => a.time - b.time)
}

interface Fit {
  /** Time of a grid line, seconds */
  phase: number
  /** Mean distance to the nearest grid line, as a share of the grid step (0..0.5) */
  error: number
}

/** Best grid of the given step for these times: the typical phase, and how far notes are off it. */
function fitGrid(times: number[], step: number): Fit {
  let sin = 0
  let cos = 0
  for (const t of times) {
    const a = (2 * Math.PI * t) / step
    sin += Math.sin(a)
    cos += Math.cos(a)
  }
  const phase = ((Math.atan2(sin, cos) / (2 * Math.PI)) * step + step) % step
  let total = 0
  for (const t of times) {
    const k = Math.round((t - phase) / step)
    total += Math.abs(t - phase - k * step) / step
  }
  return { phase, error: total / times.length }
}

/** True when a length (in beats) is very short or sits in the middle between two note values. */
function lengthIsDoubtful(wanted: number): boolean {
  if (wanted < UNSURE_SHORT) return true
  for (let i = 0; i + 1 < DURATIONS.length; i++) {
    const lo = DURATIONS[i]
    const hi = DURATIONS[i + 1]
    if (wanted >= lo && wanted <= hi) {
      const share = (wanted - lo) / (hi - lo)
      return share > UNSURE_LENGTH_MIN && share < UNSURE_LENGTH_MAX
    }
  }
  return false
}

/** The note value for a length in beats; in the doubt band between two values a plain one beats a dotted one. */
function roundToValue(wanted: number): number {
  const nearest = DURATIONS.reduce((best, d) => (Math.abs(d - wanted) < Math.abs(best - wanted) ? d : best))
  if (!lengthIsDoubtful(wanted) || !DOTTED.includes(nearest)) return nearest
  const i = DURATIONS.indexOf(nearest)
  const neighbours = [DURATIONS[i - 1], DURATIONS[i + 1]].filter((d) => d !== undefined && !DOTTED.includes(d))
  return neighbours.reduce((best, d) => (Math.abs(d - wanted) < Math.abs(best - wanted) ? d : best), neighbours[0])
}

/** The note value (beats) a time to the next note matches, or undefined when it is not a note value. */
function namedValue(beats: number): number | undefined {
  if (!Number.isFinite(beats)) return undefined
  return DURATIONS.find((d) => Math.abs(beats - d) <= NAMED_TOLERANCE * d)
}

function median(values: number[]): number | undefined {
  if (values.length === 0) return undefined
  const sorted = [...values].sort((a, b) => a - b)
  const mid = sorted.length >> 1
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

interface LengthInput {
  /** Beats the note is drawn, from its start */
  length: number
  /** Beats to the next start of the same hand; Infinity for the last one */
  gap: number
}

/** The old reading of a drawn length: the note shows about SHOWN_LENGTH of its value. */
function drawnReading(length: number): { duration: number; unsure: boolean } {
  const wanted = length / SHOWN_LENGTH
  return { duration: roundToValue(wanted), unsure: lengthIsDoubtful(wanted) }
}

interface Cut {
  /** Seconds */
  value: number
  /** False when no note is drawn most of the way to the next one, so the cut is only a guess from shorter notes. */
  firm: boolean
}

/**
 * The usual cut of the video: how much shorter than the time to the next note a note is drawn.
 * Taken from notes whose next start is a plain named value and that are drawn most of the way to it.
 */
function usualCut(notes: LengthInput[], beatS: number): Cut | undefined {
  const firm: number[] = []
  const guess: number[] = []
  for (const n of notes) {
    const named = namedValue(n.gap)
    if (named === undefined || DOTTED.includes(named) || n.length > n.gap) continue
    const cutS = (n.gap - n.length) * beatS
    if (n.length >= LEGATO_SHARE * n.gap - 1e-6) firm.push(cutS)
    else guess.push(cutS)
  }
  const value = median(firm)
  if (value !== undefined) return { value, firm: true }
  const guessed = median(guess)
  return guessed === undefined ? undefined : { value: guessed, firm: false }
}

/**
 * The length of a note that has a next note in its hand. A note drawn up to the next one, with the usual cut of the video,
 * is written up to that note (a named value); a note drawn well short of it keeps its rest; a note drawn longer is held.
 * When the two readings differ and the cut does not settle it, the note is marked.
 */
function lengthBeforeNext(n: LengthInput, usual: Cut | undefined, beatS: number): { duration: number; unsure: boolean } {
  const old = drawnReading(n.length)
  const named = namedValue(n.gap)
  const lengthS = n.length * beatS
  const gapS = n.gap * beatS
  if (named === undefined || lengthS > gapS + HELD_SLACK_S) return old
  const own = gapS - lengthS
  const cut = usual?.value
  if (usual === undefined || cut === undefined) {
    if (old.duration === named) return { duration: named, unsure: old.unsure }
    // No other note shows the cut of this video: guess, and mark it.
    return { duration: n.length >= LEGATO_SHARE * n.gap ? named : old.duration, unsure: true }
  }
  const slack = Math.max(CUT_SLACK_S, CUT_SLACK_SHARE * cut)
  if (Math.abs(own - cut) <= slack) {
    // A cut that is only a guess from short notes does not outweigh the drawn length: keep the rest and mark it.
    return usual.firm || old.duration === named ? { duration: named, unsure: false } : { duration: old.duration, unsure: true }
  }
  if (old.duration === named) return { duration: named, unsure: old.unsure }
  if (own > cut + slack) {
    // Drawn well short: a rest, when the old reading leaves room for one of at least a sixteenth.
    const clearRest = !old.unsure && old.duration <= n.gap - MIN_REST + 1e-9
    return { duration: old.duration, unsure: !clearRest }
  }
  return { duration: named, unsure: true }
}

/** How much a note says "a bar starts here": left hand and long notes count more. */
function downbeatWeight(n: Note): number {
  return 1 + (n.hand === 'left' ? 2 : 0) + (n.duration >= 2 ? 1 : 0)
}

/**
 * Picks the bar length (3 or 4 beats) and how many beats of pickup come before the first bar,
 * from where the left-hand and long notes start. When in doubt: 4/4 with no pickup.
 */
function chooseMeter(notes: Note[]): { beats: 3 | 4; offset: number } {
  const total = notes.reduce((sum, n) => sum + downbeatWeight(n), 0)
  if (notes.length < 6) return { beats: 4, offset: 0 }
  const fit = (beats: number): { offset: number; lift: number } => {
    const scores = Array.from({ length: beats }, (_, offset) =>
      notes.reduce(
        (sum, n) => ((n.start + offset) % beats === 0 ? sum + downbeatWeight(n) : sum),
        0
      )
    )
    let best = 0
    for (let o = 1; o < beats; o++) if (scores[o] > scores[best] * OFFSET_MARGIN) best = o
    return { offset: best, lift: (scores[best] * beats) / total }
  }
  const four = fit(4)
  const three = fit(3)
  return three.lift > four.lift * METER_MARGIN
    ? { beats: 3, offset: three.offset }
    : { beats: 4, offset: four.offset }
}

/** The key (sharps positive, flats negative) whose scale holds the most of the notes, simple keys first. */
function guessKey(notes: Note[]): number {
  if (notes.length === 0) return 0
  let best = 0
  let bestCost = Infinity
  for (let fifths = -5; fifths <= 6; fifths++) {
    const tonic = (((fifths * 7) % 12) + 12) % 12
    const out = notes.filter((n) => !MAJOR_STEPS.includes((n.pitch - tonic + 120) % 12)).length
    const cost = out / notes.length + KEY_COST * Math.abs(fifths)
    if (cost < bestCost - 1e-9) {
      bestCost = cost
      best = fifths
    }
  }
  return best
}
const MAJOR_STEPS = [0, 2, 4, 5, 7, 9, 11]

function newId(): string {
  return globalThis.crypto.randomUUID()
}

export function songFromVideoNotes(input: VideoNote[], options: VideoSongOptions): VideoSongResult {
  const notes = input.filter(usable)
  const clusters = clusterChords(notes)
  const times = clusters.map((c) => c.time)
  const distinct = new Set(times.map((t) => Math.round(t * 1000))).size

  let bpm = DEFAULT_BPM
  let quality = 0
  if (distinct >= 2) {
    let bestScore = Infinity
    let bestError = 0.5
    for (let b = MIN_BPM; b <= MAX_BPM; b++) {
      const step = (60 / b) * SEARCH_STEP
      const { error } = fitGrid(times, step)
      const score = error + USUAL_PREFERENCE * Math.abs(Math.log(b / USUAL_BPM))
      if (score < bestScore) {
        bestScore = score
        bestError = error
        bpm = b
      }
    }
    // Random starts give an error of 0.25. Very few notes can fit by luck, so they count for less.
    const fit = Math.max(0, Math.min(1, 1 - 4 * bestError))
    quality = fit * Math.min(1, distinct / 8)
  }

  const beatS = 60 / bpm
  const gridS = beatS * SEARCH_STEP
  let t0 = 0
  if (times.length > 0) {
    const { phase } = fitGrid(times, gridS)
    t0 = phase + Math.round((times[0] - phase) / gridS) * gridS
  }
  const stepS = beatS * STEP

  // Snap every chord to the grid, then list its notes.
  interface Placed {
    pitch: number
    start: number
    length: number
    /** Beats to the next start of the same hand; Infinity for the last one. */
    gap: number
    hand: Hand
    /** How far the start was from the grid, as a share of a sixteenth */
    offShare: number
    /** The note value read for it, beats, and whether it needs a check */
    duration: number
    lengthUnsure: boolean
  }
  const placed: Placed[] = []
  for (const c of clusters) {
    const start = Math.max(0, Math.round((c.time - t0) / stepS)) * STEP
    for (const n of c.members) {
      const off = Math.abs(n.startS - (t0 + start * beatS))
      placed.push({
        pitch: n.pitch,
        start,
        length: (n.endS - c.time) / beatS,
        gap: Infinity,
        hand: n.hand,
        offShare: off / stepS,
        duration: 0,
        lengthUnsure: false
      })
    }
  }

  // Time to the next start of the same hand: sorted unique starts, then a binary search for the next larger one.
  for (const hand of ['left', 'right'] as const) {
    const starts = [...new Set(placed.filter((p) => p.hand === hand).map((p) => p.start))].sort((a, b) => a - b)
    for (const p of placed) {
      if (p.hand !== hand) continue
      let low = 0
      let high = starts.length
      while (low < high) {
        const mid = (low + high) >> 1
        if (starts[mid] > p.start) high = mid
        else low = mid + 1
      }
      if (low < starts.length) p.gap = starts[low] - p.start
    }
  }

  // The note values: first the notes that have a next note in their hand, then the last note of each hand.
  const cut = usualCut(placed.filter((p) => p.gap !== Infinity), beatS)
  for (const p of placed) {
    if (p.gap === Infinity) continue
    const got = lengthBeforeNext(p, cut, beatS)
    p.duration = got.duration
    p.lengthUnsure = got.unsure
  }
  for (const hand of ['left', 'right'] as const) {
    const used = new Set(placed.filter((p) => p.hand === hand && p.gap !== Infinity).map((p) => p.duration))
    for (const p of placed) {
      if (p.hand !== hand || p.gap !== Infinity) continue
      const got = drawnReading(p.length)
      p.duration = got.duration
      // A dotted value that no other note of the hand uses is more likely a short plain note.
      const dottedAlone = DOTTED.includes(got.duration) && !used.has(got.duration)
      // Drawn up to a next note with the usual cut, it would be another value: then the video does not say which.
      const other = cut === undefined ? got.duration : roundToValue(p.length + cut.value / beatS)
      p.lengthUnsure = got.unsure || dottedAlone || other !== got.duration
    }
  }

  // One note per key at a time: of two notes that start together keep the longer, and
  // cut each note off where the next one on the same key begins.
  const byPitch = new Map<number, Placed[]>()
  for (const p of placed) {
    const list = byPitch.get(p.pitch) ?? []
    list.push(p)
    byPitch.set(p.pitch, list)
  }
  const finished: Note[] = []
  for (const list of byPitch.values()) {
    list.sort((a, b) => a.start - b.start || b.length - a.length)
    const kept = list.filter((p, i) => i === 0 || p.start > list[i - 1].start)
    kept.forEach((p, i) => {
      const next = kept[i + 1]
      let duration = p.duration
      const lengthUnsure = p.lengthUnsure
      const unsure = p.offShare > UNSURE_OFF || lengthUnsure
      if (next !== undefined) duration = Math.min(duration, next.start - p.start)
      finished.push({
        id: '',
        pitch: p.pitch,
        start: p.start,
        duration,
        hand: p.hand,
        confidence: unsure ? 0.5 : 1
      })
    })
  }
  finished.sort((a, b) => a.start - b.start || a.pitch - b.pitch)
  finished.forEach((n, i) => {
    n.id = `n${i + 1}`
  })

  const { beats, offset } = chooseMeter(finished)
  for (const n of finished) n.start += offset

  const lastBeat = finished.reduce((end, n) => Math.max(end, n.start + n.duration), 0)
  const measureCount = Math.max(1, Math.ceil(lastBeat / beats))
  const measures: Measure[] = Array.from({ length: measureCount }, (_, index) => ({
    index,
    start: index * beats,
    timeSignature: { beats, beatUnit: 4 }
  }))

  const song: Song = {
    formatVersion: 1,
    id: options.id ?? newId(),
    title: options.title,
    keyFifths: guessKey(finished),
    measures,
    tempos: [{ start: 0, bpm }],
    notes: finished,
    source: options.source
  }
  return { song, bpm, quality, startS: t0 - offset * beatS }
}
