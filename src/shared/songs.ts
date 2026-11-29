// Shared between the main process and the screens: what the song library says about a song.
import type { Song, SongLevel, SongSource } from './song'

/** One row of the library. The full song is only sent when a song is opened. */
export interface SongSummary {
  id: string
  title: string
  composer?: string
  noteCount: number
  /** melody, melody-bass or full. A song with no level is full. */
  level: SongLevel
  /** The id of the full version of the song's family. A song with no group is its own family. */
  groupId: string
  /** Where the song came from: sheet (scanned), midi, musicxml or video. */
  kind: SongSource['kind']
}

/** A song id is a lower-case random UUID, the only kind of name a song file ever has. */
const SONG_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export function isSongId(value: unknown): value is string {
  return typeof value === 'string' && SONG_ID.test(value)
}

export function summaryOf(song: Song): SongSummary {
  const summary: SongSummary = {
    id: song.id,
    title: song.title,
    noteCount: song.notes.length,
    level: song.level ?? 'full',
    groupId: song.groupId ?? song.id,
    kind: song.source.kind
  }
  if (song.composer !== undefined) summary.composer = song.composer
  return summary
}

export type SongGetReply = { ok: true; song: Song } | { ok: false; error: string }

export type SongImportReply =
  | { ok: true; song: SongSummary }
  | { ok: false; error: string }
  | { ok: false; cancelled: true }
