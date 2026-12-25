// Sight-reading drills: the eight levels, the made lines, the scoring and the saved level.
// Pure TypeScript. No DOM, no Node APIs. Lines are made from rules and a seed, so the same seed always gives the same line.

import { readSetting, writeSetting, type SettingStorage } from './localSetting'
import type { MatchSummary } from './matching'
import type { Hand, Note, Song } from './song/types'

export interface SightLevel {
  number: number
  name: string
  description: string
}

/** The eight levels, in order. */
export const LEVELS: readonly SightLevel[] = [
  { number: 1, name: 'Right hand, C position', description: 'Right hand, C to G, quarter notes, steps and repeats only.' },
  { number: 2, name: 'Right hand, small skips', description: 'Right hand, C to G, quarter and half notes, small skips.' },
  { number: 3, name: 'Right hand, one octave', description: 'Right hand, C to C an octave up, quarter, half and eighth-note pairs.' },
  { number: 4, name: 'Left hand, bass clef', description: 'Left hand alone, C3 to C4, quarter and half notes.' },
  { number: 5, name: 'Both hands, a third apart', description: 'Both hands, one note each, the left hand a third below the right.' },
  { number: 6, name: 'Right hand, one sharp or flat', description: 'Right hand in G or F major, quarters, halves and eighths.' },
  { number: 7, name: 'Both hands, G or F', description: 'Both hands in G or F major, eighths allowed, left hand a note per beat or half.' },
  { number: 8, name: 'Both hands, D or B flat', description: 'Both hands in D or B flat major, dotted halves and eighths, small jumps.' }
]

const MAX_LEVEL = 8
const BARS = 4
const BEATS_PER_BAR = 4
const PASS_PITCH_PCT = 80
const PASS_TIMING_PCT = 60

// Rhythm patterns: each list sums to one bar (4 beats). Eighth notes come in pairs that fill one beat.
const QUARTERS: number[][] = [[1, 1, 1, 1]]
const QUARTER_HALF: number[][] = [
  [1, 1, 1, 1],
  [2, 2],
  [2, 1, 1],
  [1, 1, 2]
]
const WITH_EIGHTHS: number[][] = [
  ...QUARTER_HALF,
  [0.5, 0.5, 1, 1, 1],
  [1, 1, 1, 0.5, 0.5],
  [0.5, 0.5, 2, 1],
  [2, 0.5, 0.5, 1],
  [1, 0.5, 0.5, 2]
]
const DOTTED: number[][] = [
  [3, 1],
  [1, 3],
  [3, 0.5, 0.5],
  [0.5, 0.5, 3],
  [2, 2],
  [1, 1, 1, 1],
  [2, 1, 1],
  [1, 1, 2],
  [0.5, 0.5, 1, 1, 1],
  [1, 0.5, 0.5, 2]
]

interface Lane {
  /** Lowest and highest MIDI pitch, both allowed. */
  range: [number, number]
  rhythms: number[][]
  /** Largest move between two notes of this hand, in scale steps (a step is one note of the key). */
  maxStep: number
}

interface Plan {
  bpm: number
  /** Keys (keyFifths) a line can be in. */
  keys: number[]
  right?: Lane
  left?: Lane
  /** Level 5: the left hand plays the right hand's note a third (two scale steps) lower, with the same rhythm. */
  leftThird?: boolean
}

const PLANS: Record<number, Plan> = {
  1: { bpm: 60, keys: [0], right: { range: [60, 67], rhythms: QUARTERS, maxStep: 1 } },
  2: { bpm: 60, keys: [0], right: { range: [60, 67], rhythms: QUARTER_HALF, maxStep: 2 } },
  3: { bpm: 60, keys: [0], right: { range: [60, 72], rhythms: WITH_EIGHTHS, maxStep: 7 } },
  4: { bpm: 70, keys: [0], left: { range: [48, 60], rhythms: QUARTER_HALF, maxStep: 2 } },
  5: { bpm: 70, keys: [0], right: { range: [60, 67], rhythms: QUARTER_HALF, maxStep: 2 }, leftThird: true },
  6: { bpm: 70, keys: [1, -1], right: { range: [60, 72], rhythms: WITH_EIGHTHS, maxStep: 2 } },
  7: {
    bpm: 80,
    keys: [1, -1],
    right: { range: [60, 72], rhythms: WITH_EIGHTHS, maxStep: 2 },
    // The left hand stops at 59 (B3) so the two hands never share a pitch: no key can be held by both at once.
    left: { range: [48, 59], rhythms: QUARTER_HALF, maxStep: 2 }
  },
  8: {
    bpm: 80,
    keys: [2, -2],
    right: { range: [60, 72], rhythms: DOTTED, maxStep: 4 },
    left: { range: [48, 59], rhythms: DOTTED, maxStep: 4 }
  }
}

// Pitch classes of a major scale, counted from its tonic.
const MAJOR_STEPS = [0, 2, 4, 5, 7, 9, 11]

/** The tonic's pitch class (0 = C) for a key signature: each sharp is a fifth up, each flat a fifth down. */
function tonicOf(fifths: number): number {
  return (((7 * fifths) % 12) + 12) % 12
}

function inKey(pitch: number, fifths: number): boolean {
  const pitchClass = (((pitch - tonicOf(fifths)) % 12) + 12) % 12
  return MAJOR_STEPS.includes(pitchClass)
}

/** Moves a pitch that is in the key by a number of scale steps (up for positive, down for negative). */
function shiftSteps(pitch: number, steps: number, fifths: number): number {
  const direction = steps < 0 ? -1 : 1
  let left = Math.abs(steps)
  let current = pitch
  while (left > 0) {
    current += direction
    if (inKey(current, fifths)) left--
  }
  return current
}

/** A small seeded random number generator (mulberry32). Gives numbers from 0 up to, not including, 1. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function pick<T>(rng: () => number, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length)]
}

function clampLevel(level: number): number {
  if (!Number.isFinite(level)) return 1
  return Math.min(MAX_LEVEL, Math.max(1, Math.floor(level)))
}

/** The next pitch of one hand: a move of at most maxStep steps, and never a fourth repeat of the same pitch. */
function nextPitch(rng: () => number, lane: Lane, fifths: number, past: number[]): number {
  const last = past[past.length - 1]
  if (last === undefined) {
    const starts: number[] = []
    for (let p = lane.range[0]; p <= lane.range[1]; p++) if (inKey(p, fifths)) starts.push(p)
    return pick(rng, starts)
  }
  const options: number[] = []
  for (let steps = -lane.maxStep; steps <= lane.maxStep; steps++) {
    const p = shiftSteps(last, steps, fifths)
    if (p < lane.range[0] || p > lane.range[1]) continue
    const threeInARow = past.length >= 3 && past[past.length - 1] === p && past[past.length - 2] === p && past[past.length - 3] === p
    if (threeInARow) continue
    options.push(p)
  }
  return pick(rng, options)
}

/**
 * Makes a 4-bar line for a level. The same level and seed always give the same song.
 * The song is a valid internal Song (see validate.ts), with ids n0, n1, ... and no finger numbers.
 */
export function makeLine(level: number, seed: number): Song {
  const n = clampLevel(level)
  const plan = PLANS[n]
  const rng = mulberry32(seed)
  const keyFifths = pick(rng, plan.keys)

  const notes: Omit<Note, 'id'>[] = []
  const past: Record<Hand, number[]> = { right: [], left: [] }
  const hands: Hand[] = ['right', 'left']

  for (let bar = 0; bar < BARS; bar++) {
    const barStart = bar * BEATS_PER_BAR
    // Level 5: both hands share one rhythm, so they play together.
    const shared = plan.leftThird && plan.right ? pick(rng, plan.right.rhythms) : undefined
    const rightPitchesInBar: number[] = []

    for (const hand of hands) {
      const lane = plan[hand]
      const derived = hand === 'left' && plan.leftThird === true
      if (!lane && !derived) continue
      const rhythms = (lane ?? (plan.right as Lane)).rhythms
      const pattern = shared ?? pick(rng, rhythms)
      let offset = barStart
      for (let i = 0; i < pattern.length; i++) {
        const duration = pattern[i]
        let pitch: number
        if (derived) {
          pitch = shiftSteps(rightPitchesInBar[i], -2, keyFifths)
        } else {
          pitch = nextPitch(rng, lane as Lane, keyFifths, past[hand])
        }
        if (hand === 'right') rightPitchesInBar.push(pitch)
        past[hand].push(pitch)
        notes.push({ pitch, start: offset, duration, hand })
        offset += duration
      }
    }
  }

  return {
    formatVersion: 1,
    id: `sight-reading-${n}-${seed >>> 0}`,
    title: `Sight-reading level ${n}`,
    keyFifths,
    measures: Array.from({ length: BARS }, (_, index) => ({
      index,
      start: index * BEATS_PER_BAR,
      timeSignature: { beats: BEATS_PER_BAR, beatUnit: 4 as const }
    })),
    tempos: [{ start: 0, bpm: plan.bpm }],
    notes: notes.map((note, i) => ({ id: `n${i}`, ...note })),
    source: { kind: 'midi', fileName: 'Sight-reading drill' }
  }
}

/** One line's result: percentages of right notes and on-time notes, and whether the level was passed. */
export interface SightScore {
  pitchPct: number
  timingPct: number
  passed: boolean
}

/**
 * Scores a finished line. Pitch = right notes out of all notes. Timing = on-time notes out of the right notes.
 * Passed needs 80 percent pitch and 60 percent timing. No key pressed gives 0 and not passed.
 */
export function scoreReading(summary: MatchSummary): SightScore {
  const pitchPct = summary.total === 0 ? 0 : (summary.hit * 100) / summary.total
  const timingPct = summary.hit === 0 ? 0 : (summary.onTime * 100) / summary.hit
  const passed = summary.hit > 0 && pitchPct >= PASS_PITCH_PCT && timingPct >= PASS_TIMING_PCT
  return { pitchPct, timingPct, passed }
}

/** The best scores of one level: pitch and timing kept on their own. */
export interface LevelBest {
  pitchPct: number
  timingPct: number
}

export interface SightReadingState {
  /** The level reached. */
  level: number
  /** Best scores by level number. */
  best: Record<number, LevelBest>
  /** Lines finished so far. */
  lines: number
}

// Starts with a prefix the database accepts (isStorageKey), so the level survives a restart.
const KEY = 'pianoLearner.sightReading'

function freshState(): SightReadingState {
  return { level: 1, best: {}, lines: 0 }
}

function isLevelNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_LEVEL
}

function isPercent(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100
}

// Checks the whole saved value. Any damaged part gives undefined, so the caller uses the defaults.
function parseState(json: unknown): SightReadingState | undefined {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) return undefined
  const { level, best, lines } = json as { level?: unknown; best?: unknown; lines?: unknown }
  if (!isLevelNumber(level)) return undefined
  if (typeof lines !== 'number' || !Number.isInteger(lines) || lines < 0) return undefined
  if (typeof best !== 'object' || best === null || Array.isArray(best)) return undefined

  const bestByLevel: Record<number, LevelBest> = {}
  for (const [key, value] of Object.entries(best as Record<string, unknown>)) {
    const number = Number(key)
    if (!isLevelNumber(number) || String(number) !== key) return undefined
    if (typeof value !== 'object' || value === null) return undefined
    const { pitchPct, timingPct } = value as { pitchPct?: unknown; timingPct?: unknown }
    if (!isPercent(pitchPct) || !isPercent(timingPct)) return undefined
    bestByLevel[number] = { pitchPct, timingPct }
  }
  return { level, best: bestByLevel, lines }
}

/** The saved state. Missing or damaged data gives level 1, no best scores and 0 lines. */
export function loadSightReading(storage: SettingStorage): SightReadingState {
  return readSetting<SightReadingState>(storage, KEY, parseState) ?? freshState()
}

/** Save the state. Storage errors are ignored. */
export function saveSightReading(storage: SettingStorage, state: SightReadingState): void {
  writeSetting(storage, KEY, state)
}

/**
 * The state after a finished line at `level`. A pass raises the level by one (up to 8) and never lowers it.
 * A fail keeps the level. Either way the line is counted and the best scores of that level are kept.
 * Returns a new state; the one given is not changed.
 */
export function afterLine(state: SightReadingState, level: number, score: SightScore): SightReadingState {
  const previous = state.best[level]
  const best: Record<number, LevelBest> = { ...state.best }
  best[level] = previous
    ? {
        pitchPct: Math.max(previous.pitchPct, score.pitchPct),
        timingPct: Math.max(previous.timingPct, score.timingPct)
      }
    : { pitchPct: score.pitchPct, timingPct: score.timingPct }
  const reached = score.passed ? Math.min(MAX_LEVEL, Math.max(state.level, level + 1)) : state.level
  return { level: reached, best, lines: state.lines + 1 }
}
