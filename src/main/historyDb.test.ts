import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { STORAGE_KEY_PREFIXES } from '../shared/history'
import { openHistoryDb, type HistoryDb } from './historyDb'

const good = { songId: 'song-1', mode: 'practice', hands: 'both', tempoPercent: 100, score: { stars: 3 } }

describe('historyDb', () => {
  let dir: string
  let file: string
  let db: HistoryDb | undefined

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'historydb-'))
    file = join(dir, 'pianolearner.db')
  })
  afterEach(() => {
    db?.close()
    db = undefined
    rmSync(dir, { recursive: true, force: true })
  })

  it('starts empty and sets the schema version to 1', () => {
    db = openHistoryDb(file)
    expect(db.kvAll()).toEqual({})
    db.close()
    db = undefined
    const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite')
    const raw = new DatabaseSync(file)
    const row = raw.prepare('PRAGMA user_version').get() as { user_version: number }
    raw.close()
    expect(row.user_version).toBe(1)
  })

  it('sets, overwrites, reads and removes keys', () => {
    db = openHistoryDb(file)
    expect(db.kvSet('pianoLearner.a', '1')).toBe(true)
    expect(db.kvSet('pianoLearner.b', '2')).toBe(true)
    expect(db.kvSet('pianoLearner.a', 'x')).toBe(true)
    expect(db.kvAll()).toEqual({ 'pianoLearner.a': 'x', 'pianoLearner.b': '2' })
    expect(db.kvRemove('pianoLearner.a')).toBe(true)
    expect(db.kvAll()).toEqual({ 'pianoLearner.b': '2' })
  })

  it('keeps values after closing and opening again', () => {
    db = openHistoryDb(file)
    db.kvSet('meta.migrated', '1')
    db.addRun(good)
    db.close()
    db = openHistoryDb(file)
    expect(db.kvAll()).toEqual({ 'meta.migrated': '1' })
    expect(db.listRuns(undefined, 10)).toHaveLength(1)
  })

  it('saves a key of each known prefix and keeps them after closing and opening again', () => {
    db = openHistoryDb(file)
    const keys = STORAGE_KEY_PREFIXES.map((p) => `${p}canon-opening`)
    for (const key of keys) expect(db.kvSet(key, '{"a":1}')).toBe(true)
    db.close()
    db = openHistoryDb(file)
    expect(Object.keys(db.kvAll()).sort()).toEqual([...keys].sort())
  })

  it('refuses NUL characters in a key or a value', () => {
    db = openHistoryDb(file)
    expect(db.kvSet('pianoLearner.a\u0000b', '1')).toBe(false)
    expect(db.kvSet('pianoLearner.a', 'x\u0000y')).toBe(false)
    expect(db.kvAll()).toEqual({})
  })

  it('refuses keys with an unknown prefix, and values over 100000 chars', () => {
    db = openHistoryDb(file)
    expect(db.kvSet('other.key', '1')).toBe(false)
    expect(db.kvSet('pianoLearner.big', 'x'.repeat(100001))).toBe(false)
    expect(db.kvSet('pianoLearner.ok', 'x'.repeat(100000))).toBe(true)
    expect(Object.keys(db.kvAll())).toEqual(['pianoLearner.ok'])
  })

  it('refuses a 2001st key but still updates an existing one', () => {
    db = openHistoryDb(file)
    db.close()
    // Fill the file in one transaction (a test-only shortcut), then open it normally.
    const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite')
    const raw = new DatabaseSync(file)
    raw.exec('BEGIN')
    const insert = raw.prepare('INSERT INTO kv (key, value, updated_at) VALUES (?, ?, 0)')
    for (let i = 0; i < 2000; i++) insert.run(`pianoLearner.k${i}`, 'v')
    raw.exec('COMMIT')
    raw.close()
    db = openHistoryDb(file)
    expect(db.kvSet('pianoLearner.extra', 'v')).toBe(false)
    expect(db.kvSet('pianoLearner.k0', 'new')).toBe(true)
    const all = db.kvAll()
    expect(Object.keys(all)).toHaveLength(2000)
    expect(all['pianoLearner.k0']).toBe('new')
  })

  it('lists runs newest first, filters by song and respects the limit', () => {
    db = openHistoryDb(file)
    expect(db.addRun({ ...good, songId: 'a', tempoPercent: 50 })).toBe(true)
    expect(db.addRun({ ...good, songId: 'b' })).toBe(true)
    expect(db.addRun({ ...good, songId: 'a', tempoPercent: 75, score: { stars: 1 } })).toBe(true)
    const all = db.listRuns(undefined, 100)
    expect(all.map((r) => r.tempoPercent)).toEqual([75, 100, 50])
    const a = db.listRuns('a', 100)
    expect(a.map((r) => r.tempoPercent)).toEqual([75, 50])
    expect(a[0]).toMatchObject({ songId: 'a', mode: 'practice', hands: 'both', score: { stars: 1 } })
    expect(typeof a[0].id).toBe('number')
    expect(typeof a[0].at).toBe('number')
    expect(db.listRuns(undefined, 2)).toHaveLength(2)
  })

  it('clamps the list limit to 1..500', () => {
    db = openHistoryDb(file)
    db.addRun(good)
    db.addRun(good)
    expect(db.listRuns(undefined, 0)).toHaveLength(1)
    expect(db.listRuns(undefined, -5)).toHaveLength(1)
    expect(db.listRuns(undefined, Number.NaN)).toHaveLength(2)
  })

  it('refuses bad runs quietly', () => {
    db = openHistoryDb(file)
    const bad: unknown[] = [
      null,
      'text',
      { ...good, songId: '' },
      { ...good, songId: 'x'.repeat(201) },
      { ...good, songId: 5 },
      { ...good, mode: 'm'.repeat(41) },
      { ...good, mode: 3 },
      { ...good, hands: 'h'.repeat(21) },
      { ...good, tempoPercent: -1 },
      { ...good, tempoPercent: 401 },
      { ...good, tempoPercent: 50.5 },
      { ...good, tempoPercent: '100' },
      { ...good, score: 'x'.repeat(20000) },
      { ...good, score: undefined }
    ]
    for (const run of bad) expect(db.addRun(run)).toBe(false)
    expect(db.listRuns(undefined, 100)).toEqual([])
    expect(db.addRun({ ...good, tempoPercent: 0 })).toBe(true)
    expect(db.addRun({ ...good, tempoPercent: 400 })).toBe(true)
  })

  it('moves an unreadable file aside and starts a new database', () => {
    writeFileSync(file, 'this is not a database, just some text '.repeat(100))
    db = openHistoryDb(file)
    expect(db.kvSet('pianoLearner.a', '1')).toBe(true)
    expect(db.kvAll()).toEqual({ 'pianoLearner.a': '1' })
    const names = readdirSync(dir)
    expect(names.some((n) => n.startsWith('pianolearner.db.broken-'))).toBe(true)
  })

  it('moves aside a file whose header is fine but whose data pages are corrupt', () => {
    db = openHistoryDb(file)
    for (let i = 0; i < 300; i++) db.kvSet(`pianoLearner.k${i}`, 'value '.repeat(50))
    db.close()
    db = undefined
    const bytes = readFileSync(file)
    expect(bytes.length).toBeGreaterThan(8192)
    // Keep the first page (header and table list), scribble over every page after it.
    for (let i = 4096; i < bytes.length; i++) bytes[i] = (i * 7) % 251
    writeFileSync(file, bytes)
    db = openHistoryDb(file)
    expect(readdirSync(dir).some((n) => n.startsWith('pianolearner.db.broken-'))).toBe(true)
    expect(db.kvAll()).toEqual({})
    expect(db.kvSet('pianoLearner.a', '1')).toBe(true)
  })

  it('moves aside a file with an unknown schema version, and leaves version 1 alone', () => {
    const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite')
    db = openHistoryDb(file)
    db.kvSet('pianoLearner.keep', '1')
    db.close()
    db = openHistoryDb(file)
    expect(db.kvAll()).toEqual({ 'pianoLearner.keep': '1' })
    db.close()
    db = undefined
    const raw = new DatabaseSync(file)
    raw.exec('PRAGMA user_version = 7')
    raw.close()
    db = openHistoryDb(file)
    expect(db.kvAll()).toEqual({})
    expect(readdirSync(dir).some((n) => n.startsWith('pianolearner.db.broken-'))).toBe(true)
    db.close()
    db = undefined
    const again = new DatabaseSync(file)
    const row = again.prepare('PRAGMA user_version').get() as { user_version: number }
    again.close()
    expect(row.user_version).toBe(1)
  })

  it('does not throw when the file cannot be created at all', () => {
    db = openHistoryDb(join(dir, 'no-such-folder', 'x.db'))
    expect(db.kvSet('pianoLearner.a', '1')).toBe(false)
    expect(db.kvAll()).toEqual({})
    expect(db.addRun(good)).toBe(false)
    expect(db.listRuns(undefined, 10)).toEqual([])
    expect(() => db?.close()).not.toThrow()
  })

  it('methods are safe after close', () => {
    db = openHistoryDb(file)
    db.close()
    expect(db.kvSet('pianoLearner.a', '1')).toBe(false)
    expect(db.kvAll()).toEqual({})
    expect(() => db?.close()).not.toThrow()
  })
})
