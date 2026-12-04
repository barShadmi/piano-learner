// Turns the notes read from a falling-note video (in seconds) into a Song (in beats):
// finds the tempo, lines the notes up on a grid, and builds 3/4 or 4/4 bars, with a pickup when the notes show one.
// Pure TypeScript: no screen code and no Node APIs.
import type { Hand, Measure, Note, Song, SongSource } from './song'
import { HIGHEST_PITCH, LOWEST_PITCH, type VideoNote } from './video'
import { clusterChords, fitGrid } from './videoGrid'
import { assignLengths } from './videoLengths'
import { chooseMeter, guessKey } from './videoMeter'
import { spellBlackKeys, type Spelling } from './videoSpelling'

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
  /** True when the tempo is a doubtful guess: the review should offer half and double speed. */
  tempoUnsure: boolean
  /** Black keys: sharp or flat, by note id. White keys are not listed. */
  spelling: Record<string, Spelling>
  /** What the code guessed by itself, so the review can show it next to what was chosen. */
  guess: { bpm: number; beatsPerBar: 3 | 4; pickup: number; keyFifths: number }
}

/** Choices that replace the guesses, so the review can re-run without scanning the video again. */
export interface VideoSongOverrides {
  /** Quarter notes per minute (half or double speed). */
  bpm?: number
  beatsPerBar?: 3 | 4
  /** Sixteenth notes of pickup before the first bar. */
  pickup?: number
  keyFifths?: number
}

/** The range of tempos the review may ask for. */
const OVERRIDE_MIN_BPM = 20
const OVERRIDE_MAX_BPM = 300
/** Below SLOW_BPM a double speed is plausible; above FAST_BPM a half speed is. */
const SLOW_BPM = 60
const FAST_BPM = 180
/** Below this fit quality the tempo is a guess. */
const UNSURE_QUALITY = 0.3

/** True when the tempo guess is doubtful: a very low fit, or very slow or fast with a plausible double or half. */
export function tempoDoubtful(bpm: number, quality: number): boolean {
  if (quality < UNSURE_QUALITY) return true
  if (bpm < SLOW_BPM) return bpm * 2 <= OVERRIDE_MAX_BPM
  if (bpm > FAST_BPM) return bpm / 2 >= OVERRIDE_MIN_BPM
  return false
}

const MIN_BPM = 50
const MAX_BPM = 140
const DEFAULT_BPM = 100
/** Starts snap to a sixteenth note, which is a quarter of a beat. */
const STEP = 0.25
/** The tempo search looks at an eighth-note grid, which is half a beat. */
const SEARCH_STEP = 0.5
/** A tiny push towards a usual tempo (near 100) when two tempos fit equally well, like 50 and 100. */
const USUAL_BPM = 100
const USUAL_PREFERENCE = 0.003

/** A note is "unsure" when its start is more than this share of a sixteenth off the grid. */
const UNSURE_OFF = 0.4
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

function newId(): string {
  return globalThis.crypto.randomUUID()
}

/**
 * Time to the next start of the same hand, per note (Infinity for the last one): sorted unique starts per hand,
 * then a binary search for the next larger one.
 */
export function nextSameHandGaps(placed: ReadonlyArray<{ hand: Hand; start: number }>): number[] {
  const gaps = placed.map(() => Infinity)
  for (const hand of ['left', 'right'] as const) {
    const starts = [...new Set(placed.filter((p) => p.hand === hand).map((p) => p.start))].sort((a, b) => a - b)
    placed.forEach((p, i) => {
      if (p.hand !== hand) return
      let low = 0
      let high = starts.length
      while (low < high) {
        const mid = (low + high) >> 1
        if (starts[mid] > p.start) high = mid
        else low = mid + 1
      }
      if (low < starts.length) gaps[i] = starts[low] - p.start
    })
  }
  return gaps
}

export function songFromVideoNotes(
  input: VideoNote[],
  options: VideoSongOptions,
  overrides: VideoSongOverrides = {}
): VideoSongResult {
  const notes = input.filter(usable)
  const clusters = clusterChords(notes)
  const times = clusters.map((c) => c.time)
  const distinct = new Set(times.map((t) => Math.round(t * 1000))).size

  let bpm = DEFAULT_BPM
  let quality = 0
  const fixedBpm =
    overrides.bpm !== undefined && Number.isFinite(overrides.bpm)
      ? Math.min(OVERRIDE_MAX_BPM, Math.max(OVERRIDE_MIN_BPM, Math.round(overrides.bpm)))
      : undefined
  let guessedBpm = DEFAULT_BPM
  const qualityOf = (error: number): number => {
    // Random starts give an error of 0.25. Very few notes can fit by luck, so they count for less.
    const fit = Math.max(0, Math.min(1, 1 - 4 * error))
    return fit * Math.min(1, distinct / 8)
  }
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
    quality = qualityOf(bestError)
    guessedBpm = bpm
    if (fixedBpm !== undefined) {
      bpm = fixedBpm
      quality = qualityOf(fitGrid(times, (60 / bpm) * SEARCH_STEP).error)
    }
  } else if (fixedBpm !== undefined) bpm = fixedBpm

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

  const gaps = nextSameHandGaps(placed)
  placed.forEach((p, i) => (p.gap = gaps[i]))

  assignLengths(placed, beatS)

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

  const guessedMeter = chooseMeter(finished)
  const { beats, offset } = chooseMeter(finished, overrides.beatsPerBar)
  // A pickup of p sixteenths means the first bar starts p/4 beats after the first note: shift the notes the rest of the bar.
  const pickup = overrides.pickup
  const shiftBeats =
    pickup !== undefined && Number.isFinite(pickup) && pickup >= 0
      ? ((beats * 4 - (Math.round(pickup) % (beats * 4))) % (beats * 4)) / 4
      : offset
  for (const n of finished) n.start += shiftBeats

  const lastBeat = finished.reduce((end, n) => Math.max(end, n.start + n.duration), 0)
  const measureCount = Math.max(1, Math.ceil(lastBeat / beats))
  const measures: Measure[] = Array.from({ length: measureCount }, (_, index) => ({
    index,
    start: index * beats,
    timeSignature: { beats, beatUnit: 4 }
  }))

  const guessedKey = guessKey(finished)
  const keyFifths =
    overrides.keyFifths !== undefined && Number.isInteger(overrides.keyFifths)
      ? Math.max(-7, Math.min(7, overrides.keyFifths))
      : guessedKey
  const spelling = spellBlackKeys(finished, keyFifths)
  for (const n of finished) if (spelling[n.id] !== undefined) n.spelling = spelling[n.id]
  const song: Song = {
    formatVersion: 1,
    id: options.id ?? newId(),
    title: options.title,
    keyFifths,
    measures,
    tempos: [{ start: 0, bpm }],
    notes: finished,
    source: options.source
  }
  const guess = {
    bpm: guessedBpm,
    beatsPerBar: guessedMeter.beats,
    pickup: ((guessedMeter.beats - guessedMeter.offset) % guessedMeter.beats) * 4,
    keyFifths: guessedKey
  }
  return {
    song,
    bpm,
    quality,
    startS: t0 - shiftBeats * beatS,
    tempoUnsure: fixedBpm === undefined && tempoDoubtful(bpm, quality),
    spelling,
    guess
  }
}
