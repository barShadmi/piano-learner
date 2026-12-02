// The history database: Bar's saved settings (kv) and every finished run (runs), in one SQLite
// file. Only the main process uses this. Every method catches its own errors, so a broken
// database never stops the app: the caller just gets false or an empty answer.
import { existsSync, renameSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { isStorageKey, type HistoryRun, type StorageSnapshot } from '../shared/history'

const SCHEMA_VERSION = 1
const MAX_KEYS = 2000
const MAX_VALUE = 100_000
const MAX_SCORE_JSON = 20_000
const DEFAULT_LIMIT = 100
const MAX_LIMIT = 500

export interface HistoryDb {
  kvAll(): StorageSnapshot
  kvSet(key: string, value: string): boolean
  kvRemove(key: string): boolean
  /** Checks the run and saves it. False when the run is refused or the save fails. */
  addRun(run: unknown): boolean
  /** Newest first. Limit is kept between 1 and 500 (default 100 when it is not a number). */
  listRuns(songId: string | undefined, limit: number): HistoryRun[]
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
}

function createTables(db: DatabaseSync): void {
  // 0 is a new file, 1 is ours; anything else was made by something else and is not touched.
  const found = db.prepare('PRAGMA user_version').get() as { user_version: number }
  if (found.user_version !== 0 && found.user_version !== SCHEMA_VERSION) {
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
      score_json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS runs_song_at ON runs (song_id, at);
  `)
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
  return { songId, mode, hands, tempoPercent, scoreJson }
}

function parseScore(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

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
      if (!checked) return false
      return guard(false, (d) => {
        d.prepare(
          'INSERT INTO runs (song_id, mode, hands, tempo_percent, at, score_json) VALUES (?, ?, ?, ?, ?, ?)'
        ).run(checked.songId, checked.mode, checked.hands, checked.tempoPercent, Date.now(), checked.scoreJson)
        return true
      })
    },

    listRuns(songId, limit) {
      const count = Number.isFinite(limit) ? Math.min(MAX_LIMIT, Math.max(1, Math.floor(limit))) : DEFAULT_LIMIT
      return guard<HistoryRun[]>([], (d) => {
        const rows = (
          typeof songId === 'string'
            ? d
                .prepare('SELECT * FROM runs WHERE song_id = ? ORDER BY at DESC, id DESC LIMIT ?')
                .all(songId, count)
            : d.prepare('SELECT * FROM runs ORDER BY at DESC, id DESC LIMIT ?').all(count)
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
