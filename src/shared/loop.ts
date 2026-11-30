// Loop rules for Watch, Learn and Listen: the bar range that repeats, where it sits in
// seconds, which notes count inside it, and saving the choice per song. Pure: no DOM, no
// Node APIs, no renderer imports. Bar numbers are 1-based, as on the review screen.

/** What is remembered per song. */
export interface LoopSetting {
  on: boolean
  /** First bar of the section, 1-based. */
  fromBar: number
  /** Last bar of the section, 1-based and included. */
  toBar: number
}

/** A section of the song in seconds. The section runs from startS up to endS. */
export interface LoopSpan {
  startS: number
  endS: number
}

/** The part of localStorage we use. Any object with these two methods works. */
export interface LoopStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** A song always has at least one bar for the loop to use. */
function usableBarCount(barCount: number): number {
  if (!Number.isFinite(barCount)) return 1
  return Math.max(1, Math.floor(barCount))
}

/** Loop off, covering the whole song. A song with no bars counts as one bar. */
export function defaultLoop(barCount: number): LoopSetting {
  return { on: false, fromBar: 1, toBar: usableBarCount(barCount) }
}

/**
 * Turns a range into whole bars that fit the song: 1 <= fromBar <= toBar <= barCount.
 * Fractions are rounded, a reversed range is swapped, and bars past the end are clamped.
 * If either bar is not finite, the whole song is used.
 */
export function clampLoop(setting: LoopSetting, barCount: number): LoopSetting {
  const bars = usableBarCount(barCount)
  if (!Number.isFinite(setting.fromBar) || !Number.isFinite(setting.toBar)) {
    return { on: setting.on, fromBar: 1, toBar: bars }
  }
  const low = Math.min(Math.round(setting.fromBar), Math.round(setting.toBar))
  const high = Math.max(Math.round(setting.fromBar), Math.round(setting.toBar))
  const clampBar = (bar: number): number => Math.min(Math.max(bar, 1), bars)
  return { on: setting.on, fromBar: clampBar(low), toBar: clampBar(high) }
}

/**
 * Where the section sits in seconds. measureStartsS holds the start of each bar in seconds,
 * index = bar number - 1. The section starts at the start of fromBar and ends at the start of
 * the bar after toBar, or at songEndS when it runs to the last bar. A song with no bars is the
 * whole song from 0 to songEndS.
 */
export function loopSpan(
  setting: LoopSetting,
  measureStartsS: readonly number[],
  songEndS: number
): LoopSpan {
  if (measureStartsS.length === 0) return { startS: 0, endS: songEndS }
  const bars = measureStartsS.length
  const { fromBar, toBar } = clampLoop(setting, bars)
  const startS = measureStartsS[fromBar - 1]
  const endS = toBar < bars ? measureStartsS[toBar] : songEndS
  return { startS, endS: Math.max(endS, startS) }
}

/** Notes whose start is inside the section: from startS (with a tiny allowance) up to, not including, endS. */
export function inSection<T extends { startS: number }>(
  notes: readonly T[],
  span: LoopSpan
): T[] {
  const first = span.startS - 1e-6
  return notes.filter((note) => note.startS >= first && note.startS < span.endS)
}

const keyFor = (songId: string): string => `loop:${songId}`

/** The saved loop for a song, fitted to the song's bar count. Missing or bad data gives defaultLoop. */
export function loadLoop(storage: LoopStorage, songId: string, barCount: number): LoopSetting {
  try {
    const raw = storage.getItem(keyFor(songId))
    if (raw === null) return defaultLoop(barCount)
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return defaultLoop(barCount)
    const { on, fromBar, toBar } = parsed as { on?: unknown; fromBar?: unknown; toBar?: unknown }
    if (typeof on !== 'boolean' || typeof fromBar !== 'number' || typeof toBar !== 'number') {
      return defaultLoop(barCount)
    }
    return clampLoop({ on, fromBar, toBar }, barCount)
  } catch {
    return defaultLoop(barCount)
  }
}

/** Save the loop for a song. Storage errors are ignored. */
export function saveLoop(storage: LoopStorage, songId: string, value: LoopSetting): void {
  try {
    const setting: LoopSetting = { on: value.on, fromBar: value.fromBar, toBar: value.toBar }
    storage.setItem(keyFor(songId), JSON.stringify(setting))
  } catch {
    // Saving is a convenience; the app works without it.
  }
}
