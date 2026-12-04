// The history database: Bar's saved settings (kv) and every finished run (runs), in one SQLite
// file. Only the main process uses this. Every method catches its own errors, so a broken
// database never stops the app: the caller just gets false or an empty answer.
import { existsSync, renameSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import {
  isStorageKey,
  type HistoryRun,
  type HistoryRunDetail,
  type ProgressData,
  type RunDetail,
  type StorageSnapshot
} from '../shared/history'

const SCHEMA_VERSION = 2
const MAX_KEYS = 2000
const MAX_VALUE = 100_000
const MAX_SCORE_JSON = 20_000
const MAX_DETAIL_NOTES = 5000
const MAX_DETAIL_WRONG = 2000
const MAX_DETAIL_ID = 64
const MAX_DETAIL_JSON = 400_000
const DEFAULT_LIMIT = 100
const MAX_LIMIT = 500

export interface HistoryDb {
  kvAll(): StorageSnapshot
  kvSet(key: string, value: string): boolean
  kvRemove(key: string): boolean
  /** Checks the run and saves it. The id of the new run, or undefined when the run is refused or the save fails. */
  addRun(run: unknown): number | undefined
  /** One run with its detail (when it has a good one), or undefined when there is no such run. */
  getRun(id: number): HistoryRunDetail | undefined
  /** Newest first. Limit is kept between 1 and 500 (default 100 when it is not a number). */
  listRuns(songId: string | undefined, limit: number): HistoryRun[]
  /**
   * Every readable run counted by song, local day, mode and hands, with no cap. `offsetMinutes` is how many minutes local time
   * is behind UTC, the same number as `Date.getTimezoneOffset()` (see shared/progress.ts). Nothing when the database is closed.
   */
  progress(offsetMinutes: number): ProgressData
  close(): void
}

interface RunRow {
  id: number
  song_id: string
  mode: string
  hands: string
  tempo_percent: number | null
  at: number
  score_json: string
  detail_json?: string | null
}

function createTables(db: DatabaseSync): void {
  // 0 is a new file, 1 and 2 are ours (1 is migrated below); anything else was made by something else and is not touched.
  const found = db.prepare('PRAGMA user_version').get() as { user_version: number }
  if (found.user_version < 0 || found.user_version > SCHEMA_VERSION) {
    throw new Error(`Unknown database version ${found.user_version}`)
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS kv (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      song_id TEXT NOT NULL,
      mode TEXT NOT NULL,
      hands TEXT NOT NULL,
      tempo_percent INTEGER,
      at INTEGER NOT NULL,
      score_json TEXT NOT NULL,
      detail_json TEXT
    );
    CREATE INDEX IF NOT EXISTS runs_song_at ON runs (song_id, at);
  `)
  // A version 1 file has no detail column yet: add it, keeping every run.
  const columns = db.prepare('PRAGMA table_info(runs)').all() as { name: string }[]
  if (!columns.some((c) => c.name === 'detail_json')) db.exec('ALTER TABLE runs ADD COLUMN detail_json TEXT')
  db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`)
}

// Opens the file and makes sure the tables are there. Throws when the file is not a database.
function openAndPrepare(file: string): DatabaseSync {
  const db = new DatabaseSync(file)
  try {
    createTables(db)
    // A fine header does not mean fine data pages.
    const check = db.prepare('PRAGMA quick_check').get() as { quick_check: string }
    if (check.quick_check !== 'ok') throw new Error('The database is damaged')
    return db
  } catch (error) {
    try {
      db.close()
    } catch {
      // already unusable
    }
    throw error
  }
}

// Opens the database. A file that cannot be read is renamed to `<file>.broken-<time>` and a new
// one is started. When even that fails, the returned object answers "nothing" to everything.
function open(file: string): DatabaseSync | undefined {
  try {
    return openAndPrepare(file)
  } catch {
    // fall through to the move-aside step
  }
  try {
    if (existsSync(file)) renameSync(file, `${file}.broken-${Date.now()}`)
    return openAndPrepare(file)
  } catch {
    return undefined
  }
}

function isText(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length >= 1 && value.length <= max
}

interface CheckedRun {
  songId: string
  mode: string
  hands: string
  tempoPercent: number
  scoreJson: string
  /** The checked detail as JSON, or undefined when there is none or it was not good enough to keep. */
  detailJson?: string
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 1 && value.length <= MAX_DETAIL_ID
}

// The detail, rebuilt from known fields only, or undefined when anything is wrong with it.
function checkDetail(detail: unknown): RunDetail | undefined {
  if (typeof detail !== 'object' || detail === null) return undefined
  const { notes, wrong } = detail as Record<string, unknown>
  if (!Array.isArray(notes) || !Array.isArray(wrong)) return undefined
  if (notes.length > MAX_DETAIL_NOTES || wrong.length > MAX_DETAIL_WRONG) return undefined
  const out: RunDetail = { notes: [], wrong: [] }
  for (const n of notes) {
    if (typeof n !== 'object' || n === null) return undefined
    const { id, s, d } = n as Record<string, unknown>
    if (!isId(id) || (s !== 'hit' && s !== 'missed')) return undefined
    if (d === undefined) out.notes.push({ id, s })
    else if (typeof d === 'number' && Number.isFinite(d)) out.notes.push({ id, s, d })
    else return undefined
  }
  for (const w of wrong) {
    if (typeof w !== 'object' || w === null) return undefined
    const { p, t } = w as Record<string, unknown>
    if (typeof p !== 'number' || !Number.isInteger(p) || p < 0 || p > 127) return undefined
    if (typeof t !== 'number' || !Number.isFinite(t)) return undefined
    out.wrong.push({ p, t })
  }
  return out
}

// What is stored instead of a detail that was sent but could not be kept, so the replay can say why it has nothing to show.
const DETAIL_DROPPED = 'dropped'

function detailToJson(detail: unknown): string | undefined {
  try {
    const checked = checkDetail(detail)
    if (!checked) return undefined
    const json = JSON.stringify(checked)
    return Buffer.byteLength(json, 'utf8') <= MAX_DETAIL_JSON ? json : undefined
  } catch {
    return undefined
  }
}

function checkRun(run: unknown): CheckedRun | undefined {
  if (typeof run !== 'object' || run === null) return undefined
  const r = run as Record<string, unknown>
  const { songId, mode, hands, tempoPercent } = r
  if (!isText(songId, 200) || !isText(mode, 40) || !isText(hands, 20)) return undefined
  if (typeof tempoPercent !== 'number' || !Number.isInteger(tempoPercent)) return undefined
  if (tempoPercent < 0 || tempoPercent > 400) return undefined
  let scoreJson: string | undefined
  try {
    scoreJson = JSON.stringify(r.score)
  } catch {
    return undefined
  }
  if (typeof scoreJson !== 'string' || scoreJson.length > MAX_SCORE_JSON) return undefined
  const detailJson = r.detail === undefined ? undefined : (detailToJson(r.detail) ?? DETAIL_DROPPED)
  return { songId, mode, hands, tempoPercent, scoreJson, detailJson }
}

function parseDetail(text: string | null | undefined): RunDetail | undefined {
  if (typeof text !== 'string') return undefined
  try {
    return checkDetail(JSON.parse(text))
  } catch {
    return undefined
  }
}

function parseScore(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

// A run's score field as a number, or NULL when the score is not JSON or the field is not a number.
const num = (field: string): string =>
  `CASE WHEN json_valid(score_json) AND typeof(json_extract(score_json, '$.${field}')) IN ('integer', 'real') THEN json_extract(score_json, '$.${field}') END`

// The runs with a readable score (numeric pitchPercent, total and hit, as the screen's old reader demanded) and their local day.
const READABLE_RUNS = `
  SELECT song_id, mode, hands, tempo_percent, at,
    date((at / 1000) - (? * 60), 'unixepoch') AS day,
    ${num('pitchPercent')} AS pitch,
    ${num('timingPercent')} AS timing,
    ${num('total')} AS total,
    ${num('hit')} AS hit
  FROM runs`

const PROGRESS_ROWS = `
  WITH r AS (SELECT * FROM (${READABLE_RUNS}) WHERE pitch IS NOT NULL AND total IS NOT NULL AND hit IS NOT NULL),
  ranked AS (
    SELECT song_id, day, mode, hands, pitch, tempo_percent,
      ROW_NUMBER() OVER (PARTITION BY song_id, day, mode, hands ORDER BY pitch DESC, tempo_percent DESC, at DESC) AS rn,
      COUNT(*) OVER (PARTITION BY song_id, day, mode, hands) AS runs,
      MAX(timing) OVER (PARTITION BY song_id, day, mode, hands) AS best_timing
    FROM r
  )
  SELECT song_id, day, mode, hands, runs, pitch AS best_pitch, best_timing, tempo_percent
  FROM ranked WHERE rn = 1 ORDER BY day, song_id, mode, hands`

const PROGRESS_FIRST_DAYS = `
  WITH r AS (SELECT * FROM (${READABLE_RUNS}) WHERE pitch IS NOT NULL AND total IS NOT NULL AND hit IS NOT NULL)
  SELECT song_id, MIN(day) AS day FROM r GROUP BY song_id ORDER BY song_id`

export function openHistoryDb(file: string): HistoryDb {
  let db = open(file)

  // Runs `work` on the open database; `fallback` when it is closed, missing or throws.
  function guard<T>(fallback: T, work: (d: DatabaseSync) => T): T {
    if (!db) return fallback
    try {
      return work(db)
    } catch {
      return fallback
    }
  }

  return {
    kvAll() {
      return guard<StorageSnapshot>({}, (d) => {
        const out: StorageSnapshot = {}
        const rows = d.prepare('SELECT key, value FROM kv').all() as { key: string; value: string }[]
        for (const row of rows) out[row.key] = row.value
        return out
      })
    },

    kvSet(key, value) {
      if (!isStorageKey(key) || typeof value !== 'string' || value.length > MAX_VALUE || value.includes('\u0000')) return false
      return guard(false, (d) => {
        const known = d.prepare('SELECT 1 AS one FROM kv WHERE key = ?').get(key)
        if (!known) {
          const count = d.prepare('SELECT COUNT(*) AS n FROM kv').get() as { n: number }
          if (count.n >= MAX_KEYS) return false
        }
        d.prepare(
          `INSERT INTO kv (key, value, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
        ).run(key, value, Date.now())
        return true
      })
    },

    kvRemove(key) {
      if (!isStorageKey(key)) return false
      return guard(false, (d) => {
        d.prepare('DELETE FROM kv WHERE key = ?').run(key)
        return true
      })
    },

    addRun(run) {
      const checked = checkRun(run)
      if (!checked) return undefined
      return guard<number | undefined>(undefined, (d) => {
        const done = d
          .prepare('INSERT INTO runs (song_id, mode, hands, tempo_percent, at, score_json, detail_json) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .run(checked.songId, checked.mode, checked.hands, checked.tempoPercent, Date.now(), checked.scoreJson, checked.detailJson ?? null)
        return Number(done.lastInsertRowid)
      })
    },

    getRun(id) {
      if (typeof id !== 'number' || !Number.isInteger(id) || id < 1) return undefined
      return guard<HistoryRunDetail | undefined>(undefined, (d) => {
        const row = d.prepare('SELECT * FROM runs WHERE id = ?').get(id) as unknown as RunRow | undefined
        if (!row) return undefined
        const run: HistoryRunDetail = {
          id: row.id,
          songId: row.song_id,
          mode: row.mode,
          hands: row.hands,
          tempoPercent: row.tempo_percent ?? 0,
          at: row.at,
          score: parseScore(row.score_json)
        }
        const detail = parseDetail(row.detail_json)
        if (detail) run.detail = detail
        else if (typeof row.detail_json === 'string') run.detailDropped = true
        return run
      })
    },

    listRuns(songId, limit) {
      const count = Number.isFinite(limit) ? Math.min(MAX_LIMIT, Math.max(1, Math.floor(limit))) : DEFAULT_LIMIT
      return guard<HistoryRun[]>([], (d) => {
        const rows = (
          typeof songId === 'string'
            ? d
                .prepare('SELECT id, song_id, mode, hands, tempo_percent, at, score_json FROM runs WHERE song_id = ? ORDER BY at DESC, id DESC LIMIT ?')
                .all(songId, count)
            : d.prepare('SELECT id, song_id, mode, hands, tempo_percent, at, score_json FROM runs ORDER BY at DESC, id DESC LIMIT ?').all(count)
        ) as unknown as RunRow[]
        return rows.map((row) => ({
          id: row.id,
          songId: row.song_id,
          mode: row.mode,
          hands: row.hands,
          tempoPercent: row.tempo_percent ?? 0,
          at: row.at,
          score: parseScore(row.score_json)
        }))
      })
    },

    progress(offsetMinutes) {
      const offset = typeof offsetMinutes === 'number' && Number.isFinite(offsetMinutes) ? Math.trunc(offsetMinutes) : 0
      return guard<ProgressData>({ rows: [], firstDays: [] }, (d) => {
        const rows = d.prepare(PROGRESS_ROWS).all(offset) as unknown as {
          song_id: string
          day: string
          mode: string
          hands: string
          runs: number
          best_pitch: number
          best_timing: number | null
          tempo_percent: number | null
        }[]
        const firsts = d.prepare(PROGRESS_FIRST_DAYS).all(offset) as unknown as { song_id: string; day: string }[]
        return {
          rows: rows.map((row) => ({
            songId: row.song_id,
            day: row.day,
            mode: row.mode,
            hands: row.hands,
            runs: row.runs,
            bestPitch: row.best_pitch,
            ...(row.best_timing === null ? {} : { bestTiming: row.best_timing }),
            tempoOfBest: row.tempo_percent ?? 0
          })),
          firstDays: firsts.map((row) => ({ songId: row.song_id, day: row.day }))
        }
      })
    },

    close() {
      const current = db
      db = undefined
      if (!current) return
      try {
        current.close()
      } catch {
        // closing twice or a broken file: nothing to do
      }
    }
  }
}
