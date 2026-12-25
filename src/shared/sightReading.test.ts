import { describe, expect, it } from 'vitest'
import type { SettingStorage } from './localSetting'
import type { MatchSummary } from './matching'
import type { Hand, Note, Song } from './song/types'
import { validateSong } from './song/validate'
import { isStorageKey } from './history'
import {
  afterLine,
  LEVELS,
  loadSightReading,
  makeLine,
  saveSightReading,
  scoreReading,
  type SightScore,
  type SightReadingState
} from './sightReading'

// Rules from docs/plans/practice-habits/sight-reading.md, written out again so the tests check them independently.

const SEEDS = Array.from({ length: 200 }, (_, i) => i + 1)
const LEVEL_NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8]
const MAJOR_STEPS = [0, 2, 4, 5, 7, 9, 11]

interface LevelRule {
  bpm: number
  keys: number[]
  /** Pitch range per hand (MIDI numbers, both ends allowed). */
  hands: Partial<Record<Hand, { range: [number, number]; durations: number[] }>>
  /** Largest distance between two notes of one hand, in semitones. */
  maxSemitones: number
}

const RULES: Record<number, LevelRule> = {
  1: { bpm: 60, keys: [0], hands: { right: { range: [60, 67], durations: [1] } }, maxSemitones: 2 },
  2: { bpm: 60, keys: [0], hands: { right: { range: [60, 67], durations: [1, 2] } }, maxSemitones: 4 },
  3: { bpm: 60, keys: [0], hands: { right: { range: [60, 72], durations: [0.5, 1, 2] } }, maxSemitones: 12 },
  4: { bpm: 70, keys: [0], hands: { left: { range: [48, 60], durations: [1, 2] } }, maxSemitones: 4 },
  5: {
    bpm: 70,
    keys: [0],
    hands: {
      right: { range: [60, 67], durations: [1, 2] },
      left: { range: [57, 64], durations: [1, 2] }
    },
    maxSemitones: 4
  },
  6: { bpm: 70, keys: [1, -1], hands: { right: { range: [60, 72], durations: [0.5, 1, 2] } }, maxSemitones: 4 },
  7: {
    bpm: 80,
    keys: [1, -1],
    hands: {
      right: { range: [60, 72], durations: [0.5, 1, 2] },
      left: { range: [48, 59], durations: [1, 2] }
    },
    maxSemitones: 4
  },
  8: {
    bpm: 80,
    keys: [2, -2],
    hands: {
      right: { range: [60, 72], durations: [0.5, 1, 2, 3] },
      left: { range: [48, 59], durations: [0.5, 1, 2, 3] }
    },
    maxSemitones: 7
  }
}

function tonicOf(fifths: number): number {
  return (((7 * fifths) % 12) + 12) % 12
}

function inKey(pitch: number, fifths: number): boolean {
  const pitchClass = (((pitch - tonicOf(fifths)) % 12) + 12) % 12
  return MAJOR_STEPS.includes(pitchClass)
}

function handNotes(song: Song, hand: Hand): Note[] {
  return song.notes.filter((n) => n.hand === hand).sort((a, b) => a.start - b.start)
}

function longestRun(pitches: number[]): number {
  let best = 0
  let run = 0
  for (let i = 0; i < pitches.length; i++) {
    run = i > 0 && pitches[i] === pitches[i - 1] ? run + 1 : 1
    best = Math.max(best, run)
  }
  return best
}

function validOrFail(song: Song): string[] {
  const result = validateSong(song)
  return result.ok ? [] : result.errors
}

function memory(start: Record<string, string> = {}): SettingStorage & { data: Map<string, string> } {
  const data = new Map(Object.entries(start))
  return {
    data,
    getItem: (key) => (data.has(key) ? (data.get(key) as string) : null),
    setItem: (key, value) => {
      data.set(key, value)
    }
  }
}

const broken: SettingStorage = {
  getItem: () => {
    throw new Error('no storage')
  },
  setItem: () => {
    throw new Error('no storage')
  }
}

const FRESH: SightReadingState = { level: 1, best: {}, lines: 0 }

describe('LEVELS', () => {
  it('has the eight levels in order, each with a name and a description', () => {
    expect(LEVELS.map((l) => l.number)).toEqual(LEVEL_NUMBERS)
    for (const l of LEVELS) {
      expect(l.name.trim().length).toBeGreaterThan(0)
      expect(l.description.trim().length).toBeGreaterThan(0)
    }
  })
})

describe('makeLine', () => {
  it('makes a line that passes validateSong for every level and 200 seeds', () => {
    for (const level of LEVEL_NUMBERS) {
      for (const seed of SEEDS) {
        expect(validOrFail(makeLine(level, seed)), `level ${level} seed ${seed}`).toEqual([])
      }
    }
  })

  it('is deterministic: the same level and seed give the same line', () => {
    expect(makeLine(3, 42)).toEqual(makeLine(3, 42))
  })

  it('gives different lines for different seeds', () => {
    expect(makeLine(3, 1)).not.toEqual(makeLine(3, 2))
  })

  it('has 4 bars of 4/4 and the tempo of its level', () => {
    for (const level of LEVEL_NUMBERS) {
      const song = makeLine(level, 7)
      expect(song.measures.map((m) => [m.index, m.start, m.timeSignature.beats, m.timeSignature.beatUnit])).toEqual([
        [0, 0, 4, 4],
        [1, 4, 4, 4],
        [2, 8, 4, 4],
        [3, 12, 4, 4]
      ])
      expect(song.tempos).toEqual([{ start: 0, bpm: RULES[level].bpm }])
    }
  })

  it('uses only the keys of its level, for every seed', () => {
    for (const level of LEVEL_NUMBERS) {
      for (const seed of SEEDS) {
        expect(RULES[level].keys).toContain(makeLine(level, seed).keyFifths)
      }
    }
  })

  it('uses only the hands of its level', () => {
    for (const level of LEVEL_NUMBERS) {
      const hands = Object.keys(RULES[level].hands) as Hand[]
      for (const seed of SEEDS) {
        const song = makeLine(level, seed)
        for (const hand of ['right', 'left'] as Hand[]) {
          const count = handNotes(song, hand).length
          if (hands.includes(hand)) expect(count, `level ${level} ${hand} seed ${seed}`).toBeGreaterThan(0)
          else expect(count, `level ${level} ${hand} seed ${seed}`).toBe(0)
        }
      }
    }
  })

  it('keeps every pitch in the hand range and in the key, with durations of the level', () => {
    for (const level of LEVEL_NUMBERS) {
      const rule = RULES[level]
      for (const seed of SEEDS) {
        const song = makeLine(level, seed)
        for (const note of song.notes) {
          const hand = rule.hands[note.hand]
          const where = `level ${level} seed ${seed} note ${note.id}`
          expect(hand, where).toBeDefined()
          if (!hand) continue
          expect(note.pitch, where).toBeGreaterThanOrEqual(hand.range[0])
          expect(note.pitch, where).toBeLessThanOrEqual(hand.range[1])
          expect(inKey(note.pitch, song.keyFifths), where).toBe(true)
          expect(hand.durations, where).toContain(note.duration)
        }
      }
    }
  })

  it('never has two notes of the same pitch sounding at once, for every level and seed', () => {
    const offenders: string[] = []
    for (const level of LEVEL_NUMBERS) {
      for (const seed of SEEDS) {
        const notes = makeLine(level, seed).notes
        for (let i = 0; i < notes.length; i++) {
          for (let j = i + 1; j < notes.length; j++) {
            const a = notes[i]
            const b = notes[j]
            if (a.pitch !== b.pitch) continue
            if (a.start < b.start + b.duration && b.start < a.start + a.duration) {
              offenders.push(`level ${level} seed ${seed} pitch ${a.pitch} at ${a.start} and ${b.start}`)
            }
          }
        }
      }
    }
    expect(offenders.slice(0, 5)).toEqual([])
  })

  it('never starts a hand with a rest', () => {
    for (const level of LEVEL_NUMBERS) {
      for (const seed of SEEDS) {
        const song = makeLine(level, seed)
        for (const hand of Object.keys(RULES[level].hands) as Hand[]) {
          expect(handNotes(song, hand)[0].start, `level ${level} ${hand} seed ${seed}`).toBe(0)
        }
      }
    }
  })

  it('never repeats the same pitch more than 3 times in a row in one hand', () => {
    for (const level of LEVEL_NUMBERS) {
      for (const seed of SEEDS) {
        const song = makeLine(level, seed)
        for (const hand of Object.keys(RULES[level].hands) as Hand[]) {
          const pitches = handNotes(song, hand).map((n) => n.pitch)
          expect(longestRun(pitches), `level ${level} ${hand} seed ${seed}`).toBeLessThanOrEqual(3)
        }
      }
    }
  })

  it('keeps the jumps of each level small enough (level 1 is steps and repeats only)', () => {
    for (const level of LEVEL_NUMBERS) {
      for (const seed of SEEDS) {
        const song = makeLine(level, seed)
        for (const hand of Object.keys(RULES[level].hands) as Hand[]) {
          const notes = handNotes(song, hand)
          for (let i = 1; i < notes.length; i++) {
            const jump = Math.abs(notes[i].pitch - notes[i - 1].pitch)
            expect(jump, `level ${level} ${hand} seed ${seed}`).toBeLessThanOrEqual(RULES[level].maxSemitones)
          }
        }
      }
    }
  })

  it('uses the dotted half notes of level 8 and never a dotted half before level 8', () => {
    let dottedInLevel8 = false
    for (const seed of SEEDS) {
      if (makeLine(8, seed).notes.some((n) => n.duration === 3)) dottedInLevel8 = true
      for (const level of [1, 2, 3, 4, 5, 6, 7]) {
        expect(makeLine(level, seed).notes.some((n) => n.duration === 3)).toBe(false)
      }
    }
    expect(dottedInLevel8).toBe(true)
  })
})

describe('scoreReading', () => {
  function summary(over: Partial<MatchSummary>): MatchSummary {
    return { total: 5, hit: 5, onTime: 5, early: 0, late: 0, missed: 0, wrong: 0, waiting: 0, ...over }
  }

  it('gives 100 and 100 and passes when every note is right and on time', () => {
    expect(scoreReading(summary({}))).toEqual({ pitchPct: 100, timingPct: 100, passed: true })
  })

  it('passes at exactly 80 notes right (4 of 5) with 75 on the beat', () => {
    expect(scoreReading(summary({ hit: 4, onTime: 3, early: 1, missed: 1 }))).toEqual({
      pitchPct: 80,
      timingPct: 75,
      passed: true
    })
  })

  it('passes at exactly 60 on the beat (3 of 5 right on time)', () => {
    expect(scoreReading(summary({ hit: 5, onTime: 3, late: 2 }))).toEqual({
      pitchPct: 100,
      timingPct: 60,
      passed: true
    })
  })

  it('fails under 80 notes right, even when timing is perfect', () => {
    expect(scoreReading(summary({ hit: 3, onTime: 3, missed: 2 }))).toEqual({
      pitchPct: 60,
      timingPct: 100,
      passed: false
    })
  })

  it('fails under 60 on the beat, even when the notes are right', () => {
    expect(scoreReading(summary({ hit: 5, onTime: 2, late: 3 }))).toEqual({
      pitchPct: 100,
      timingPct: 40,
      passed: false
    })
  })

  it('counts timing only over the right notes, and ignores wrong presses', () => {
    expect(scoreReading(summary({ total: 4, hit: 4, onTime: 4, wrong: 3 }))).toEqual({
      pitchPct: 100,
      timingPct: 100,
      passed: true
    })
  })

  it('gives 0 and fails when no key was pressed', () => {
    expect(scoreReading(summary({ hit: 0, onTime: 0, missed: 5 }))).toEqual({ pitchPct: 0, timingPct: 0, passed: false })
  })

  it('gives 0 and fails for an empty line', () => {
    expect(scoreReading(summary({ total: 0, hit: 0, onTime: 0, missed: 0 }))).toEqual({
      pitchPct: 0,
      timingPct: 0,
      passed: false
    })
  })
})

describe('loadSightReading and saveSightReading', () => {
  it('gives level 1, no best scores and 0 lines when nothing is saved', () => {
    expect(loadSightReading(memory())).toEqual(FRESH)
  })

  it('saves and loads the same state', () => {
    const storage = memory()
    const state: SightReadingState = { level: 3, best: { 2: { pitchPct: 85, timingPct: 70 } }, lines: 4 }
    saveSightReading(storage, state)
    expect(loadSightReading(storage)).toEqual(state)
  })

  it('saves under the pianoLearner.sightReading key, which the database accepts', () => {
    const storage = memory()
    saveSightReading(storage, FRESH)
    expect(storage.data.has('pianoLearner.sightReading')).toBe(true)
    expect(isStorageKey('pianoLearner.sightReading')).toBe(true)
  })

  it('gives the defaults for damaged JSON or a value that is not an object', () => {
    expect(loadSightReading(memory({ 'pianoLearner.sightReading': '{not json' }))).toEqual(FRESH)
    expect(loadSightReading(memory({ 'pianoLearner.sightReading': 'true' }))).toEqual(FRESH)
    expect(loadSightReading(memory({ 'pianoLearner.sightReading': 'null' }))).toEqual(FRESH)
    expect(loadSightReading(memory({ 'pianoLearner.sightReading': '[1,2]' }))).toEqual(FRESH)
  })

  it('gives the defaults for a level outside 1..8', () => {
    expect(loadSightReading(memory({ 'pianoLearner.sightReading': '{"level":9,"best":{},"lines":0}' }))).toEqual(FRESH)
    expect(loadSightReading(memory({ 'pianoLearner.sightReading': '{"level":0,"best":{},"lines":0}' }))).toEqual(FRESH)
  })

  it('gives the defaults for a bad best score or a bad line count', () => {
    expect(
      loadSightReading(memory({ 'pianoLearner.sightReading': '{"level":2,"best":{"2":{"pitchPct":"x","timingPct":1}},"lines":1}' }))
    ).toEqual(FRESH)
    expect(
      loadSightReading(memory({ 'pianoLearner.sightReading': '{"level":2,"best":{"12":{"pitchPct":1,"timingPct":1}},"lines":1}' }))
    ).toEqual(FRESH)
    expect(loadSightReading(memory({ 'pianoLearner.sightReading': '{"level":2,"best":{},"lines":-1}' }))).toEqual(FRESH)
  })

  it('does not throw when the storage is broken', () => {
    expect(loadSightReading(broken)).toEqual(FRESH)
    expect(() => saveSightReading(broken, FRESH)).not.toThrow()
  })
})

describe('afterLine', () => {
  const pass: SightScore = { pitchPct: 85, timingPct: 70, passed: true }
  const fail: SightScore = { pitchPct: 70, timingPct: 90, passed: false }

  it('raises the level by one when the line passes, and counts the line', () => {
    const next = afterLine(FRESH, 1, pass)
    expect(next.level).toBe(2)
    expect(next.lines).toBe(1)
    expect(next.best[1]).toEqual({ pitchPct: 85, timingPct: 70 })
  })

  it('stays at level 8 after a pass at level 8', () => {
    expect(afterLine({ level: 8, best: {}, lines: 0 }, 8, pass).level).toBe(8)
  })

  it('keeps the level when the line fails, and still counts it and keeps the best', () => {
    const next = afterLine({ level: 3, best: {}, lines: 2 }, 3, fail)
    expect(next.level).toBe(3)
    expect(next.lines).toBe(3)
    expect(next.best[3]).toEqual({ pitchPct: 70, timingPct: 90 })
  })

  it('never lowers the level: a pass on an easier level keeps the level reached', () => {
    const next = afterLine({ level: 5, best: {}, lines: 0 }, 2, pass)
    expect(next.level).toBe(5)
  })

  it('keeps the best score of each level, looking at pitch and timing on their own', () => {
    const state: SightReadingState = { level: 2, best: { 2: { pitchPct: 90, timingPct: 70 } }, lines: 5 }
    const next = afterLine(state, 2, { pitchPct: 85, timingPct: 95, passed: true })
    expect(next.best[2]).toEqual({ pitchPct: 90, timingPct: 95 })
  })

  it('does not change the state it was given', () => {
    const state: SightReadingState = { level: 2, best: {}, lines: 0 }
    afterLine(state, 2, pass)
    expect(state).toEqual({ level: 2, best: {}, lines: 0 })
  })
})
