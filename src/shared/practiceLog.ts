// The days Bar did a sight-reading line or finished a lesson, kept in the app's saved settings. Pure TypeScript: no DOM, no Node APIs.
import { dayNumber } from './dailyPlan'
import { readSetting, writeSetting, type SettingStorage } from './localSetting'

/** The days kept, the most recent ones. Older days are dropped when the log is saved. */
export const PRACTICE_LOG_MAX_DAYS = 120

// Starts with a prefix the database accepts (isStorageKey), so the log survives a restart.
export const PRACTICE_LOG_KEY = 'pianoLearner.practiceLog'

export interface PracticeDay {
  /** Sight-reading lines finished that day. */
  sight?: number
  /** Lessons finished that day. */
  lesson?: number
}

export interface PracticeLog {
  /** Local YYYY-MM-DD day to what was done that day. */
  days: Record<string, PracticeDay>
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

// Checks the whole saved value. Any damaged part gives undefined, so the caller uses an empty log.
function parseLog(json: unknown): PracticeLog | undefined {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) return undefined
  const days = (json as { days?: unknown }).days
  if (typeof days !== 'object' || days === null || Array.isArray(days)) return undefined

  const out: Record<string, PracticeDay> = {}
  for (const [day, value] of Object.entries(days as Record<string, unknown>)) {
    if (dayNumber(day) === undefined) return undefined
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
    const { sight, lesson } = value as { sight?: unknown; lesson?: unknown }
    if (sight !== undefined && !isCount(sight)) return undefined
    if (lesson !== undefined && !isCount(lesson)) return undefined
    const entry: PracticeDay = {}
    if (sight !== undefined) entry.sight = sight
    if (lesson !== undefined) entry.lesson = lesson
    out[day] = entry
  }
  return { days: out }
}

/** The saved log. Missing or damaged data gives an empty log. */
export function loadPracticeLog(storage: SettingStorage): PracticeLog {
  return readSetting<PracticeLog>(storage, PRACTICE_LOG_KEY, parseLog) ?? { days: {} }
}

/**
 * Counts one sight-reading line or one finished lesson on `day` (local YYYY-MM-DD) and saves the log.
 * A day that is not a real calendar day is ignored. Only the most recent 120 days are kept. Storage errors are ignored.
 */
export function markPracticeDay(storage: SettingStorage, day: string, kind: 'sight' | 'lesson'): void {
  if (dayNumber(day) === undefined) return
  const log = loadPracticeLog(storage)
  const entry: PracticeDay = { ...log.days[day] }
  entry[kind] = (entry[kind] ?? 0) + 1
  const kept = { ...log.days, [day]: entry }
  const newest = Object.keys(kept)
    .sort((a, b) => (a < b ? 1 : a > b ? -1 : 0))
    .slice(0, PRACTICE_LOG_MAX_DAYS)
  const days: Record<string, PracticeDay> = {}
  for (const key of newest) days[key] = kept[key]
  writeSetting(storage, PRACTICE_LOG_KEY, { days })
}
