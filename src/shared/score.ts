// Score for a finished Watch or Learn run: how many notes Bar played right and on time, and
// his best run per song, mode and hands choice. Pure: no DOM, no Node APIs.

import type { HandChoice } from './hands'
import { readSetting, writeSetting, type SettingStorage } from './localSetting'
import type { MatchSummary } from './matching'
import { faster } from './tempo'

/** Only Watch and Learn are scored. Listen has no score. */
export type ScoreMode = 'watch' | 'learn'

/** The score of one finished run. Timing is missing for Learn and when no note was hit. */
export interface RunScore {
  mode: ScoreMode
  /** Notes Bar was asked to play. */
  total: number
  /** Notes he played right, whatever the timing. */
  hit: number
  /** hit out of total, as a whole percent. */
  pitchPercent: number
  /** Notes played on time (within the on-time window). */
  onTime: number
  early: number
  late: number
  /** onTime out of hit, as a whole percent. */
  timingPercent?: number
  /** Keys pressed that were not asked for. */
  wrong: number
  /** The tempo the run was played at, in percent of the written tempo. */
  tempoPercent: number
}

/** The part of localStorage we use. Any object with these two methods works. */
export type ScoreStorage = SettingStorage

const MODES: readonly ScoreMode[] = ['watch', 'learn']
const LABEL: Record<ScoreMode, string> = { watch: 'Play along', learn: 'Learn' }

function percent(part: number, whole: number): number {
  return Math.round((100 * part) / whole)
}

/**
 * The score of a finished run. Undefined when nothing was asked for. Timing is only scored for
 * Watch, and only when at least one note was hit.
 */
export function scoreRun(summary: MatchSummary, mode: ScoreMode, tempoPercent: number): RunScore | undefined {
  if (summary.total === 0) return undefined
  const run: RunScore = {
    mode,
    total: summary.total,
    hit: summary.hit,
    pitchPercent: percent(summary.hit, summary.total),
    onTime: summary.onTime,
    early: summary.early,
    late: summary.late,
    wrong: summary.wrong,
    tempoPercent
  }
  if (mode === 'watch' && summary.hit > 0) run.timingPercent = percent(summary.onTime, summary.hit)
  return run
}

/** The finished line shown at the end of a run. */
export function scoreText(score: RunScore): string {
  const right = `Right notes: ${score.hit} of ${score.total} (${score.pitchPercent}%).`
  if (score.mode === 'learn') {
    return `Finished. ${right} Wrong keys: ${score.wrong}. Learn waits for you, so timing is not scored.`
  }
  const timing =
    score.hit === 0
      ? 'On time: none played.'
      : `On time: ${score.onTime} of ${score.hit} (${score.timingPercent ?? 0}%). Early ${score.early}, late ${score.late}.`
  return `Finished. ${right} ${timing} Wrong keys: ${score.wrong}.`
}

/** The finished block in pieces: the big percent, the counts, and the smaller timing note. */
export interface ScoreParts {
  percent: string
  counts: string
  timing: string
}

export function scoreParts(score: RunScore): ScoreParts {
  const timing =
    score.mode === 'learn'
      ? 'Learn waits for you, so timing is not scored.'
      : score.hit === 0
        ? 'On time: none played.'
        : `On time: ${score.onTime} of ${score.hit} (${score.timingPercent ?? 0}%). Early ${score.early}, late ${score.late}.`
  return {
    percent: `${score.pitchPercent}%`,
    counts: `Right notes: ${score.hit} of ${score.total}. Wrong keys: ${score.wrong}.`,
    timing
  }
}

/**
 * One next step after a finished run, from simple rules. Easy to extend: add a rule before the last line
 * (for example "loop the bars with the most slips", step C4).
 */
export function nextStepText(score: RunScore, hands: HandChoice): string {
  if (score.pitchPercent < 90) return 'Try again a bit slower, or loop the hardest bars.'
  if (score.pitchPercent === 100) {
    if (score.tempoPercent < 100) return `Try ${faster(score.tempoPercent)}% speed.`
    // One hand at full speed: the other hand next (the right hand is usually learned first), then both together.
    if (hands === 'right') return 'Try the other hand.'
    if (hands === 'left') return 'Try both hands.'
  }
  return 'Nice. Play it once more to lock it in.'
}

/**
 * True when run a is better than run b: a higher tempo, then more right notes, then a higher timing
 * percent (a missing one counts as 0), then fewer wrong keys. A tie is not better.
 */
export function isBetter(a: RunScore, b: RunScore): boolean {
  if (a.tempoPercent !== b.tempoPercent) return a.tempoPercent > b.tempoPercent
  if (a.pitchPercent !== b.pitchPercent) return a.pitchPercent > b.pitchPercent
  const timingA = a.timingPercent ?? 0
  const timingB = b.timingPercent ?? 0
  if (timingA !== timingB) return timingA > timingB
  return a.wrong < b.wrong
}

// The old key score:<songId>:<mode> is no longer read.
const keyFor = (songId: string, mode: ScoreMode, hands: HandChoice): string => `score:${songId}:${mode}:${hands}`

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function isPercent(value: unknown): value is number {
  return isCount(value) && value <= 100
}

// Checks every field of a stored score. Anything off gives false, so the whole score is dropped.
function isStoredScore(value: unknown): value is RunScore {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  if (!MODES.includes(v.mode as ScoreMode)) return false
  if (!isCount(v.total) || !isCount(v.hit) || v.hit > v.total) return false
  if (!isPercent(v.pitchPercent) || !isPercent(v.tempoPercent)) return false
  if (!isCount(v.onTime) || !isCount(v.early) || !isCount(v.late) || !isCount(v.wrong)) return false
  if (v.timingPercent !== undefined && !isPercent(v.timingPercent)) return false
  return true
}

/** The best saved run of a song in a mode with a hands choice. Missing or bad data gives undefined. */
export function loadBest(storage: ScoreStorage, songId: string, mode: ScoreMode, hands: HandChoice): RunScore | undefined {
  return readSetting<RunScore>(storage, keyFor(songId, mode, hands), (parsed) => {
    if (!isStoredScore(parsed) || parsed.mode !== mode) return undefined
    const best: RunScore = {
      mode: parsed.mode,
      total: parsed.total,
      hit: parsed.hit,
      pitchPercent: parsed.pitchPercent,
      onTime: parsed.onTime,
      early: parsed.early,
      late: parsed.late,
      wrong: parsed.wrong,
      tempoPercent: parsed.tempoPercent
    }
    if (parsed.timingPercent !== undefined) best.timingPercent = parsed.timingPercent
    return best
  })
}

/** Save the best run of a song in the run's mode and hands choice. Storage errors are ignored. */
export function saveBest(storage: ScoreStorage, songId: string, score: RunScore, hands: HandChoice): void {
  const stored: RunScore = {
    mode: score.mode,
    total: score.total,
    hit: score.hit,
    pitchPercent: score.pitchPercent,
    onTime: score.onTime,
    early: score.early,
    late: score.late,
    wrong: score.wrong,
    tempoPercent: score.tempoPercent
  }
  if (score.timingPercent !== undefined) stored.timingPercent = score.timingPercent
  writeSetting(storage, keyFor(songId, score.mode, hands), stored)
}

/** The line that shows a best run. isNew says it beat the old best. */
export function bestText(best: RunScore, isNew: boolean, hands: HandChoice): string {
  const timing = best.mode === 'watch' ? `, ${best.timingPercent ?? 0}% on time` : ''
  const body = `${best.pitchPercent}% right${timing}, at ${best.tempoPercent}% speed.`
  const only = hands === 'both' ? '' : `${hands} hand only`
  if (isNew) return `New best${only === '' ? '' : ` (${only})`}! ${body}`
  return `Best ${LABEL[best.mode]} run${only === '' ? '' : `, ${only}`}: ${body}`
}
