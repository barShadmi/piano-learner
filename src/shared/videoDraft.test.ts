import { describe, expect, it } from 'vitest'
import type { Song } from './song'
import { songFromVideoNotes } from './videoSong'
import { draftFromVideoSong, spansForBars } from './videoDraft'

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
