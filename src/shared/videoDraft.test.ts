import { describe, expect, it } from 'vitest'
import type { Song } from './song'
import { songFromVideoNotes } from './videoSong'
import { checkVideoSettings } from './video'
import {
  KEY_CHOICES,
  draftFromVideoSong,
  effectivePickup,
  keyName,
  keyWords,
  pickupWords,
  runVideoDraft,
  scaleTempo,
  settingsAreGuess,
  sameBars,
  songEdited,
  spansForBars,
  tempoAdvice
} from './videoDraft'
import { messyNotes, scanNotes } from './videoFixtures'

// A song of this many 4/4 bars with a quarter note at the start of each bar.
function songOf(bars: number): Song {
  return {
    formatVersion: 1,
    id: 'song-1',
    title: 'Tune',
    keyFifths: 0,
    measures: Array.from({ length: bars }, (_, index) => ({
      index,
      start: index * 4,
      timeSignature: { beats: 4, beatUnit: 4 }
    })),
    tempos: [{ start: 0, bpm: 100 }],
    notes: Array.from({ length: bars }, (_, i) => ({
      id: `n${i + 1}`,
      pitch: 60,
      start: i * 4,
      duration: 1,
      hand: 'right' as const
    })),
    source: { kind: 'video', fileName: 'a.mp4' }
  }
}

describe('spansForBars', () => {
  it('makes one span for up to four bars', () => {
    const song = songOf(3)
    expect(spansForBars(song)).toEqual([
      { page: 1, line: 1, startBeat: 0, endBeat: 12, firstMeasure: 0, lastMeasure: 2 }
    ])
  })

  it('starts a new span every four bars and numbers the lines from 1', () => {
    const song = songOf(9)
    const spans = spansForBars(song)
    expect(spans.map((s) => [s.page, s.line, s.firstMeasure, s.lastMeasure])).toEqual([
      [1, 1, 0, 3],
      [1, 2, 4, 7],
      [1, 3, 8, 8]
    ])
    expect(spans[1]).toMatchObject({ startBeat: 16, endBeat: 32 })
  })
})

describe('draftFromVideoSong', () => {
  it('keeps the song and gives it line spans and the next note id', () => {
    const song = songOf(5)
    const draft = draftFromVideoSong(song)
    expect(draft.song).toBe(song)
    expect(draft.lines).toHaveLength(2)
    expect(draft.nextId).toBe(song.notes.length + 1)
  })

  it('gives one line for a song with no notes', () => {
    const song = songFromVideoNotes([], { title: 'Empty', source: { kind: 'video', fileName: 'a.mp4' } }).song
    const draft = draftFromVideoSong(song)
    expect(draft.lines).toHaveLength(1)
    expect(draft.nextId).toBe(1)
  })
})

// ---------- song settings in the review: run again from the scan notes ----------

const BASE = { id: 'song-9', title: 'Tune', source: { kind: 'video' as const, fileName: 'a.mp4' } }

describe('runVideoDraft', () => {
  it('with no choices gives the app\'s own guess and a draft that keeps the id, title and source', () => {
    const run = runVideoDraft(scanNotes(), BASE, {})
    expect(run.draft.song.id).toBe('song-9')
    expect(run.draft.song.title).toBe('Tune')
    expect(run.draft.song.source).toEqual({ kind: 'video', fileName: 'a.mp4' })
    expect(run.draft.lines.length).toBeGreaterThan(0)
    expect(run.settings).toEqual({})
    expect(run.bpm).toBe(run.result.bpm)
    expect(run.beatsPerBar).toBe(run.draft.song.measures[0].timeSignature.beats)
  })

  it('keeps the composer of the draft being replaced', () => {
    const run = runVideoDraft(scanNotes(), { ...BASE, composer: 'Bar' }, {})
    expect(run.draft.song.composer).toBe('Bar')
  })

  it('doubles the tempo number when asked, and the notes then count twice as many beats', () => {
    const guess = runVideoDraft(scanNotes(), BASE, {})
    const doubled = runVideoDraft(scanNotes(), BASE, { bpm: guess.bpm * 2 })
    expect(doubled.draft.song.tempos[0].bpm).toBe(guess.bpm * 2)
    expect(doubled.result.tempoUnsure).toBe(false)
    const lastGuess = Math.max(...guess.draft.song.notes.map((n) => n.start))
    const lastDoubled = Math.max(...doubled.draft.song.notes.map((n) => n.start))
    expect(lastDoubled).toBeCloseTo(lastGuess * 2, 5)
  })

  it('takes 3/4, a pickup and a key from the settings and says what it used', () => {
    const run = runVideoDraft(scanNotes(), BASE, { beatsPerBar: 3, pickup: 4, keyFifths: -2 })
    expect(run.draft.song.measures[0].timeSignature.beats).toBe(3)
    expect(run.draft.song.keyFifths).toBe(-2)
    expect(run.beatsPerBar).toBe(3)
    expect(run.pickup).toBe(4)
    expect(run.settings).toEqual({ beatsPerBar: 3, pickup: 4, keyFifths: -2 })
  })

  it('spells a black key reached from above as a flat, and keeps that by note id', () => {
    const run = runVideoDraft(scanNotes(), BASE, {})
    const flatId = run.draft.song.notes.find((n) => n.pitch === 70)?.id
    expect(flatId).toBeDefined()
    expect(run.result.spelling[flatId as string]).toBe('flat')
  })
})

describe('effectivePickup', () => {
  it('is the pickup that was asked for', () => {
    for (const pickup of [0, 2, 5]) {
      expect(runVideoDraft(scanNotes(), BASE, { beatsPerBar: 4, pickup }).pickup).toBe(pickup)
    }
  })

  it('is read back from where the first note sits when nothing was asked for', () => {
    const run = runVideoDraft(scanNotes(), BASE, {})
    expect(run.pickup).toBe(run.result.guess.pickup)
    expect(effectivePickup(run.draft.song, run.beatsPerBar)).toBe(run.result.guess.pickup)
  })

  it('wraps a pickup that is longer than the bar', () => {
    expect(runVideoDraft(scanNotes(), BASE, { beatsPerBar: 3, pickup: 13 }).pickup).toBe(1)
  })
})

describe('songEdited', () => {
  it('is false for the draft as the app made it, even run again', () => {
    const a = runVideoDraft(scanNotes(), BASE, {}).draft
    const b = runVideoDraft(scanNotes(), BASE, {}).draft
    expect(songEdited(a, b)).toBe(false)
  })

  it('is true after a pitch, a hand, a length, a deleted note or an added note changed', () => {
    const original = runVideoDraft(scanNotes(), BASE, {}).draft
    const changes: Array<(notes: typeof original.song.notes) => typeof original.song.notes> = [
      (notes) => notes.map((n, i) => (i === 3 ? { ...n, pitch: n.pitch + 1 } : n)),
      (notes) => notes.map((n, i) => (i === 3 ? { ...n, hand: n.hand === 'left' ? 'right' : 'left' } : n)),
      (notes) => notes.map((n, i) => (i === 3 ? { ...n, duration: n.duration + 0.5 } : n)),
      (notes) => notes.slice(1),
      (notes) => [...notes, { ...notes[0], id: 'n999' }]
    ]
    for (const change of changes) {
      const edited = { ...original, song: { ...original.song, notes: change(original.song.notes) } }
      expect(songEdited(edited, original)).toBe(true)
    }
  })

  it('does not count a title or composer change', () => {
    const original = runVideoDraft(scanNotes(), BASE, {}).draft
    const named = { ...original, song: { ...original.song, title: 'Other', composer: 'X' } }
    expect(songEdited(named, original)).toBe(false)
  })
})

describe('scaleTempo', () => {
  it('doubles and halves, rounded to a whole number', () => {
    expect(scaleTempo(50, 'double')).toBe(100)
    expect(scaleTempo(101, 'half')).toBe(51)
  })
  it('stops at the limits the song maker accepts', () => {
    expect(scaleTempo(200, 'double')).toBe(300)
    expect(scaleTempo(300, 'double')).toBeUndefined()
    expect(scaleTempo(30, 'half')).toBe(20)
    expect(scaleTempo(20, 'half')).toBeUndefined()
  })
})

describe('words for the settings', () => {
  it('says a pickup in beats when it is whole beats, else in sixteenths', () => {
    expect(pickupWords(0)).toBe('None')
    expect(pickupWords(4)).toBe('1 beat')
    expect(pickupWords(8)).toBe('2 beats')
    expect(pickupWords(1)).toBe('1 sixteenth note')
    expect(pickupWords(6)).toBe('6 sixteenth notes')
  })
  it('names both keys that share a signature, with its sharps or flats', () => {
    expect(keyWords(0)).toBe('C major or A minor, no sharps or flats')
    expect(keyWords(1)).toBe('G major or E minor, 1 sharp')
    expect(keyWords(-2)).toBe('B♭ major or G minor, 2 flats')
    expect(keyWords(3)).toBe('A major or F♯ minor, 3 sharps')
    expect(keyWords(-7)).toBe('C♭ major or A♭ minor, 7 flats')
    expect(keyWords(7)).toBe('C♯ major or A♯ minor, 7 sharps')
    expect(keyName(-2)).toBe('B♭ major')
    expect(KEY_CHOICES).toHaveLength(15)
    expect(KEY_CHOICES[0]).toBe(-7)
    expect(KEY_CHOICES[14]).toBe(7)
  })
})

describe('settingsAreGuess', () => {
  it('is true only when no choice was made', () => {
    expect(settingsAreGuess({})).toBe(true)
    expect(settingsAreGuess({ bpm: undefined })).toBe(true)
    expect(settingsAreGuess({ keyFifths: 0 })).toBe(false)
  })
})

describe('checkVideoSettings', () => {
  it('remembers that the note lengths were kept, and refuses anything but true or false', () => {
    expect(checkVideoSettings({ bpm: 55, tempoKept: true })).toEqual({ bpm: 55, tempoKept: true })
    expect(checkVideoSettings({ tempoKept: 'yes' })).toBeUndefined()
  })
  it('keeps only what is allowed', () => {
    expect(checkVideoSettings({ bpm: 120, beatsPerBar: 3, pickup: 2, keyFifths: -1, extra: 'x' })).toEqual({ bpm: 120, beatsPerBar: 3, pickup: 2, keyFifths: -1 })
    expect(checkVideoSettings({})).toEqual({})
  })
  it('refuses bad values', () => {
    for (const bad of [null, 'x', [], { bpm: 'fast' }, { bpm: 10 }, { bpm: 400 }, { beatsPerBar: 5 }, { pickup: -1 }, { pickup: 1.5 }, { pickup: 99 }, { keyFifths: 8 }, { keyFifths: 1.5 }]) {
      expect(checkVideoSettings(bad)).toBeUndefined()
    }
  })
})

describe('tempoAdvice', () => {
  it('says slow below 60, fast above 180 and a guess in between', () => {
    expect(tempoAdvice(55)).toBe('slow')
    expect(tempoAdvice(59)).toBe('slow')
    expect(tempoAdvice(60)).toBe('guess')
    expect(tempoAdvice(180)).toBe('guess')
    expect(tempoAdvice(181)).toBe('fast')
  })
})

describe('sameBars', () => {
  it('is true when only the key differs, so a key change can keep the notes Bar edited', () => {
    const a = runVideoDraft(scanNotes(), BASE, {}).draft.song
    const b = runVideoDraft(scanNotes(), BASE, { keyFifths: -3 }).draft.song
    expect(a.keyFifths).not.toBe(b.keyFifths)
    expect(sameBars(a, b)).toBe(true)
  })
  it('is false when the speed, bar length or pickup changed', () => {
    const a = runVideoDraft(scanNotes(), BASE, {}).draft.song
    expect(sameBars(a, runVideoDraft(scanNotes(), BASE, { bpm: 200 }).draft.song)).toBe(false)
    expect(sameBars(a, runVideoDraft(scanNotes(), BASE, { beatsPerBar: 3 }).draft.song)).toBe(false)
    expect(sameBars(a, runVideoDraft(scanNotes(), BASE, { pickup: 4 }).draft.song)).toBe(false)
  })
  it('does not depend on the messy guess either', () => {
    const run = runVideoDraft(messyNotes(), BASE, {})
    expect(run.result.tempoUnsure).toBe(true)
    expect(sameBars(run.draft.song, runVideoDraft(messyNotes(), BASE, { bpm: run.bpm }).draft.song)).toBe(true)
  })
})
