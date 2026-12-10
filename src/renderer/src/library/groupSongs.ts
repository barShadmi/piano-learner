// Groups the library's songs into rows: one row per family (the songs that share a groupId).
// A row shows the full version's title, composer, kind and note count, and lists the levels it has.
import type { SongLevel } from '../../../shared/song'
import type { SongSummary } from '../../../shared/songs'
import type { LibraryFilter } from '../routes'

// The order of the level buttons on a row: the simplest first.
const LEVEL_ORDER: SongLevel[] = ['melody', 'melody-bass', 'full']

export interface LibraryLevel {
  level: SongLevel
  /** The song to open for this level. */
  id: string
}

export interface LibraryRow {
  /** The family id (the id of its full version, or of the only song). */
  groupId: string
  title: string
  composer?: string
  kind: SongSummary['kind']
  /** Notes in the full version (or in the first song when there is no full version). */
  noteCount: number
  /** One entry per level the family has, in LEVEL_ORDER. */
  levels: LibraryLevel[]
}

// The song that gives the row its title: the full version, else the first song of the family.
function representative(family: SongSummary[]): SongSummary {
  return family.find((song) => levelOf(song) === 'full') ?? family[0]
}

// A level the library does not know counts as full, so every song has a level and no row is empty.
function levelOf(song: SongSummary): SongLevel {
  return LEVEL_ORDER.includes(song.level) ? song.level : 'full'
}

function rowOf(family: SongSummary[]): LibraryRow {
  const main = representative(family)
  const levels: LibraryLevel[] = []
  for (const level of LEVEL_ORDER) {
    // A level that appears twice keeps the first song; the second is still removed with the family.
    const song = family.find((item) => levelOf(item) === level)
    if (song) levels.push({ level, id: song.id })
  }
  const row: LibraryRow = {
    groupId: main.groupId,
    title: main.title,
    kind: main.kind,
    noteCount: main.noteCount,
    levels
  }
  if (main.composer !== undefined) row.composer = main.composer
  return row
}

export function groupSongs(summaries: SongSummary[]): LibraryRow[] {
  const families = new Map<string, SongSummary[]>()
  for (const summary of summaries) {
    const family = families.get(summary.groupId)
    if (family) family.push(summary)
    else families.set(summary.groupId, [summary])
  }
  return [...families.values()]
    .map((family) => rowOf(family))
    .sort((a, b) => a.title.localeCompare(b.title) || a.groupId.localeCompare(b.groupId))
}

/** Which rows a Library filter shows. The bundled sample is not a row, so it is handled by the screen. */
export function filterRows(rows: LibraryRow[], filter: LibraryFilter): LibraryRow[] {
  if (filter === 'all') return rows
  const kinds: SongSummary['kind'][] = filter === 'scanned' ? ['sheet'] : filter === 'video' ? ['video'] : ['midi', 'musicxml']
  return rows.filter((row) => kinds.includes(row.kind))
}

/** The numbers on the sidebar: songs per source (a family counts once). All also counts the bundled sample. */
export function libraryCounts(rows: LibraryRow[]): Record<LibraryFilter, number> {
  return {
    all: rows.length + 1,
    scanned: filterRows(rows, 'scanned').length,
    midi: filterRows(rows, 'midi').length,
    video: filterRows(rows, 'video').length
  }
}

/** The rows whose title or composer contains the text (case does not matter). Empty text keeps every row. */
export function searchRows(rows: LibraryRow[], query: string): LibraryRow[] {
  const needle = query.trim().toLowerCase()
  if (needle === '') return rows
  return rows.filter((row) => `${row.title} ${row.composer ?? ''}`.toLowerCase().includes(needle))
}
