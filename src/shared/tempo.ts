// Tempo rules for Watch, Learn and Listen: the speed steps, the step-up after a good run,
// and saving the choice per song. Pure: no DOM, no Node APIs.

import { readSetting, readText, writeSetting, type SettingStorage } from './localSetting'

/** The speeds Bar can pick, in percent of the written tempo. */
export const TEMPO_STEPS = [25, 40, 50, 60, 70, 80, 90, 100] as const

/** A new song starts at half speed, so a beginner's first run is slow. The step-up box is on by default. */
export const DEFAULT_TEMPO = 50

/** The part of a finished run the step-up rule looks at. */
export interface RunSummary {
  /** Notes Bar was asked to play. */
  total: number
  /** Notes he played in time. */
  hit: number
  /** Keys he pressed that were not asked for. */
  wrong: number
  /** Notes hit within the on-time window. Only Play along looks at it. */
  onTime?: number
}

/** What is remembered per song. */
export interface TempoSetting {
  percent: number
  auto: boolean
}

/** The part of localStorage we use. Any object with these two methods works. */
export type TempoStorage = SettingStorage

const DEFAULT_SETTING: TempoSetting = { percent: DEFAULT_TEMPO, auto: true }

/** The step closest to a number. Anything that is not finite gives the default. A tie goes to the lower step. */
export function nearestTempo(percent: number): number {
  if (!Number.isFinite(percent)) return DEFAULT_TEMPO
  const clamped = Math.min(Math.max(percent, TEMPO_STEPS[0]), TEMPO_STEPS[TEMPO_STEPS.length - 1])
  let best: number = TEMPO_STEPS[0]
  for (const step of TEMPO_STEPS) {
    if (Math.abs(step - clamped) < Math.abs(best - clamped)) best = step
  }
  return best
}

/** The next step down from a speed. Stays at the first step. */
export function slower(percent: number): number {
  const current = nearestTempo(percent)
  const index = TEMPO_STEPS.indexOf(current as (typeof TEMPO_STEPS)[number])
  return TEMPO_STEPS[Math.max(0, index - 1)]
}

/** The next step up from a speed. Stays at the last step. */
export function faster(percent: number): number {
  const current = nearestTempo(percent)
  const index = TEMPO_STEPS.indexOf(current as (typeof TEMPO_STEPS)[number])
  return TEMPO_STEPS[Math.min(TEMPO_STEPS.length - 1, index + 1)]
}

/** Clock speed for a tempo: 100 percent is 1, 50 percent is 0.5. */
export function speedOf(percent: number): number {
  return percent / 100
}

/**
 * A run went well when at least 90 percent of the notes were hit and Bar had at most one slip
 * per ten notes, with at least one allowed (so a 5-note run may have 1 wrong key).
 * Any negative or non-finite count, or no notes at all, is not a good run.
 * Integer arithmetic only: wrong * 10 <= max(10, total) is wrong <= max(1, total / 10).
 */
export function wentWell(summary: RunSummary): boolean {
  const { total, hit, wrong } = summary
  const counts = [total, hit, wrong]
  if (!counts.every((n) => Number.isFinite(n) && n >= 0)) return false
  if (total <= 0) return false
  return hit * 10 >= total * 9 && wrong * 10 <= Math.max(10, total)
}

/** Clean rounds in a row before the tempo steps up. */
export const CLEAN_ROUNDS_TO_STEP_UP = 2

/**
 * A clean round: wentWell, and in Play along also at least 70 percent of the hit notes on time (counts compared).
 * No wrong key at all.
 */
export function roundWasClean(summary: RunSummary, mode: 'watch' | 'learn'): boolean {
  if (!wentWell(summary)) return false
  // A clean round has no wrong key (so a section of 4 notes or fewer allows no slip either).
  if (summary.wrong !== 0) return false
  if (mode === 'watch') {
    const onTime = summary.onTime
    if (onTime === undefined || !Number.isFinite(onTime) || onTime < 0) return false
    return onTime * 10 >= summary.hit * 7
  }
  return true
}

/**
 * The next step after a run, or undefined when the tempo should stay as it is.
 * The percent is snapped to a step first, so 56 counts as 50 and the next step is 60.
 * A non-finite percent never steps up. `streak` is the clean rounds in a row including this one: the tempo steps up
 * only from the second (the default assumes it, so a caller that keeps no count behaves as before).
 */
export function stepUpAfterRun(
  percent: number,
  summary: RunSummary,
  auto: boolean,
  mode: 'watch' | 'learn' = 'learn',
  streak: number = CLEAN_ROUNDS_TO_STEP_UP
): number | undefined {
  if (!auto || !Number.isFinite(percent) || !roundWasClean(summary, mode)) return undefined
  if (streak < CLEAN_ROUNDS_TO_STEP_UP) return undefined
  const snapped = nearestTempo(percent)
  const last = TEMPO_STEPS[TEMPO_STEPS.length - 1]
  if (snapped >= last) return undefined
  const index = TEMPO_STEPS.indexOf(snapped as (typeof TEMPO_STEPS)[number])
  return TEMPO_STEPS[index + 1]
}

const keyFor = (songId: string): string => `tempo:${songId}`

/** The saved tempo for a song. Missing or bad data gives the default (50 percent) and auto on. */
export function loadTempo(storage: TempoStorage, songId: string): TempoSetting {
  const saved = readSetting<TempoSetting>(storage, keyFor(songId), (parsed) => {
    if (typeof parsed !== 'object' || parsed === null) return undefined
    const { percent, auto } = parsed as { percent?: unknown; auto?: unknown }
    if (typeof percent !== 'number' || typeof auto !== 'boolean') return undefined
    return { percent: nearestTempo(percent), auto }
  })
  return saved ?? { ...DEFAULT_SETTING }
}

/** Save the tempo for a song. Storage errors are ignored. */
export function saveTempo(storage: TempoStorage, songId: string, value: TempoSetting): void {
  const setting: TempoSetting = { percent: nearestTempo(value.percent), auto: value.auto }
  writeSetting(storage, keyFor(songId), setting)
}

/** True when a tempo setting has been saved for the song. Storage that cannot be read counts as not saved. */
export function hasSavedTempo(storage: TempoStorage, songId: string): boolean {
  return readText(storage, keyFor(songId)) !== null
}
