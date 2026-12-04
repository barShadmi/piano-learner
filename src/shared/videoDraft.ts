// Turns a song made from a video into a review draft: the same kind of draft a scan gives, with one
// "line" for every four bars (there is no sheet picture, so the lines only group the bars for the review screen).
// Pure TypeScript: no screen code and no Node APIs.
import { draftFromSong, type Draft, type LineSpan } from './review'
import type { Note, Song, SongSource } from './song'
import { MAX_TEMPO_CHOICE, MIN_TEMPO_CHOICE, type VideoNote, type VideoSettings } from './video'
import { songFromVideoNotes, type VideoSongResult } from './videoSong'

const BARS_PER_LINE = 4

/** One span for every four bars, on page 1, with line numbers from 1. */
export function spansForBars(song: Song): LineSpan[] {
  const spans: LineSpan[] = []
  const bars = song.measures.length
  for (let first = 0; first < bars; first += BARS_PER_LINE) {
    const last = Math.min(first + BARS_PER_LINE, bars) - 1
    const end = song.measures[last]
    spans.push({
      page: 1,
      line: spans.length + 1,
      startBeat: song.measures[first].start,
      endBeat: end.start + end.timeSignature.beats * (4 / end.timeSignature.beatUnit),
      firstMeasure: first,
      lastMeasure: last
    })
  }
  return spans
}

export function draftFromVideoSong(song: Song): Draft {
  return draftFromSong(song, spansForBars(song))
}

// ---------- song settings in the review ----------

/** What the song maker needs besides the notes: the song's own id, title, composer and source stay as they are. */
export interface VideoBase {
  id: string
  title: string
  composer?: string
  source: Extract<SongSource, { kind: 'video' }>
}

export interface VideoRunDraft {
  draft: Draft
  result: VideoSongResult
  /** The choices this run used (only what was asked for). */
  settings: VideoSettings
  /** What the song really has: the tempo, the bar length and the pickup in sixteenths. */
  bpm: number
  beatsPerBar: 3 | 4
  pickup: number
}

const mod = (n: number, m: number): number => ((n % m) + m) % m

/** The pickup (sixteenths) a built song has, read back from where its first note sits in the first bar. */
export function effectivePickup(song: Song, beatsPerBar: 3 | 4): number {
  if (song.notes.length === 0) return 0
  const first = Math.min(...song.notes.map((n) => n.start))
  const bar = beatsPerBar * 4
  return mod(bar - Math.round(first * 4), bar)
}

/** Makes the song again from the scan notes with these choices, as a draft for the review. */
export function runVideoDraft(notes: VideoNote[], base: VideoBase, settings: VideoSettings): VideoRunDraft {
  const result = songFromVideoNotes(notes, { title: base.title, source: base.source, id: base.id }, settings)
  if (base.composer !== undefined) result.song.composer = base.composer
  const beatsPerBar = result.song.measures[0]?.timeSignature.beats === 3 ? 3 : 4
  const asked = settings.pickup === undefined ? undefined : mod(Math.round(settings.pickup), beatsPerBar * 4)
  return {
    draft: draftFromVideoSong(result.song),
    result,
    settings,
    bpm: result.bpm,
    beatsPerBar,
    pickup: asked ?? effectivePickup(result.song, beatsPerBar)
  }
}

const sameNote = (a: Note, b: Note): boolean =>
  a.id === b.id &&
  a.pitch === b.pitch &&
  a.start === b.start &&
  a.duration === b.duration &&
  a.hand === b.hand &&
  a.finger === b.finger &&
  (a.confidence ?? 1) === (b.confidence ?? 1)

/** True when the notes of `current` are not exactly the notes of `original` (title and composer do not count). */
export function songEdited(current: Draft, original: Draft): boolean {
  const a = current.song.notes
  const b = original.song.notes
  return a.length !== b.length || a.some((note, i) => !sameNote(note, b[i]))
}

/** Half or double the tempo, as a whole number, or undefined when that is outside what the song maker accepts. */
export function scaleTempo(bpm: number, how: 'half' | 'double'): number | undefined {
  const next = Math.round(how === 'double' ? bpm * 2 : bpm / 2)
  const clamped = Math.min(MAX_TEMPO_CHOICE, Math.max(MIN_TEMPO_CHOICE, next))
  return clamped === bpm ? undefined : clamped
}

/** "None", "1 beat", "2 beats", or sixteenth notes when it is not whole beats. */
export function pickupWords(sixteenths: number): string {
  if (sixteenths === 0) return 'None'
  if (sixteenths % 4 === 0) return `${sixteenths / 4} ${sixteenths === 4 ? 'beat' : 'beats'}`
  return `${sixteenths} sixteenth ${sixteenths === 1 ? 'note' : 'notes'}`
}

/** The keys a song can be in: seven flats to seven sharps. */
export const KEY_CHOICES: number[] = Array.from({ length: 15 }, (_, i) => i - 7)
const MAJOR_BY_FIFTHS = ['C♭', 'G♭', 'D♭', 'A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯']

const MINOR_BY_FIFTHS = ['A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯', 'G♯', 'D♯', 'A♯']

/** "G major". */
export function keyName(fifths: number): string {
  return `${MAJOR_BY_FIFTHS[fifths + 7] ?? 'C'} major`
}

/** "G major or E minor, 1 sharp": the two keys that share a signature (the minor starts nine semitones above the major). */
export function keyWords(fifths: number): string {
  const name = `${keyName(fifths)} or ${MINOR_BY_FIFTHS[fifths + 7] ?? 'A'} minor`
  if (fifths === 0) return `${name}, no sharps or flats`
  const count = Math.abs(fifths)
  return `${name}, ${count} ${fifths > 0 ? 'sharp' : 'flat'}${count === 1 ? '' : 's'}`
}

/** True when no choice was made, so the app's own guess is in use. */
export const settingsAreGuess = (settings: VideoSettings): boolean =>
  settings.bpm === undefined && settings.beatsPerBar === undefined && settings.pickup === undefined && settings.keyFifths === undefined

/** What to say about a doubtful tempo: it looks slow (double it), fast (halve it), or is only a guess. */
export function tempoAdvice(bpm: number): 'slow' | 'fast' | 'guess' {
  return bpm < 60 ? 'slow' : bpm > 180 ? 'fast' : 'guess'
}

/** True when two songs have the same notes, bars and tempo (the key may differ). */
export function sameBars(a: Song, b: Song): boolean {
  return (
    a.notes.length === b.notes.length &&
    a.notes.every((note, i) => sameNote(note, b.notes[i])) &&
    JSON.stringify(a.measures) === JSON.stringify(b.measures) &&
    JSON.stringify(a.tempos) === JSON.stringify(b.tempos)
  )
}
