import { beforeEach, describe, expect, it, vi } from 'vitest'
import { registerHistoryIpc } from './ipc'
import type { HistoryDb } from './historyDb'

// Records what ipc.ts registers, so a test can call the channels the way the renderer does.
const handlers = vi.hoisted(() => new Map<string, (...args: unknown[]) => unknown>())
const listeners = vi.hoisted(() => new Map<string, (...args: unknown[]) => unknown>())

vi.mock('electron', () => ({
  app: { getPath: () => '/tmp' },
  shell: {},
  ipcMain: {
    handle: (channel: string, fn: (...args: unknown[]) => unknown) => handlers.set(channel, fn),
    on: (channel: string, fn: (...args: unknown[]) => unknown) => listeners.set(channel, fn)
  }
}))

function fakeDb(): HistoryDb & { calls: Record<string, unknown[][]> } {
  const calls: Record<string, unknown[][]> = { kvSet: [], kvRemove: [], addRun: [], listRuns: [], getRun: [], kvAll: [], progress: [] }
  return {
    calls,
    kvAll: () => {
      calls.kvAll.push([])
      return { 'pianoLearner.a': '1' }
    },
    kvSet: (...args: unknown[]) => (calls.kvSet.push(args), true),
    kvRemove: (...args: unknown[]) => (calls.kvRemove.push(args), true),
    addRun: (...args: unknown[]) => (calls.addRun.push(args), 42),
    listRuns: (...args: unknown[]) => (calls.listRuns.push(args), []),
    getRun: (...args: unknown[]) => (calls.getRun.push(args), { id: 7 }),
    progress: (...args: unknown[]) => (calls.progress.push(args), { rows: [], firstDays: [] }),
    close: () => {}
  } as unknown as HistoryDb & { calls: Record<string, unknown[][]> }
}

// storage:all answers through event.returnValue, as ipcRenderer.sendSync expects.
function sendSync(channel: string, ...args: unknown[]): unknown {
  const event = { returnValue: undefined as unknown }
  listeners.get(channel)!(event, ...args)
  return event.returnValue
}

describe('history ipc', () => {
  let db: ReturnType<typeof fakeDb>
  beforeEach(() => {
    handlers.clear()
    listeners.clear()
    db = fakeDb()
    registerHistoryIpc(db)
  })

  it('storage:all answers with every saved setting through returnValue', () => {
    expect(sendSync('storage:all')).toEqual({ 'pianoLearner.a': '1' })
  })

  it('storage:all answers an empty object when the database throws', () => {
    handlers.clear()
    listeners.clear()
    registerHistoryIpc({
      ...db,
      kvAll: () => {
        throw new Error('broken')
      }
    })
    expect(sendSync('storage:all')).toEqual({})
  })

  it('storage:set saves a key that starts with pianoLearner. or meta.', () => {
    listeners.get('storage:set')!({}, 'pianoLearner.x', 'v')
    listeners.get('storage:set')!({}, 'meta.migrated', '1')
    expect(db.calls.kvSet).toEqual([
      ['pianoLearner.x', 'v'],
      ['meta.migrated', '1']
    ])
  })

  it('storage:set saves a key of every prefix the screens use', () => {
    const keys = ['score:a', 'tempo:a', 'hands:a', 'loop:a', 'layout:a', 'fingers:a']
    for (const key of keys) listeners.get('storage:set')!({}, key, 'v')
    expect(db.calls.kvSet.map((c) => c[0])).toEqual(keys)
  })

  it('storage:set refuses other keys, non-text values and values over 100000 characters', () => {
    const set = listeners.get('storage:set')!
    set({}, 'other.x', 'v')
    set({}, 42, 'v')
    set({}, 'pianoLearner.x', 5)
    set({}, 'pianoLearner.x', 'a'.repeat(100001))
    set({}, 'pianoLearner.' + 'k'.repeat(300), 'v')
    expect(db.calls.kvSet).toEqual([])
  })

  it('storage:set accepts a value of exactly 100000 characters', () => {
    listeners.get('storage:set')!({}, 'pianoLearner.x', 'a'.repeat(100000))
    expect(db.calls.kvSet.length).toBe(1)
  })

  it('storage:remove removes a good key and refuses a bad one', () => {
    listeners.get('storage:remove')!({}, 'pianoLearner.x')
    listeners.get('storage:remove')!({}, 'evil')
    listeners.get('storage:remove')!({}, undefined)
    expect(db.calls.kvRemove).toEqual([['pianoLearner.x']])
  })

  it('storage:set does not throw when the database throws', () => {
    handlers.clear()
    listeners.clear()
    registerHistoryIpc({
      ...db,
      kvSet: () => {
        throw new Error('broken')
      }
    })
    expect(() => listeners.get('storage:set')!({}, 'pianoLearner.x', 'v')).not.toThrow()
  })

  it('history:add passes the run to the database and answers the id of the new run', async () => {
    const run = { songId: 's', mode: 'wait', hands: 'both', tempoPercent: 100, score: {} }
    expect(await handlers.get('history:add')!({}, run)).toBe(42)
    expect(db.calls.addRun).toEqual([[run]])
  })

  it('history:add answers nothing when the database throws', async () => {
    handlers.clear()
    listeners.clear()
    registerHistoryIpc({
      ...db,
      addRun: () => {
        throw new Error('broken')
      }
    })
    expect(await handlers.get('history:add')!({}, {})).toBeUndefined()
  })

  it('history:list defaults to 100 runs for every song, also when the input is not an object', async () => {
    await handlers.get('history:list')!({}, undefined)
    await handlers.get('history:list')!({}, 'x')
    expect(db.calls.listRuns).toEqual([
      [undefined, 100],
      [undefined, 100]
    ])
  })

  it('history:list keeps a good song id and limit, and clamps the limit to 1 to 500', async () => {
    const list = handlers.get('history:list')!
    await list({}, { songId: 'song-1', limit: 25 })
    await list({}, { songId: 'song-1', limit: 9999 })
    await list({}, { songId: 'song-1', limit: 0 })
    await list({}, { songId: 'song-1', limit: 2.7 })
    await list({}, { songId: 'song-1', limit: 'x' })
    expect(db.calls.listRuns).toEqual([
      ['song-1', 25],
      ['song-1', 500],
      ['song-1', 1],
      ['song-1', 2],
      ['song-1', 100]
    ])
  })

  it('history:list ignores a song id that is not text or is over 200 characters', async () => {
    const list = handlers.get('history:list')!
    await list({}, { songId: 5, limit: 10 })
    await list({}, { songId: 'a'.repeat(201), limit: 10 })
    expect(db.calls.listRuns).toEqual([
      [undefined, 10],
      [undefined, 10]
    ])
  })

  it('history:list answers an empty list when the database throws', async () => {
    handlers.clear()
    listeners.clear()
    registerHistoryIpc({
      ...db,
      listRuns: () => {
        throw new Error('broken')
      }
    })
    expect(await handlers.get('history:list')!({}, undefined)).toEqual([])
  })

  it('history:get passes a positive whole number id to the database and answers its run', async () => {
    expect(await handlers.get('history:get')!({}, 7)).toEqual({ id: 7 })
    expect(db.calls.getRun).toEqual([[7]])
  })

  it('history:get refuses an id that is not a positive whole number, without asking the database', async () => {
    const get = handlers.get('history:get')!
    for (const bad of [0, -1, 1.5, NaN, Infinity, '7', null, undefined, {}, 2 ** 60]) {
      expect(await get({}, bad)).toBeUndefined()
    }
    expect(db.calls.getRun).toEqual([])
  })

  it('history:get answers undefined when the database throws', async () => {
    handlers.clear()
    listeners.clear()
    registerHistoryIpc({
      ...db,
      getRun: () => {
        throw new Error('broken')
      }
    })
    expect(await handlers.get('history:get')!({}, 1)).toBeUndefined()
  })

  it('history:progress passes the time zone offset and answers what the database answers', async () => {
    expect(await handlers.get('history:progress')!({}, { offsetMinutes: -120 })).toEqual({ rows: [], firstDays: [] })
    expect(db.calls.progress).toEqual([[-120]])
  })

  it('history:progress passes a time zone name on, and leaves it out when it is not a short text', async () => {
    const progress = handlers.get('history:progress')!
    await progress({}, { offsetMinutes: -60, timeZone: 'Europe/Berlin' })
    await progress({}, { offsetMinutes: -60, timeZone: 5 })
    await progress({}, { offsetMinutes: -60, timeZone: 'x'.repeat(200) })
    expect(db.calls.progress).toEqual([[-60, 'Europe/Berlin'], [-60], [-60]])
  })

  it('history:progress uses offset 0 when the input is not an object or the offset is not a sensible whole number', async () => {
    const progress = handlers.get('history:progress')!
    await progress({}, undefined)
    await progress({}, 'x')
    await progress({}, { offsetMinutes: '60' })
    await progress({}, { offsetMinutes: Number.NaN })
    await progress({}, { offsetMinutes: 1.5 })
    await progress({}, { offsetMinutes: 5000 })
    await progress({}, { offsetMinutes: -5000 })
    expect(db.calls.progress).toEqual([[0], [0], [0], [0], [0], [0], [0]])
  })

  it('history:progress answers nothing when the database throws', async () => {
    handlers.clear()
    listeners.clear()
    registerHistoryIpc({
      ...db,
      progress: () => {
        throw new Error('broken')
      }
    })
    expect(await handlers.get('history:progress')!({}, { offsetMinutes: 0 })).toEqual({ rows: [], firstDays: [] })
  })
})
