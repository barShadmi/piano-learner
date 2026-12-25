// Score for a finished Watch or Learn run: how many notes Bar played right and on time, and
// his best run per song, mode and hands choice. Pure: no DOM, no Node APIs.

import type { HandChoice } from './hands'
import { readSetting, writeSetting, type SettingStorage } from './localSetting'
import type { MatchSummary } from './matching'
import { faster, roundWasClean, slower } from './tempo'
import { onceMoreText, type StepNote } from './practice'
import { loopBarsLabel, slipText, type SlipBars } from './slips'

/** Only Watch and Learn are scored. Listen has no score. */
export type ScoreMode = 'watch' | 'learn'

/** The score of one finished run. Timing is missing for Learn and when no note was hit. */
export interface RunScore {
  mode: ScoreMode
  /** Notes Bar was asked to play. */
  total: number
  /** Notes he played right, whatever the timing. */
  hit: number
  /**
   * Play along: hit out of total, as a whole percent. Learn waits for the right key, so every note ends up hit: there it is
   * "right first time", the notes whose first key press was right (`firstTry`) out of all notes.
   */
  pitchPercent: number
  /**
   * Learn: how many notes had the right key as their first press. Missing in a best saved before this count existed;
   * `firstTryOf` works it out from the other counts then.
   */
  firstTry?: number
  /** Notes played on time (within the on-time window). */
  onTime: number
  early: number
  late: number
  /** onTime out of hit, as a whole percent. */
  timingPercent?: number
  /** Keys pressed that were not asked for (a count of presses, not of notes). */
  wrong: number
  /** The tempo the run was played at, in percent of the written tempo. */
  tempoPercent: number
}

/**
 * Everything the result card, the result row and the finish message need after a run. Made once in usePlayRun.
 */
export interface RunResult {
  score: RunScore
  /** The best run to show: undefined when there is none yet (a run under 80% right never takes the slot). */
  best: RunScore | undefined
  isNew: boolean
  hands: HandChoice
  /** What the end of this run decided about the tempo (once more, or stepped up); undefined when nothing. */
  stepNote: StepNote | undefined
  /** True when the other hand already has a best run (80% or more, at full speed) in this mode. */
  otherHandDone: boolean
  /** True when the tempo step-up box is on. */
  auto: boolean
  /** The bar or two bars with the most slips; undefined when no note was missed and no key was wrong. */
  slips: SlipBars | undefined
  /** How many notes each hand plays in the song; missing when not known. Used for the "one hand first" step. */
  handNotes?: { right: number; left: number }
}

/** A next step Bar can apply with one button: the settings it sets together. A missing field is left as it is. */
export interface StepAction {
  /** The button text, e.g. "Try the left hand at 50% speed". */
  label: string
  hands?: HandChoice
  mode?: ScoreMode
  tempoPercent?: number
  /** True: the count of clean rounds starts again (every action changes hands, mode or tempo). */
  resetStreak: true
}

const MODES: readonly ScoreMode[] = ['watch', 'learn']
const LABEL: Record<ScoreMode, string> = { watch: 'Play along', learn: 'Learn' }

function percent(part: number, whole: number): number {
  return Math.round((100 * part) / whole)
}

/**
 * Learn: the notes whose first key press was right. A score saved before the count existed has none: each wrong key
 * spoiled at most one note, so the right notes minus the wrong keys is the most that can be said for sure.
 */
export function firstTryOf(score: Pick<RunScore, 'hit' | 'wrong' | 'firstTry'>): number {
  return score.firstTry ?? Math.max(0, score.hit - score.wrong)
}

// Learn: notes right first time out of all notes. No notes is 0.
function firstTryPercent(firstTry: number, total: number): number {
  return total === 0 ? 0 : percent(firstTry, total)
}

/**
 * The score of a finished run. Undefined when nothing was asked for. Timing is only scored for
 * Watch, and only when at least one note was hit.
 */
export function scoreRun(summary: MatchSummary & { firstTry?: number }, mode: ScoreMode, tempoPercent: number): RunScore | undefined {
  if (summary.total === 0) return undefined
  const firstTry = firstTryOf({ hit: summary.hit, wrong: summary.wrong, firstTry: summary.firstTry })
  const run: RunScore = {
    mode,
    total: summary.total,
    hit: summary.hit,
    pitchPercent: mode === 'learn' ? firstTryPercent(firstTry, summary.total) : percent(summary.hit, summary.total),
    onTime: summary.onTime,
    early: summary.early,
    late: summary.late,
    wrong: summary.wrong,
    tempoPercent
  }
  if (mode === 'learn') run.firstTry = firstTry
  if (mode === 'watch' && summary.hit > 0) run.timingPercent = percent(summary.onTime, summary.hit)
  return run
}

/**
 * The stars of a finished run, 0 to 3. They use the same percent the big number shows, and wrong keys never change them.
 * Play along: right notes and timing (a missing timing counts as 0). Learn: right first time only, timing is not scored.
 */
export function starsFor(score: RunScore): 0 | 1 | 2 | 3 {
  if (score.mode === 'learn') {
    if (score.pitchPercent >= 95) return 3
    if (score.pitchPercent >= 80) return 2
    if (score.pitchPercent >= 60) return 1
    return 0
  }
  const timing = score.timingPercent ?? 0
  if (score.pitchPercent >= 95 && timing >= 80) return 3
  if (score.pitchPercent >= 85 && timing >= 60) return 2
  if (score.pitchPercent >= 70) return 1
  return 0
}

/** The finished block in pieces: the big percent, the counts, and the smaller timing note. */
export interface ScoreParts {
  percent: string
  /** What the big percent measures when it needs saying (Learn: first-try accuracy); empty for Play along. */
  label: string
  /** The big figures with a short caption under each: Play along has notes right and on time, Learn has one. */
  figures: ReadonlyArray<{ value: string; caption: string }>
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
  const percent = `${score.pitchPercent}%`
  const label = score.mode === 'learn' ? 'Right first time' : ''
  return {
    percent,
    label,
    figures:
      score.mode === 'learn'
        ? [{ value: percent, caption: 'right first time' }]
        : [
            { value: percent, caption: 'notes right' },
            { value: `${score.timingPercent ?? 0}%`, caption: 'on time' }
          ],
    // Learn counts the first-press figure the percent comes from; Play along counts the right notes.
    counts:
      score.mode === 'learn'
        ? `Right first time: ${firstTryOf(score)} of ${score.total}. Wrong keys: ${score.wrong}.`
        : `Notes right: ${score.hit} of ${score.total}. Wrong keys: ${score.wrong}.`,
    timing
  }
}

/**
 * The first line of the narrow result row, in pieces: a star for a new best, the percent and the words. Play along and
 * Learn have the same shape: "★ 90% notes right · 70% on time", "★ 90% right first time · 2 wrong". Short enough for one line.
 */
export function rowLine(score: RunScore, isNew: boolean): { star: string; percent: string; text: string } {
  const star = isNew ? '★ ' : ''
  // The wrong keys are named only when there were some: a clean run needs no count, and the line stays short on a wide font.
  if (score.mode === 'learn') return { star, percent: `${score.pitchPercent}%`, text: ` right first time${score.wrong > 0 ? ` · ${score.wrong} wrong ${score.wrong === 1 ? 'key' : 'keys'}` : ''}` }
  return { star, percent: `${score.pitchPercent}%`, text: ` notes right · ${score.timingPercent ?? 0}% on time` }
}

const CLEAN = 'Clean run.'
const TWO_CLEAN = 'Two clean runs.'

/**
 * "Clean run." for a finished run that is clean by the step-up rule (roundWasClean), else an empty string. Also empty when the next-step sentence already
 * says it (`saysClean`), so the words are never said twice. Pass the step when it was already worked out for this render.
 */
export function cleanLine(result: RunResult, step: NextStep = nextStep(result)): string {
  return roundWasClean(result.score, result.score.mode) && !step.saysClean ? CLEAN : ''
}

const SLOWER = 'Try again a bit slower, or loop the hardest bars.'
const SLOWEST = 'Try again, or loop the hardest bars.'
// Learn waits for the right key, so a slower tempo does little: the slips are what to practise.
const LEARN_NO_SLIPS = 'Go slowly and try again.'
const REMEMBER = 'so you remember it'
const BEHIND = 'You were behind the music: press as each note reaches the keys.'
const AHEAD = 'You were ahead: wait for each note to reach the keys.'
// When every note was right the lead says it, then names the timing.
const LATE_LEAD = 'Every note right, but late. Press as each note reaches the keys.'
const EARLY_LEAD = 'Every note right, but early. Wait for each note to reach the keys.'

/**
 * One next step after a finished run, from simple rules (the counts are compared, never the rounded percents). It is
 * `nextStep` below: the sentence, a short line for the narrow row, and the button that applies it when there is one.
 * A run is clean by exactly the same rule as the tempo step-up (roundWasClean), so the card and the step-up never disagree.
 * Easy to extend: add a rule before the last line of `pickStep`.
 */
/**
 * The next step: its sentence, a short line for the narrow result row, the button that applies it (when there is one), and
 * whether the sentence starts with "Clean run." itself. The short line always fits one line of the row; the full sentence stays in
 * the card and the announcement.
 */
export interface NextStep {
  text: string
  short: string
  action?: StepAction
  saysClean: boolean
}

const OTHER_HAND_PERCENT = 50
const tempoStep = (mode: ScoreMode, percent: number): StepAction => ({ label: `Try ${percent}% speed`, mode, tempoPercent: percent, resetStreak: true })

/** True when under 60% of the notes were right (counts compared): Play along by right notes, Learn by right first time. */
export function belowSixty(score: Pick<RunScore, 'mode' | 'total' | 'hit' | 'wrong' | 'firstTry'>): boolean {
  const right = score.mode === 'learn' ? firstTryOf(score) : score.hit
  return right * 10 < score.total * 6
}

/**
 * The hand to try first when both hands went badly: always the right hand (the melody), whatever the left hand's count. Not
 * offered when a hand has no notes: the song is then one-handed and "both" already is that hand.
 */
function oneHandFirst(handNotes: RunResult['handNotes']): HandChoice | undefined {
  if (handNotes === undefined) return 'right'
  return handNotes.right === 0 || handNotes.left === 0 ? undefined : 'right'
}

/** Play along: names being behind or ahead when that is what most notes were; '' when neither. */
function timingAdvice(score: RunScore): 'late' | 'early' | '' {
  if (score.late * 2 >= score.hit && score.late > score.early) return 'late'
  if (score.early * 2 >= score.hit && score.early > score.late) return 'early'
  return ''
}

export function nextStep(result: RunResult): NextStep {
  const step = pickStep(result)
  return { ...step, saysClean: step.text.startsWith(CLEAN) || step.text.startsWith(TWO_CLEAN) }
}

function pickStep(result: RunResult): { text: string; short: string; action?: StepAction } {
  const { score, hands, stepNote, otherHandDone, auto } = result
  const mode = score.mode
  const good = roundWasClean(score, mode)
  if (!good) {
    const poorHand = hands === 'both' && belowSixty(score) ? oneHandFirst(result.handNotes) : undefined
    if (poorHand !== undefined) {
      return {
        text: 'Try one hand first.',
        short: 'Try one hand first.',
        action: { label: `Learn the ${poorHand} hand at ${OTHER_HAND_PERCENT}% speed`, hands: poorHand, mode: 'learn', tempoPercent: OTHER_HAND_PERCENT, resetStreak: true }
      }
    }
    const everyNoteRight = score.hit === score.total && score.wrong <= 1
    if (mode === 'learn') {
      if (everyNoteRight) return { text: 'Almost clean. Once more with no wrong keys.', short: 'Almost clean: once more.' }
      // The slip bars are named only for a run that was mostly right (under 60% the advice is one hand, above).
      // The short line names the same bars as the Loop button beside it ("Loop bar 5, slowly."), so it fits one row line.
      return {
        text: result.slips === undefined ? LEARN_NO_SLIPS : `${loopBarsLabel(result.slips)} and go slowly.`,
        short: result.slips === undefined ? LEARN_NO_SLIPS : `${loopBarsLabel(result.slips)}, slowly.`
      }
    }
    if (everyNoteRight) {
      // Every note right: the timing decides. Nearly there (60% of the notes on time) needs one more go at this speed.
      if (score.onTime * 10 >= score.hit * 6) return { text: 'Almost clean. Once more at this speed.', short: 'Once more at this speed.' }
      const advice = timingAdvice(score)
      const when = advice === 'late' ? 'Behind the music' : advice === 'early' ? 'Ahead of the music' : 'Timing'
      const lead = advice === 'late' ? LATE_LEAD : advice === 'early' ? EARLY_LEAD : 'Every note right. Now the timing:'
      if (score.tempoPercent <= 25) return { text: `${lead} ${advice === '' ? 'count' : 'Count'} the beats.`, short: `${when}: count the beats.` }
      const percent = slower(score.tempoPercent)
      return { text: `${lead} ${advice === '' ? 'try' : 'Try'} ${percent}% speed and count the beats.`, short: `${when}: try ${percent}% speed.`, action: tempoStep(mode, percent) }
    }
    if (score.tempoPercent <= 25) return { text: SLOWEST, short: 'Try again.' }
    // A poor Play along run (under 60% right) names the slower step.
    if (score.hit * 10 < score.total * 6) {
      const percent = slower(score.tempoPercent)
      return { text: `Try ${percent}% speed next.`, short: `Try ${percent}% speed next.`, action: tempoStep(mode, percent) }
    }
    // Mostly right but not on time: name being behind or ahead first, then the slower step with its button.
    const advice = timingAdvice(score)
    const named = advice === 'late' ? `${BEHIND} ` : advice === 'early' ? `${AHEAD} ` : ''
    return { text: `${named}${SLOWER}`, short: 'Try again, a bit slower.', action: tempoStep(mode, slower(score.tempoPercent)) }
  }
  if (score.tempoPercent < 100) {
    // The run's own step note decides: once more, or stepped up. With no note (the step-up box is off, or Bar changed the
    // tempo during the run) nothing steps up by itself, so no promise.
    if (auto && stepNote?.kind === 'once-more') return { text: onceMoreText(score.tempoPercent, 'run'), short: 'Clean run. Once more.' }
    if (auto && stepNote?.kind === 'stepped-up') {
      const now = `${TWO_CLEAN} Speed is now ${faster(score.tempoPercent)}%.`
      return { text: now, short: now }
    }
    const percent = faster(score.tempoPercent)
    return { text: `Clean run. Try ${percent}% speed when you're ready.`, short: `Clean run. Try ${percent}% speed.`, action: tempoStep(mode, percent) }
  }
  if (score.hit === score.total) {
    // One hand at full speed: the other hand next, or both together when the other hand is already learned.
    if (hands !== 'both') {
      if (otherHandDone) {
        return { text: 'Now try both hands together.', short: 'Now try both hands together.', action: { label: `Both hands at ${OTHER_HAND_PERCENT}% speed`, hands: 'both', mode, tempoPercent: OTHER_HAND_PERCENT, resetStreak: true } }
      }
      const other = hands === 'right' ? 'left' : 'right'
      return { text: `Try the ${other} hand.`, short: `Try the ${other} hand.`, action: { label: `Try the ${other} hand at ${OTHER_HAND_PERCENT}% speed`, hands: other, mode, tempoPercent: OTHER_HAND_PERCENT, resetStreak: true } }
    }
    // Both hands at full speed: Learn points on to Play along, Play along says to play it once more.
    if (mode === 'learn') return { text: 'Now try Play along at 50% speed.', short: 'Now try Play along.', action: { label: 'Play along at 50% speed', mode: 'watch', tempoPercent: OTHER_HAND_PERCENT, resetStreak: true } }
    return { text: `Play it once more ${REMEMBER}.`, short: 'Play it once more.' }
  }
  // Not every note right: only both hands in Play along may "lock it in"; otherwise move the ladder on.
  if (hands !== 'both') return otherHandDone ? { text: 'Once more, then try both hands together.', short: 'Once more, then both hands.' } : { text: 'Once more, then try the other hand.', short: 'Once more, then switch hands.' }
  if (mode === 'learn') return { text: 'Once more with every note right.', short: 'Once more, every note right.' }
  return { text: `Nice. Play it once more ${REMEMBER}.`, short: 'Nice. Play it once more.' }
}

/** The one message read out at the finish: the same words as the card, plus the tempo step-up note when there is one. */
export function finishAnnouncement(result: RunResult): string {
  const { score, best, isNew, hands, slips } = result
  const parts = scoreParts(score)
  const step = nextStep(result)
  const next = step.text
  // Learn ties the percent to the counts it comes from; Play along keeps "Notes right: X of Y".
  const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`
  const head =
    score.mode === 'learn'
      ? [`${parts.percent} ${parts.label.toLowerCase()}: ${firstTryOf(score)} of ${plural(score.total, 'note')}, ${plural(score.wrong, 'wrong key')}.`]
      : [`${parts.percent}.`, parts.counts]
  const text = [
    'Song finished.',
    ...head,
    cleanLine(result, step),
    slips === undefined ? '' : slipText(slips),
    parts.timing,
    bestText(best, isNew, hands, score.mode),
    next
  ]
    .filter((bit) => bit !== '')
    .join(' ')
  // Both step notes are also the next-step line (the once-more note, or "Two clean runs. Speed is now N%."): say it once.
  return text
}

/**
 * A run can be a best run only with at least 80 percent right (counts compared, never the rounded percent). Play along:
 * right notes out of the notes asked for, and at least 60 percent of those on time. Learn: the notes right first time out of all notes.
 */
export function meetsBestBar(score: RunScore): boolean {
  if (score.mode === 'learn') return score.total > 0 && firstTryOf(score) * 10 >= score.total * 8
  return score.hit * 10 >= score.total * 8 && score.onTime * 10 >= score.hit * 6
}

/**
 * True when run a is better than run b. A run under 80% right is never better; any run of 80% or more beats a stored
 * best that is under 80%. Otherwise: a higher tempo, then more right notes, then a higher timing
 * percent (a missing one counts as 0), then fewer wrong keys. A tie is not better.
 */
export function isBetter(a: RunScore, b: RunScore): boolean {
  if (!meetsBestBar(a)) return false
  if (!meetsBestBar(b)) return true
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
  if (v.firstTry !== undefined && (!isCount(v.firstTry) || v.firstTry > v.total)) return false
  return true
}

/** The best saved run of a song in a mode with a hands choice. Missing or bad data gives undefined. */
export function loadBest(storage: SettingStorage, songId: string, mode: ScoreMode, hands: HandChoice): RunScore | undefined {
  return readSetting<RunScore>(storage, keyFor(songId, mode, hands), (parsed) => {
    if (!isStoredScore(parsed) || parsed.mode !== mode) return undefined
    // A Learn best holds its first-try count (or, from an older version, none): the percent is worked out again from it.
    const firstTry = firstTryOf(parsed)
    const best: RunScore = {
      mode: parsed.mode,
      total: parsed.total,
      hit: parsed.hit,
      pitchPercent: parsed.mode === 'learn' ? firstTryPercent(firstTry, parsed.total) : parsed.pitchPercent,
      onTime: parsed.onTime,
      early: parsed.early,
      late: parsed.late,
      wrong: parsed.wrong,
      tempoPercent: parsed.tempoPercent
    }
    if (parsed.mode === 'learn') best.firstTry = firstTry
    if (parsed.timingPercent !== undefined) best.timingPercent = parsed.timingPercent
    // A best under the bar (Learn by the first-try rule, Play along by right notes and timing) is no best.
    if (!meetsBestBar(best)) return undefined
    return best
  })
}

/** Save the best run of a song in the run's mode and hands choice. Storage errors are ignored. */
export function saveBest(storage: SettingStorage, songId: string, score: RunScore, hands: HandChoice): void {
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
  if (score.firstTry !== undefined) stored.firstTry = score.firstTry
  if (score.timingPercent !== undefined) stored.timingPercent = score.timingPercent
  writeSetting(storage, keyFor(songId, score.mode, hands), stored)
}

/** The line that shows a best run. isNew says it beat the old best. */
export function bestText(best: RunScore | undefined, isNew: boolean, hands: HandChoice, mode: ScoreMode): string {
  const right = mode === 'learn' ? 'right first time' : 'notes right'
  if (best === undefined) return `Best run: none yet (needs 80% ${right}${mode === 'learn' ? '' : ' and 60% on time'}).`
  const timing = best.mode === 'watch' ? `, ${best.timingPercent ?? 0}% on time` : ''
  const body = `${best.pitchPercent}% ${right}${timing}, at ${best.tempoPercent}% speed.`
  const only = hands === 'both' ? '' : `${hands} hand only`
  if (isNew) return `New best${only === '' ? '' : ` (${only})`}! ${body}`
  return `Best ${LABEL[best.mode]} run${only === '' ? '' : `, ${only}`}: ${body}`
}
