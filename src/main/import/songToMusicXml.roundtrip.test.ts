import { describe, expect, it } from 'vitest'
import canonJson from '../../shared/song/samples/canon-opening.json'
import { songToMusicXml } from '../../shared/song/toMusicXml'
import type { Note, Song } from '../../shared/song'
import { validateSong } from '../../shared/song'
import { parseMusicXml } from './musicxml'

const TICK = 1 / 48
const EPS = 1e-6

function roundTrip(song: Song): Song {
  const { xml } = songToMusicXml(song)
  const r = parseMusicXml(xml, 'round-trip.musicxml')
  if (!r.ok) throw new Error(r.error)
  return r.song
}

const order = (a: Note, b: Note): number =>
  a.start - b.start || a.pitch - b.pitch || (a.hand < b.hand ? -1 : a.hand > b.hand ? 1 : 0)

function expectSameNotes(before: Song, after: Song): void {
  const a = [...before.notes].sort(order)
  const b = [...after.notes].sort(order)
  expect(b).toHaveLength(a.length)
  a.forEach((n, i) => {
    expect(b[i].pitch).toBe(n.pitch)
    expect(b[i].hand).toBe(n.hand)
    expect(Math.abs(b[i].start - n.start)).toBeLessThanOrEqual(TICK + EPS)
    expect(Math.abs(b[i].duration - n.duration)).toBeLessThanOrEqual(TICK + EPS)
  })
}

function note(pitch: number, start: number, duration: number, extra: Partial<Note> = {}): Note {
  return { id: `n-${pitch}-${start}-${extra.hand ?? 'right'}`, pitch, start, duration, hand: 'right', ...extra }
}

describe('songToMusicXml then the MusicXML importer', () => {
  it('gives back the same notes for the Canon sample', () => {
    const canon = canonJson as unknown as Song
    const after = roundTrip(canon)
    expect(validateSong(after).ok).toBe(true)
    expectSameNotes(canon, after)
    expect(after.title).toBe(canon.title)
    expect(after.composer).toBe(canon.composer)
    expect(after.keyFifths).toBe(canon.keyFifths)
    expect(after.measures).toHaveLength(canon.measures.length)
    expect(after.tempos).toEqual(canon.tempos)
  })

  it('gives back the same notes for a small song with ties, chords, off-grid values and two voices', () => {
    const song: Song = {
      formatVersion: 1,
      id: 'small',
      title: 'Small & Tricky',
      source: { kind: 'musicxml', fileName: 'small.musicxml' },
      keyFifths: -3,
      measures: [
        { index: 0, start: 0, timeSignature: { beats: 4, beatUnit: 4 } },
        { index: 1, start: 4, timeSignature: { beats: 4, beatUnit: 4 } },
        { index: 2, start: 8, timeSignature: { beats: 3, beatUnit: 4 } },
        { index: 3, start: 11, timeSignature: { beats: 3, beatUnit: 4 } }
      ],
      tempos: [
        { start: 0, bpm: 90 },
        { start: 6, bpm: 120 }
      ],
      notes: [
        note(72, 0, 1, { finger: 1 }),
        note(75, 0, 1),
        note(77, 1, 0.5),
        note(79, 1.5, 1.5),
        note(70, 3, 2.5),
        note(84, 2, 1 / 3),
        note(67, 6.25, 0.25),
        note(74, 7, 4),
        note(76, 8, 3),
        note(48, 0, 4, { hand: 'left' }),
        note(55, 0, 2, { hand: 'left' }),
        note(43, 4, 8, { hand: 'left' }),
        note(52, 11, 1.75, { hand: 'left', finger: 5 })
      ]
    }
    const after = roundTrip(song)
    expect(validateSong(after).ok).toBe(true)
    expectSameNotes(song, after)
    expect(after.keyFifths).toBe(-3)
    expect(after.title).toBe('Small & Tricky')
    expect(after.measures.map((m) => m.timeSignature.beats)).toEqual([4, 4, 3, 3])
    expect(after.tempos).toEqual([
      { start: 0, bpm: 90 },
      { start: 6, bpm: 120 }
    ])
    expect(after.notes.find((n) => n.pitch === 72)).toMatchObject({ finger: 1, fingerSource: 'printed' })
    expect(after.notes.find((n) => n.pitch === 52)).toMatchObject({ finger: 5 })
  })
})
