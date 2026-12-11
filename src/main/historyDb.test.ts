import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { STORAGE_KEY_PREFIXES, type RunDetail } from '../shared/history'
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

  it('starts empty and sets the schema version to 2', () => {
    db = openHistoryDb(file)
    expect(db.kvAll()).toEqual({})
    db.close()
    db = undefined
    const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite')
    const raw = new DatabaseSync(file)
    const row = raw.prepare('PRAGMA user_version').get() as { user_version: number }
    raw.close()
    expect(row.user_version).toBe(2)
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

  it('addRun answers the id of the new run, one more each time, and the id opens that run', () => {
    db = openHistoryDb(file)
    const first = db.addRun(good)
    const second = db.addRun({ ...good, songId: 'other' })
    expect(first).toBeGreaterThan(0)
    expect(second).toBe((first as number) + 1)
    expect(db.getRun(second as number)?.songId).toBe('other')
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
    expect(db.addRun({ ...good, songId: 'a', tempoPercent: 50 })).toBeGreaterThan(0)
    expect(db.addRun({ ...good, songId: 'b' })).toBeGreaterThan(0)
    expect(db.addRun({ ...good, songId: 'a', tempoPercent: 75, score: { stars: 1 } })).toBeGreaterThan(0)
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
    for (const run of bad) expect(db.addRun(run)).toBeUndefined()
    expect(db.listRuns(undefined, 100)).toEqual([])
    expect(db.addRun({ ...good, tempoPercent: 0 })).toBeGreaterThan(0)
    expect(db.addRun({ ...good, tempoPercent: 400 })).toBeGreaterThan(0)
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

  it('moves aside a file with an unknown schema version, and leaves the current version alone', () => {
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
    expect(row.user_version).toBe(2)
  })

  it('does not throw when the file cannot be created at all', () => {
    db = openHistoryDb(join(dir, 'no-such-folder', 'x.db'))
    expect(db.kvSet('pianoLearner.a', '1')).toBe(false)
    expect(db.kvAll()).toEqual({})
    expect(db.addRun(good)).toBeUndefined()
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

  describe('run detail', () => {
    const detail: RunDetail = { notes: [{ id: 'n1', s: 'hit', d: -0.1 }, { id: 'n2', s: 'missed' }], wrong: [{ p: 62, t: 1.5 }] }

    it('saves a run with its detail and gives it back with getRun, while listRuns stays small', () => {
      db = openHistoryDb(file)
      expect(db.addRun({ ...good, detail })).toBeGreaterThan(0)
      const id = db.listRuns(undefined, 1)[0].id
      expect(db.listRuns(undefined, 1)[0]).not.toHaveProperty('detail')
      expect(db.getRun(id)).toMatchObject({ id, songId: 'song-1', score: { stars: 3 }, detail })
    })

    it('getRun gives a run without detail for a run saved without one, and undefined for an unknown or bad id', () => {
      db = openHistoryDb(file)
      db.addRun(good)
      const id = db.listRuns(undefined, 1)[0].id
      const run = db.getRun(id)
      expect(run?.id).toBe(id)
      expect(run?.detail).toBeUndefined()
      expect(db.getRun(id + 100)).toBeUndefined()
      expect(db.getRun(-1)).toBeUndefined()
      expect(db.getRun(1.5)).toBeUndefined()
      expect(db.getRun('1' as unknown as number)).toBeUndefined()
    })

    it('migrates a version 1 file without losing its runs', () => {
      const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite')
      const raw = new DatabaseSync(file)
      raw.exec(`
        CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL);
        CREATE TABLE runs (id INTEGER PRIMARY KEY AUTOINCREMENT, song_id TEXT NOT NULL, mode TEXT NOT NULL, hands TEXT NOT NULL,
          tempo_percent INTEGER, at INTEGER NOT NULL, score_json TEXT NOT NULL);
        INSERT INTO kv VALUES ('pianoLearner.old', '1', 1);
        INSERT INTO runs (song_id, mode, hands, tempo_percent, at, score_json) VALUES ('old-song', 'watch', 'both', 50, 5, '{"stars":2}');
        PRAGMA user_version = 1;
      `)
      raw.close()
      db = openHistoryDb(file)
      expect(readdirSync(dir).some((n) => n.includes('.broken-'))).toBe(false)
      expect(db.kvAll()).toEqual({ 'pianoLearner.old': '1' })
      const old = db.listRuns(undefined, 10)
      expect(old).toHaveLength(1)
      expect(old[0]).toMatchObject({ songId: 'old-song', score: { stars: 2 } })
      expect(db.getRun(old[0].id)?.detail).toBeUndefined()
      expect(db.addRun({ ...good, detail })).toBeGreaterThan(0)
      expect(db.getRun(db.listRuns(undefined, 1)[0].id)?.detail).toEqual(detail)
      db.close()
      db = undefined
      const again = new DatabaseSync(file)
      const row = again.prepare('PRAGMA user_version').get() as { user_version: number }
      again.close()
      expect(row.user_version).toBe(2)
    })

    it('saves the run without the detail when the detail is too big, has too many entries or has bad values', () => {
      db = openHistoryDb(file)
      const many = Array.from({ length: 5001 }, (_, i) => ({ id: `n${i}`, s: 'missed' as const }))
      const bad: unknown[] = [
        { notes: many, wrong: [] },
        { notes: [], wrong: Array.from({ length: 2001 }, () => ({ p: 60, t: 1 })) },
        { notes: [{ id: 'x'.repeat(65), s: 'hit' }], wrong: [] },
        { notes: [{ id: 'a', s: 'hit', d: Infinity }], wrong: [] },
        { notes: [{ id: 'a', s: 'maybe' }], wrong: [] },
        { notes: [], wrong: [{ p: 128, t: 1 }] },
        { notes: [], wrong: [{ p: 60, t: NaN }] },
        { notes: 'no', wrong: [] },
        { notes: [] },
        'text',
        // 5000 notes with 64 character ids are over 400 KB of JSON.
        { notes: Array.from({ length: 5000 }, (_, i) => ({ id: `${i}`.padEnd(64, 'x'), s: 'hit', d: 0.123 })), wrong: [] },
        // Few characters but many bytes: 5000 ids of 50 CJK characters are about 750 KB in UTF-8, under 400 K characters.
        { notes: Array.from({ length: 5000 }, (_, i) => ({ id: `${i}`.padEnd(50, '漢'), s: 'missed' })), wrong: [] }
      ]
      for (const one of bad) {
        expect(db.addRun({ ...good, detail: one })).toBeGreaterThan(0)
        expect(db.getRun(db.listRuns(undefined, 1)[0].id)?.detail).toBeUndefined()
      }
      expect(db.listRuns(undefined, 100)).toHaveLength(bad.length)
      // A detail that was sent and dropped is told apart from a run that never had one.
      expect(db.getRun(db.listRuns(undefined, 1)[0].id)?.detailDropped).toBe(true)
    })

    it('does not call a run without any detail dropped, and a good detail is not dropped', () => {
      db = openHistoryDb(file)
      db.addRun(good)
      expect(db.getRun(db.listRuns(undefined, 1)[0].id)).not.toHaveProperty('detailDropped')
      db.addRun({ ...good, detail })
      const kept = db.getRun(db.listRuns(undefined, 1)[0].id)
      expect(kept?.detail).toBeDefined()
      expect(kept).not.toHaveProperty('detailDropped')
    })

    it('saves a run with no detail when the detail cannot be turned into text', () => {
      db = openHistoryDb(file)
      const loop: Record<string, unknown> = {}
      loop.self = loop
      expect(db.addRun({ ...good, detail: loop })).toBeGreaterThan(0)
      expect(db.getRun(db.listRuns(undefined, 1)[0].id)?.detail).toBeUndefined()
    })

    it('getRun answers without detail when the stored detail is not valid JSON', () => {
      const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite')
      db = openHistoryDb(file)
      db.addRun({ ...good, detail })
      const id = db.listRuns(undefined, 1)[0].id
      db.close()
      const raw = new DatabaseSync(file)
      raw.prepare('UPDATE runs SET detail_json = ? WHERE id = ?').run('{not json', id)
      raw.close()
      db = openHistoryDb(file)
      expect(db.getRun(id)?.id).toBe(id)
      expect(db.getRun(id)?.detail).toBeUndefined()
      // Unreadable stored detail is a detail that could not be kept, not a run from before replays.
      expect(db.getRun(id)?.detailDropped).toBe(true)
    })

    it('listRuns does not load the detail column', () => {
      db = openHistoryDb(file)
      db.addRun({ ...good, detail })
      expect(db.listRuns(undefined, 1)[0]).not.toHaveProperty('detail')
      expect(db.listRuns(undefined, 1)[0]).not.toHaveProperty('detail_json')
      expect(db.listRuns('song-a', 1).length).toBeGreaterThanOrEqual(0)
    })

    it('getRun is safe after close', () => {
      db = openHistoryDb(file)
      db.close()
      expect(db.getRun(1)).toBeUndefined()
    })
  })

  describe('progress', () => {
    const HOUR = 3_600_000
    const NOON = Date.UTC(2025, 2, 10, 12, 0, 0)
    const score = (pitchPercent: number, timingPercent?: number): Record<string, unknown> => ({
      mode: 'watch',
      total: 10,
      hit: pitchPercent / 10,
      pitchPercent,
      ...(timingPercent === undefined ? {} : { timingPercent })
    })
    const save = (at: number, extra: Record<string, unknown>, pitch: number, timing?: number): void => {
      vi.setSystemTime(at)
      expect(db!.addRun({ songId: 's1', mode: 'watch', hands: 'both', tempoPercent: 100, score: score(pitch, timing), ...extra })).toBeGreaterThan(0)
    }

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] })
    })
    afterEach(() => {
      vi.useRealTimers()
    })

    it('is empty for an empty database', () => {
      db = openHistoryDb(file)
      expect(db.progress(0)).toEqual({ rows: [], firstDays: [] })
    })

    it('gives one row per song, day, mode and hands with the run count, the best score and the speed of the best run', () => {
      db = openHistoryDb(file)
      save(NOON, { tempoPercent: 60 }, 90, 50)
      save(NOON + HOUR, { tempoPercent: 80 }, 70, 80)
      save(NOON + 2 * HOUR, { mode: 'learn', tempoPercent: 100 }, 100)
      save(NOON + 3 * HOUR, { hands: 'right', tempoPercent: 100 }, 40, 30)
      const { rows } = db.progress(0)
      expect(rows).toEqual([
        { songId: 's1', day: '2025-03-10', mode: 'learn', hands: 'both', runs: 1, bestPitch: 100, tempoOfBest: 100 },
        { songId: 's1', day: '2025-03-10', mode: 'watch', hands: 'both', runs: 2, bestPitch: 90, bestTiming: 80, tempoOfBest: 60 },
        { songId: 's1', day: '2025-03-10', mode: 'watch', hands: 'right', runs: 1, bestPitch: 40, bestTiming: 30, tempoOfBest: 100 }
      ])
    })

    it('breaks a tie of the best score with the faster run', () => {
      db = openHistoryDb(file)
      save(NOON, { tempoPercent: 60 }, 80)
      save(NOON + HOUR, { tempoPercent: 90 }, 80)
      expect(db.progress(0).rows[0]).toMatchObject({ runs: 2, bestPitch: 80, tempoOfBest: 90 })
    })

    it('puts a run on the local day for the offset, in the same convention as getTimezoneOffset', () => {
      db = openHistoryDb(file)
      save(Date.UTC(2025, 2, 10, 23, 30), {}, 50)
      expect(db.progress(0).rows[0].day).toBe('2025-03-10')
      expect(db.progress(-120).rows[0].day).toBe('2025-03-11')
      expect(db.progress(300).rows[0].day).toBe('2025-03-10')
      expect(db.progress(0).firstDays).toEqual([{ songId: 's1', day: '2025-03-10' }])
      expect(db.progress(-120).firstDays).toEqual([{ songId: 's1', day: '2025-03-11' }])
    })

    it('puts each run on its own local day across a daylight-saving change when given the time zone', () => {
      db = openHistoryDb(file)
      // Berlin moves its clocks on 30 March 2025: before it local time is UTC+1, after it UTC+2. One fixed offset (the winter one) cannot get both right.
      save(Date.UTC(2025, 2, 29, 23, 30), {}, 50) // 00:30 on the 30th in Berlin
      save(Date.UTC(2025, 2, 30, 22, 30), {}, 60) // 00:30 on the 31st in Berlin (23:30 on the 30th by the winter offset)
      const { rows, firstDays } = db.progress(-60, 'Europe/Berlin')
      expect(rows.map((r) => r.day)).toEqual(['2025-03-30', '2025-03-31'])
      expect(firstDays).toEqual([{ songId: 's1', day: '2025-03-30' }])
    })

    it('keeps the fixed offset when the time zone is not one it knows', () => {
      db = openHistoryDb(file)
      save(Date.UTC(2025, 2, 10, 23, 30), {}, 50)
      expect(db.progress(-120, 'Not/AZone').rows[0].day).toBe('2025-03-11')
    })

    it('gives the newest run that has a replay for each row, and none when no run of it has one', () => {
      db = openHistoryDb(file)
      const detail = { notes: [], wrong: [] }
      save(NOON, { detail }, 50)
      save(NOON + HOUR, { detail }, 60)
      save(NOON + 2 * HOUR, {}, 70) // newest, but has no replay
      save(NOON + 3 * HOUR, { hands: 'right' }, 40)
      const { rows } = db.progress(0)
      const both = rows.find((r) => r.hands === 'both')!
      expect(both.lastRunId).toBe(db.listRuns('s1', 10).find((r) => r.score && (r.score as { pitchPercent: number }).pitchPercent === 60)!.id)
      expect(rows.find((r) => r.hands === 'right')!.lastRunId).toBeUndefined()
    })

    it('breaks a tie of the newest run the same way inside a day and across days: the later time, then the higher id', () => {
      db = openHistoryDb(file)
      const detail = { notes: [], wrong: [] }
      // The same moment twice (two runs saved at once): the higher id is the newer, on one day and across two.
      save(NOON, { detail }, 50)
      save(NOON, { detail }, 60)
      const ids = db.listRuns('s1', 10).map((r) => r.id)
      expect(db.progress(0).rows[0].lastRunId).toBe(Math.max(...ids))
      save(NOON + 30 * HOUR, { detail }, 40)
      save(NOON + 30 * HOUR, { detail }, 45)
      const newest = Math.max(...db.listRuns('s1', 10).map((r) => r.id))
      expect(db.progress(0).rows.map((r) => r.lastRunId)).toEqual([ids[0] < ids[1] ? ids[1] : ids[0], newest])
    })

    it('skips runs whose score has an unknown shape, and keeps going', () => {
      db = openHistoryDb(file)
      vi.setSystemTime(NOON)
      db.addRun({ ...good, score: null })
      db.addRun({ ...good, score: 'x' })
      db.addRun({ ...good, score: { pitchPercent: '50', total: 10, hit: 5 } })
      db.addRun({ ...good, score: { pitchPercent: 50, total: 10 } })
      save(NOON, {}, 30)
      expect(db.progress(0).rows).toHaveLength(1)
      expect(db.progress(0).rows[0]).toMatchObject({ runs: 1, bestPitch: 30 })
    })

    it('counts every run past 500 and keeps the true first day of the song', () => {
      db = openHistoryDb(file)
      const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite')
      db.close()
      const raw = new DatabaseSync(file)
      raw.exec('BEGIN')
      const insert = raw.prepare('INSERT INTO runs (song_id, mode, hands, tempo_percent, at, score_json) VALUES (?, ?, ?, ?, ?, ?)')
      // One run on the very first day, then 600 more over the next 30 days.
      insert.run('s1', 'watch', 'both', 100, NOON, JSON.stringify(score(10)))
      for (let i = 0; i < 600; i += 1) {
        insert.run('s1', 'watch', 'both', 100, NOON + (1 + (i % 30)) * 24 * HOUR, JSON.stringify(score(50)))
      }
      raw.exec('COMMIT')
      raw.close()
      db = openHistoryDb(file)
      const { rows, firstDays } = db.progress(0)
      expect(rows.reduce((sum, row) => sum + row.runs, 0)).toBe(601)
      expect(rows).toHaveLength(31)
      expect(rows[0]).toMatchObject({ day: '2025-03-10', runs: 1, bestPitch: 10 })
      expect(firstDays).toEqual([{ songId: 's1', day: '2025-03-10' }])
    })

    it('answers nothing after close', () => {
      db = openHistoryDb(file)
      db.close()
      expect(db.progress(0)).toEqual({ rows: [], firstDays: [] })
    })
  })
})
