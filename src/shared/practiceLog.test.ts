import { describe, expect, it } from 'vitest'
import { isStorageKey } from './history'
import type { SettingStorage } from './localSetting'
import { loadPracticeLog, markPracticeDay, PRACTICE_LOG_KEY, PRACTICE_LOG_MAX_DAYS } from './practiceLog'

/** An in-memory storage. Can be made to fail reads or writes. Test helper only. */
function memoryStorage(options: { failReads?: boolean; failWrites?: boolean } = {}) {
  const items = new Map<string, string>()
  const storage: SettingStorage = {
    getItem(key) {
      if (options.failReads) throw new Error('blocked')
      return items.get(key) ?? null
    },
    setItem(key, value) {
      if (options.failWrites) throw new Error('full')
      items.set(key, value)
    }
  }
  return { storage, items }
}

/** The day string `offset` days from 2026-06-10 (negative = earlier). Test helper only. */
function dayAt(offset: number): string {
  return new Date(Date.UTC(2026, 5, 10 + offset)).toISOString().slice(0, 10)
}

describe('practice log', () => {
  it('uses a key the history database accepts, so it survives a restart', () => {
    expect(PRACTICE_LOG_KEY).toBe('pianoLearner.practiceLog')
    expect(isStorageKey(PRACTICE_LOG_KEY)).toBe(true)
  })

  it('is empty when nothing was saved', () => {
    expect(loadPracticeLog(memoryStorage().storage)).toEqual({ days: {} })
  })

  it('counts a sight-reading line and a lesson on the same day', () => {
    const { storage } = memoryStorage()
    markPracticeDay(storage, dayAt(0), 'sight')
    markPracticeDay(storage, dayAt(0), 'sight')
    markPracticeDay(storage, dayAt(0), 'lesson')
    expect(loadPracticeLog(storage)).toEqual({ days: { [dayAt(0)]: { sight: 2, lesson: 1 } } })
  })

  it('keeps each day apart', () => {
    const { storage } = memoryStorage()
    markPracticeDay(storage, dayAt(-1), 'lesson')
    markPracticeDay(storage, dayAt(0), 'sight')
    expect(loadPracticeLog(storage)).toEqual({ days: { [dayAt(-1)]: { lesson: 1 }, [dayAt(0)]: { sight: 1 } } })
  })

  it('ignores a day that is not a real YYYY-MM-DD string and saves nothing', () => {
    const { storage, items } = memoryStorage()
    markPracticeDay(storage, '2026-02-30', 'sight')
    markPracticeDay(storage, 'today', 'lesson')
    expect(items.size).toBe(0)
    expect(loadPracticeLog(storage)).toEqual({ days: {} })
  })

  it('keeps only the most recent 120 days', () => {
    const { storage } = memoryStorage()
    for (let offset = -124; offset <= 0; offset++) markPracticeDay(storage, dayAt(offset), 'sight')
    const days = Object.keys(loadPracticeLog(storage).days).sort()
    expect(PRACTICE_LOG_MAX_DAYS).toBe(120)
    expect(days).toHaveLength(120)
    expect(days[0]).toBe(dayAt(-119))
    expect(days[days.length - 1]).toBe(dayAt(0))
  })

  it('is empty when the saved text is not JSON', () => {
    const { storage, items } = memoryStorage()
    items.set(PRACTICE_LOG_KEY, '{not json')
    expect(loadPracticeLog(storage)).toEqual({ days: {} })
  })

  it('is empty when the saved shape is wrong', () => {
    const { storage, items } = memoryStorage()
    items.set(PRACTICE_LOG_KEY, JSON.stringify({ days: [1, 2] }))
    expect(loadPracticeLog(storage)).toEqual({ days: {} })
    items.set(PRACTICE_LOG_KEY, JSON.stringify(['nope']))
    expect(loadPracticeLog(storage)).toEqual({ days: {} })
  })

  it('is empty when one day has a count that is not a whole number of 0 or more', () => {
    const { storage, items } = memoryStorage()
    items.set(PRACTICE_LOG_KEY, JSON.stringify({ days: { [dayAt(0)]: { sight: -1 } } }))
    expect(loadPracticeLog(storage)).toEqual({ days: {} })
    items.set(PRACTICE_LOG_KEY, JSON.stringify({ days: { [dayAt(0)]: { lesson: 1.5 } } }))
    expect(loadPracticeLog(storage)).toEqual({ days: {} })
  })

  it('is empty when one key is not a real day', () => {
    const { storage, items } = memoryStorage()
    items.set(PRACTICE_LOG_KEY, JSON.stringify({ days: { 'yesterday': { sight: 1 } } }))
    expect(loadPracticeLog(storage)).toEqual({ days: {} })
  })

  it('ignores storage that cannot be read or written, without throwing', () => {
    expect(loadPracticeLog(memoryStorage({ failReads: true }).storage)).toEqual({ days: {} })
    expect(() => markPracticeDay(memoryStorage({ failWrites: true }).storage, dayAt(0), 'sight')).not.toThrow()
  })
})
