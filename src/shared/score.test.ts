import { describe, expect, it } from 'vitest'
import type { SettingStorage } from './localSetting'
import type { HandChoice } from './hands'
import type { MatchSummary } from './matching'
import type { StepNote } from './practice'
import {
  bestText as bestTextReal,
  belowSixty,
  cleanLine,
  rowLine,
  finishAnnouncement,
  isBetter,
  meetsBestBar,
  nextStep,
  scoreParts,
  loadBest,
  saveBest,
  scoreRun,
  starsFor,
  type RunResult,
  type RunScore,
  type ScoreMode
} from './score'

/** The real functions take every argument. These fill in the usual ones, so each test names only what it is about. */
const STEPPED: StepNote = { kind: 'stepped-up', percent: 60, unit: 'run' }
const ONCE_MORE: StepNote = { kind: 'once-more', percent: 50, unit: 'run' }
/** A RunResult with the usual values; each test names only what it is about. */
const runResult = (over: Partial<RunResult> & { score: RunScore }): RunResult => ({
  best: undefined,
  isNew: false,
  hands: 'both',
  stepNote: undefined,
  otherHandDone: false,
  auto: true,
  slips: undefined,
  ...over
})
const bestText = (best: RunScore | undefined, isNew: boolean, hands: HandChoice, mode: ScoreMode = best?.mode ?? 'watch'): string =>
  bestTextReal(best, isNew, hands, mode)

/** A storage that keeps values in a Map, like localStorage would. */
function memoryStorage(initial: Record<string, string> = {}): SettingStorage & {
  data: Map<string, string>
} {
  const data = new Map(Object.entries(initial))
  return {
    data,
    getItem: (key) => (data.has(key) ? (data.get(key) as string) : null),
    setItem: (key, value) => {
      data.set(key, value)
    }
  }
}

/** A storage where every call throws, like a locked-down browser profile. */
const brokenStorage: SettingStorage = {
  getItem: () => {
    throw new Error('no storage')
  },
  setItem: () => {
    throw new Error('no storage')
  }
}

/** A finished Watch run: 14 notes, 12 right, 10 of those on time, 1 wrong key. */
function watchSummary(over: Partial<MatchSummary> = {}): MatchSummary {
  return {
    total: 14,
    hit: 12,
    onTime: 10,
    early: 1,
    late: 1,
    missed: 2,
    wrong: 1,
    waiting: 0,
    ...over
  }
}

/**
 * A finished Learn run: 14 notes, all right, 2 wrong keys. `firstTry` is the count of notes whose first key press was
 * right; unless a test names it, it is the notes minus the wrong keys (each wrong key spoils one note).
 */
function learnSummary(over: Partial<MatchSummary> & { firstTry?: number } = {}): MatchSummary & { firstTry: number } {
  const base = {
    total: 14,
    hit: 14,
    onTime: 14,
    early: 0,
    late: 0,
    missed: 0,
    wrong: 2,
    waiting: 0,
    ...over
  }
  return { ...base, firstTry: over.firstTry ?? Math.max(0, base.hit - base.wrong) }
}

/** A stored or compared run score, with every field set. */
function score(over: Partial<RunScore> = {}): RunScore {
  return {
    mode: 'watch',
    total: 14,
    hit: 13,
    pitchPercent: 92,
    onTime: 10,
    early: 2,
    late: 1,
    timingPercent: 80,
    wrong: 1,
    tempoPercent: 70,
    ...over
  }
}

describe('scoreRun', () => {
  it('gives undefined when the run had no notes to play', () => {
    expect(scoreRun(watchSummary({ total: 0, hit: 0, onTime: 0, early: 0, late: 0 }), 'watch', 70)).toBeUndefined()
  })

  it('works out the pitch and timing percents of a Watch run', () => {
    expect(scoreRun(watchSummary(), 'watch', 70)).toEqual({
      mode: 'watch',
      total: 14,
      hit: 12,
      pitchPercent: 86,
      onTime: 10,
      early: 1,
      late: 1,
      timingPercent: 83,
      wrong: 1,
      tempoPercent: 70
    })
  })

  it('rounds the percents to the nearest whole number', () => {
    // 1 of 3 is 33.3 percent and 2 of 3 is 66.7 percent.
    const run = scoreRun(watchSummary({ total: 3, hit: 2, onTime: 1, early: 1, late: 0, missed: 1 }), 'watch', 100)
    expect(run?.pitchPercent).toBe(67)
    expect(run?.timingPercent).toBe(50)
  })

  it('has no timing percent for a Learn run, even when notes were hit', () => {
    const run = scoreRun(learnSummary({ wrong: 0 }), 'learn', 100)
    expect(run?.pitchPercent).toBe(100)
    expect(run?.timingPercent).toBeUndefined()
  })

  it('Learn percent is the notes right first time out of all notes', () => {
    expect(scoreRun(learnSummary({ total: 8, hit: 8, wrong: 37, firstTry: 0 }), 'learn', 100)?.pitchPercent).toBe(0)
    expect(scoreRun(learnSummary({ total: 8, hit: 8, wrong: 0, firstTry: 8 }), 'learn', 100)?.pitchPercent).toBe(100)
    expect(scoreRun(learnSummary({ total: 8, hit: 8, wrong: 1, firstTry: 7 }), 'learn', 100)?.pitchPercent).toBe(88)
  })

  it('Learn percent is the notes whose first key press was right out of all notes, not a count of key presses', () => {
    // 8 notes, 6 of them right the first time; one of the other two took 30 wrong keys.
    const run = scoreRun(learnSummary({ total: 8, hit: 8, wrong: 31, firstTry: 6 }), 'learn', 100)!
    expect(run.pitchPercent).toBe(75)
    expect(run.firstTry).toBe(6)
    expect(run.wrong).toBe(31)
    // Five wrong keys on one note spoil that note only.
    expect(scoreRun(learnSummary({ total: 8, hit: 8, wrong: 5, firstTry: 7 }), 'learn', 100)?.pitchPercent).toBe(88)
  })

  it('Learn with nothing right and nothing wrong is 0%, not a division by zero', () => {
    expect(scoreRun(learnSummary({ total: 8, hit: 0, wrong: 0 }), 'learn', 100)?.pitchPercent).toBe(0)
  })

  it('Play along percent is still right notes out of notes asked for', () => {
    expect(scoreRun(watchSummary({ total: 8, hit: 6, wrong: 30 }), 'watch', 100)?.pitchPercent).toBe(75)
  })

  it('has no timing percent when no note was hit', () => {
    const run = scoreRun(watchSummary({ hit: 0, onTime: 0, early: 0, late: 0, missed: 14 }), 'watch', 70)
    expect(run?.pitchPercent).toBe(0)
    expect(run?.timingPercent).toBeUndefined()
  })
})

describe('finishAnnouncement', () => {
  it('reads the finish, percent, counts, timing, best and next step as one message', () => {
    const run = scoreRun(learnSummary({ wrong: 0 }), 'learn', 100)!
    expect(finishAnnouncement(runResult({ score: run, best: run, isNew: true, hands: 'right' }))).toBe(
      'Song finished. 100% right first time: 14 of 14 notes, 0 wrong keys. Clean run. Learn waits for you, so timing is not scored. ' +
        'New best (right hand only)! 100% right first time, at 100% speed. Try the left hand.'
    )
  })

  it('adds the step-up message to the same announcement', () => {
    const run = scoreRun(learnSummary({ wrong: 0 }), 'learn', 50)!
    expect(finishAnnouncement(runResult({ score: run, best: run, hands: 'both', stepNote: STEPPED }))).toMatch(
      /Two clean runs\. Speed is now 60%\.$/
    )
  })
})

describe('best run needs 80% right', () => {
  it('compares counts: 8 of 10 qualifies, 7 of 10 does not, 159 of 200 does not', () => {
    expect(meetsBestBar(score({ total: 10, hit: 8, pitchPercent: 80, onTime: 8 }))).toBe(true)
    expect(meetsBestBar(score({ total: 10, hit: 7, pitchPercent: 70 }))).toBe(false)
    expect(meetsBestBar(score({ total: 200, hit: 159, pitchPercent: 80 }))).toBe(false)
    expect(meetsBestBar(score({ total: 200, hit: 160, pitchPercent: 80, onTime: 160 }))).toBe(true)
  })

  it('Learn counts notes right first time: 8 of 10 qualifies, 7 of 10 does not, however many wrong keys', () => {
    const learn = (firstTry: number, wrong: number): RunScore => score({ mode: 'learn', total: 10, hit: 10, firstTry, wrong, timingPercent: undefined })
    expect(meetsBestBar(learn(10, 0))).toBe(true)
    expect(meetsBestBar(learn(8, 2))).toBe(true)
    expect(meetsBestBar(learn(8, 40))).toBe(true)
    expect(meetsBestBar(learn(7, 3))).toBe(false)
    expect(meetsBestBar(learn(0, 37))).toBe(false)
  })

  it('a Learn run with 37 wrong keys is never better and takes no best', () => {
    const run = scoreRun(learnSummary({ total: 8, hit: 8, wrong: 37 }), 'learn', 100)!
    expect(meetsBestBar(run)).toBe(false)
    expect(isBetter(run, score({ mode: 'learn', timingPercent: undefined, tempoPercent: 50 }))).toBe(false)
  })

  it('a stored Learn best with a first-try count loads with the percent worked out from it', () => {
    const stored = { mode: 'learn', total: 20, hit: 20, firstTry: 18, pitchPercent: 100, onTime: 20, early: 0, late: 0, wrong: 9, tempoPercent: 100 }
    const storage = memoryStorage({ 'score:song-1:learn:both': JSON.stringify(stored) })
    expect(loadBest(storage, 'song-1', 'learn', 'both')).toEqual({ ...stored, pitchPercent: 90 })
  })

  it('a stored Learn best whose first-try count is under the 80% bar loads as no best', () => {
    const stored = { mode: 'learn', total: 20, hit: 20, firstTry: 15, pitchPercent: 100, onTime: 20, early: 0, late: 0, wrong: 5, tempoPercent: 100 }
    const storage = memoryStorage({ 'score:song-1:learn:both': JSON.stringify(stored) })
    expect(loadBest(storage, 'song-1', 'learn', 'both')).toBeUndefined()
  })

  it('a stored Learn best with a first-try count above the notes is bad data and is dropped', () => {
    const stored = { mode: 'learn', total: 20, hit: 20, firstTry: 21, pitchPercent: 100, onTime: 20, early: 0, late: 0, wrong: 0, tempoPercent: 100 }
    const storage = memoryStorage({ 'score:song-1:learn:both': JSON.stringify(stored) })
    expect(loadBest(storage, 'song-1', 'learn', 'both')).toBeUndefined()
  })

  it('an old stored Learn best of 20/20 with 4 wrong (no first-try count) is worked out as 16 first-try notes: 80%, and a clean run beats it', () => {
    const old = { mode: 'learn', total: 20, hit: 20, pitchPercent: 100, onTime: 20, early: 0, late: 0, wrong: 4, tempoPercent: 100 }
    const storage = memoryStorage({ 'score:song-1:learn:both': JSON.stringify(old) })
    const loaded = loadBest(storage, 'song-1', 'learn', 'both')
    expect(loaded).toEqual({ ...old, firstTry: 16, pitchPercent: 80 })
    const clean = scoreRun(learnSummary({ total: 20, hit: 20, wrong: 0 }), 'learn', 100)!
    expect(isBetter(clean, loaded!)).toBe(true)
  })

  it('an old stored Learn best with 37 wrong keys is under the 80% bar, so it loads as no best', () => {
    const old = { mode: 'learn', total: 8, hit: 8, pitchPercent: 100, onTime: 8, early: 0, late: 0, wrong: 37, tempoPercent: 100 }
    const storage = memoryStorage({ 'score:song-1:learn:both': JSON.stringify(old) })
    expect(loadBest(storage, 'song-1', 'learn', 'both')).toBeUndefined()
  })

  it('Learn with nothing right and nothing wrong is not a best', () => {
    expect(meetsBestBar(score({ mode: 'learn', total: 8, hit: 0, wrong: 0, timingPercent: undefined }))).toBe(false)
  })

  it('a run under 80% is never better, even at a higher tempo', () => {
    expect(isBetter(score({ total: 10, hit: 7, pitchPercent: 70, tempoPercent: 100 }), score({ tempoPercent: 50 }))).toBe(false)
  })

  it('a run of 80% or more replaces a stored best that is under 80%', () => {
    expect(isBetter(score({ tempoPercent: 50 }), score({ total: 10, hit: 3, pitchPercent: 30, tempoPercent: 100 }))).toBe(true)
  })

  it('Play along also needs 60% of the right notes on time: 100% right and 0% on time is not a best', () => {
    const offBeat = score({ total: 10, hit: 10, pitchPercent: 100, onTime: 0, early: 5, late: 5, timingPercent: 0 })
    expect(meetsBestBar(offBeat)).toBe(false)
    expect(meetsBestBar(score({ total: 10, hit: 10, pitchPercent: 100, onTime: 6, timingPercent: 60 }))).toBe(true)
    expect(meetsBestBar(score({ total: 10, hit: 10, pitchPercent: 100, onTime: 5, timingPercent: 50 }))).toBe(false)
  })

  it('a 100% right, 0% on time run never ranks over a run that was on time', () => {
    const offBeat = score({ total: 10, hit: 10, pitchPercent: 100, onTime: 0, timingPercent: 0, wrong: 0 })
    const onTime = score({ total: 10, hit: 8, pitchPercent: 80, onTime: 8, timingPercent: 100 })
    expect(isBetter(offBeat, onTime)).toBe(false)
    expect(isBetter(onTime, offBeat)).toBe(true)
  })

  it('Learn says the 80% is right first time', () => {
    expect(bestText(undefined, false, 'both', 'learn')).toBe('Best run: none yet (needs 80% right first time).')
  })

  it('Learn counts and announcement use the first-press figure when right notes and first-press count differ', () => {
    const run = scoreRun(learnSummary({ total: 8, hit: 8, wrong: 1, firstTry: 7 }), 'learn', 100)!
    expect(scoreParts(run).counts).toBe('Right first time: 7 of 8. Wrong keys: 1.')
    expect(finishAnnouncement(runResult({ score: run, hands: 'both' }))).toContain('88% right first time: 7 of 8 notes, 1 wrong key.')
  })

  it('the Learn announcement uses singular words for one note and one key', () => {
    const run = scoreRun(learnSummary({ total: 1, hit: 1, wrong: 1 }), 'learn', 100)!
    expect(finishAnnouncement(runResult({ score: run, hands: 'both' }))).toContain('0% right first time: 0 of 1 note, 1 wrong key.')
  })

  it('says there is no best yet when there is none', () => {
    expect(bestText(undefined, false, 'both')).toBe('Best run: none yet (needs 80% notes right and 60% on time).')
  })

  it('finishAnnouncement says it too, and the row has no star', () => {
    const run = score({ total: 10, hit: 5, pitchPercent: 50 })
    expect(finishAnnouncement(runResult({ score: run, hands: 'both' }))).toContain('Best run: none yet (needs 80% notes right and 60% on time).')
    expect(rowLine(run, false).star).toBe('')
  })
})

describe('isBetter', () => {
  it('puts a higher tempo before everything else', () => {
    expect(isBetter(score({ tempoPercent: 80, pitchPercent: 50, timingPercent: 0, wrong: 9 }), score({ tempoPercent: 70 }))).toBe(true)
    expect(isBetter(score({ tempoPercent: 60, pitchPercent: 100, timingPercent: 100, wrong: 0 }), score({ tempoPercent: 70 }))).toBe(false)
  })

  it('is better when it has more right notes', () => {
    expect(isBetter(score({ pitchPercent: 93 }), score({ pitchPercent: 92, timingPercent: 100 }))).toBe(true)
    expect(isBetter(score({ pitchPercent: 91, timingPercent: 100 }), score({ pitchPercent: 92 }))).toBe(false)
  })

  it('uses the higher timing percent when the right-note percents are equal', () => {
    expect(isBetter(score({ timingPercent: 85 }), score({ timingPercent: 80 }))).toBe(true)
    expect(isBetter(score({ timingPercent: 75 }), score({ timingPercent: 80 }))).toBe(false)
  })

  it('counts a missing timing percent as 0', () => {
    expect(isBetter(score({ timingPercent: 5 }), score({ timingPercent: undefined }))).toBe(true)
    expect(isBetter(score({ timingPercent: undefined }), score({ timingPercent: 0 }))).toBe(false)
    expect(isBetter(score({ timingPercent: undefined }), score({ timingPercent: undefined, wrong: 0 }))).toBe(false)
  })

  it('uses fewer wrong keys when the percents are equal', () => {
    expect(isBetter(score({ wrong: 0 }), score({ wrong: 2 }))).toBe(true)
    expect(isBetter(score({ wrong: 2 }), score({ wrong: 0 }))).toBe(false)
  })

  it('is not better on a tie in every part', () => {
    expect(isBetter(score(), score())).toBe(false)
    expect(isBetter(score({ wrong: 3 }), score({ wrong: 3 }))).toBe(false)
  })
})

describe('loadBest', () => {
  it('gives undefined when nothing is stored', () => {
    expect(loadBest(memoryStorage(), 'song-1', 'watch', 'both')).toBeUndefined()
  })

  it('reads back what saveBest wrote under score:<songId>:<mode>:<hands>', () => {
    const storage = memoryStorage()
    const best = score({ mode: 'learn', timingPercent: undefined, hit: 14, total: 14, wrong: 1, firstTry: 13, pitchPercent: 93 })
    saveBest(storage, 'song-1', best, 'both')
    expect(storage.data.has('score:song-1:learn:both')).toBe(true)
    expect(loadBest(storage, 'song-1', 'learn', 'both')).toEqual(best)
  })

  it('does not read the best of another song or another mode', () => {
    const storage = memoryStorage()
    saveBest(storage, 'song-2', score(), 'both')
    saveBest(storage, 'song-1', score({ mode: 'learn', timingPercent: undefined }), 'both')
    expect(loadBest(storage, 'song-1', 'watch', 'both')).toBeUndefined()
  })

  it('gives undefined for corrupt stored text', () => {
    const storage = memoryStorage({ 'score:song-1:watch:both': '{not json' })
    expect(loadBest(storage, 'song-1', 'watch', 'both')).toBeUndefined()
  })

  it('gives undefined when the stored value is not an object', () => {
    const storage = memoryStorage({ 'score:song-1:watch:both': JSON.stringify(92) })
    expect(loadBest(storage, 'song-1', 'watch', 'both')).toBeUndefined()
  })

  it('gives undefined when the stored mode is not the mode it is read for', () => {
    const storage = memoryStorage({ 'score:song-1:watch:both': JSON.stringify(score({ mode: 'learn' })) })
    expect(loadBest(storage, 'song-1', 'watch', 'both')).toBeUndefined()
  })

  it('gives undefined when the stored mode is not a known mode', () => {
    const storage = memoryStorage({
      'score:song-1:watch:both': JSON.stringify({ ...score(), mode: 'listen' })
    })
    expect(loadBest(storage, 'song-1', 'watch', 'both')).toBeUndefined()
  })

  it('gives undefined when a right-note percent is above 100', () => {
    const storage = memoryStorage({ 'score:song-1:watch:both': JSON.stringify(score({ pitchPercent: 101 })) })
    expect(loadBest(storage, 'song-1', 'watch', 'both')).toBeUndefined()
  })

  it('gives undefined when a timing percent is below 0', () => {
    const storage = memoryStorage({ 'score:song-1:watch:both': JSON.stringify(score({ timingPercent: -1 })) })
    expect(loadBest(storage, 'song-1', 'watch', 'both')).toBeUndefined()
  })

  it('gives undefined when the tempo percent is outside 0 to 100', () => {
    const storage = memoryStorage({ 'score:song-1:watch:both': JSON.stringify(score({ tempoPercent: 150 })) })
    expect(loadBest(storage, 'song-1', 'watch', 'both')).toBeUndefined()
  })

  it('gives undefined when a count is not a whole number', () => {
    const storage = memoryStorage({ 'score:song-1:watch:both': JSON.stringify(score({ early: 1.5 })) })
    expect(loadBest(storage, 'song-1', 'watch', 'both')).toBeUndefined()
  })

  it('gives undefined when more notes were hit than asked for', () => {
    const storage = memoryStorage({ 'score:song-1:watch:both': JSON.stringify(score({ hit: 15 })) })
    expect(loadBest(storage, 'song-1', 'watch', 'both')).toBeUndefined()
  })

  it('gives undefined when a field has the wrong type', () => {
    const storage = memoryStorage({
      'score:song-1:watch:both': JSON.stringify({ ...score(), pitchPercent: '92' })
    })
    expect(loadBest(storage, 'song-1', 'watch', 'both')).toBeUndefined()
  })

  it('gives undefined when a field is missing', () => {
    const missing: Partial<RunScore> = score()
    delete missing.wrong
    const storage = memoryStorage({ 'score:song-1:watch:both': JSON.stringify(missing) })
    expect(loadBest(storage, 'song-1', 'watch', 'both')).toBeUndefined()
  })

  it('gives undefined when storage throws', () => {
    expect(loadBest(brokenStorage, 'song-1', 'watch', 'both')).toBeUndefined()
  })
})

describe('saveBest', () => {
  it('writes the score as JSON under score:<songId>:<mode>:<hands>', () => {
    const storage = memoryStorage()
    const best = score()
    saveBest(storage, 'song-1', best, 'both')
    expect(JSON.parse(storage.data.get('score:song-1:watch:both') as string)).toEqual(best)
  })

  it('does not throw when storage throws', () => {
    expect(() => saveBest(brokenStorage, 'song-1', score(), 'both')).not.toThrow()
  })
})

describe('bestText', () => {
  it('says New best for a Watch run that beat the old one', () => {
    expect(bestText(score({ pitchPercent: 92, timingPercent: 80, tempoPercent: 70 }), true, 'both')).toBe(
      'New best! 92% notes right, 80% on time, at 70% speed.'
    )
  })

  it('names the old Watch best without New best', () => {
    expect(bestText(score({ pitchPercent: 92, timingPercent: 80, tempoPercent: 70 }), false, 'both')).toBe(
      'Best Play along run: 92% notes right, 80% on time, at 70% speed.'
    )
  })

  it('says New best for a Learn run that beat the old one, without timing', () => {
    expect(bestText(score({ mode: 'learn', pitchPercent: 100, timingPercent: undefined, tempoPercent: 100 }), true, 'both')).toBe(
      'New best! 100% right first time, at 100% speed.'
    )
  })

  it('names the old Learn best without New best, without timing', () => {
    expect(bestText(score({ mode: 'learn', pitchPercent: 100, timingPercent: undefined, tempoPercent: 100 }), false, 'both')).toBe(
      'Best Learn run: 100% right first time, at 100% speed.'
    )
  })

  it('shows 0% on time for a Watch best with no note hit', () => {
    expect(bestText(score({ pitchPercent: 0, timingPercent: undefined, tempoPercent: 70 }), true, 'both')).toBe(
      'New best! 0% notes right, 0% on time, at 70% speed.'
    )
  })
})

describe('best per hands', () => {
  it('keeps a separate best for each hands choice under score:<songId>:<mode>:<hands>', () => {
    const storage = memoryStorage()
    const right = score({ pitchPercent: 100 })
    saveBest(storage, 'song-1', right, 'right')
    expect(storage.data.has('score:song-1:watch:right')).toBe(true)
    expect(loadBest(storage, 'song-1', 'watch', 'right')).toEqual(right)
    expect(loadBest(storage, 'song-1', 'watch', 'left')).toBeUndefined()
    expect(loadBest(storage, 'song-1', 'watch', 'both')).toBeUndefined()
  })

  it('ignores an old score:<songId>:<mode> key', () => {
    const storage = memoryStorage({ 'score:song-1:watch': JSON.stringify(score()) })
    expect(loadBest(storage, 'song-1', 'watch', 'both')).toBeUndefined()
  })

  it('stores the tempo percent of the run', () => {
    const storage = memoryStorage()
    saveBest(storage, 'song-1', score({ tempoPercent: 55 }), 'left')
    expect(loadBest(storage, 'song-1', 'watch', 'left')?.tempoPercent).toBe(55)
  })

  it('says which hand a new best is for', () => {
    const run = score({ mode: 'learn', pitchPercent: 100, timingPercent: undefined, tempoPercent: 70 })
    expect(bestText(run, true, 'right')).toBe('New best (right hand only)! 100% right first time, at 70% speed.')
    expect(bestText(run, true, 'left')).toBe('New best (left hand only)! 100% right first time, at 70% speed.')
    expect(bestText(run, true, 'both')).toBe('New best! 100% right first time, at 70% speed.')
  })

  it('says which hand an old best is for', () => {
    const run = score({ mode: 'learn', pitchPercent: 100, timingPercent: undefined, tempoPercent: 70 })
    expect(bestText(run, false, 'right')).toBe('Best Learn run, right hand only: 100% right first time, at 70% speed.')
    expect(bestText(run, false, 'left')).toBe('Best Learn run, left hand only: 100% right first time, at 70% speed.')
  })
})

describe('cleanLine (C4)', () => {
  const clean = score({ mode: 'learn', wrong: 0 })
  it('says Clean run for a clean run and nothing otherwise', () => {
    expect(cleanLine(runResult({ score: score({ mode: 'learn', wrong: 0, tempoPercent: 100 }), hands: 'right' }))).toBe('Clean run.')
    expect(cleanLine(runResult({ score: score({ wrong: 1 }), hands: 'right' }))).toBe('')
  })

  it('does not say it twice when the next step already starts with it', () => {
    const once = runResult({ score: clean, stepNote: ONCE_MORE })
    expect(nextStep(once).saysClean).toBe(true)
    expect(cleanLine(once)).toBe('')
    // "Clean run. Try 80% speed when you're ready." says it too.
    const ready = runResult({ score: clean, auto: false })
    expect(nextStep(ready)).toMatchObject({ text: "Clean run. Try 80% speed when you're ready.", saysClean: true })
    expect(cleanLine(ready)).toBe('')
  })

  it('a next step that does not start with Clean run leaves the line to cleanLine', () => {
    const step = nextStep(runResult({ score: score({ mode: 'learn', wrong: 0, tempoPercent: 100 }), hands: 'right' }))
    expect(step.saysClean).toBe(false)
  })

  it('a run with missed notes is not a clean run, even with no wrong key', () => {
    expect(cleanLine(runResult({ score: score({ wrong: 0, hit: 9, total: 14 }) }))).toBe('')
  })

  it('a weak Play along run with 0 wrong keys says nothing (the counts say Wrong keys: 0)', () => {
    expect(cleanLine(runResult({ score: score({ wrong: 0, hit: 3, total: 14, onTime: 3 }) }))).toBe('')
  })

  it('a Play along run with 0 wrong keys but poor timing is not clean', () => {
    expect(cleanLine(runResult({ score: score({ wrong: 0, hit: 14, total: 14, onTime: 5 }) }))).toBe('')
    expect(cleanLine(runResult({ score: score({ wrong: 0, hit: 14, total: 14, onTime: 14, tempoPercent: 100 }), hands: 'right' }))).toBe('Clean run.')
  })
})

describe('the finish message with slips (C4)', () => {
  it('names the bars with the most slips after the counts', () => {
    const run = scoreRun(watchSummary({ wrong: 1 }), 'watch', 100)!
    const text = finishAnnouncement(runResult({ score: run, hands: 'both', slips: { fromBar: 3, toBar: 4 } }))
    expect(text).toContain('Wrong keys: 1. Most slips in bars 3 and 4.')
    expect(text).not.toContain('Clean run.')
  })

  it('says Clean run once when the once-more note already says it', () => {
    const run = scoreRun(learnSummary({ wrong: 0 }), 'learn', 50)!
    const text = finishAnnouncement(runResult({ score: run, best: run, hands: 'both', stepNote: ONCE_MORE }))
    expect(text.match(/Clean run\./g)).toHaveLength(1)
  })
})

describe('a perfect Learn round keeps its count (C4)', () => {
  it('shows Right first time: 72 of 72 with no wrong keys', () => {
    const run = scoreRun(learnSummary({ total: 72, hit: 72, onTime: 72, wrong: 0 }), 'learn', 100)!
    expect(scoreParts(run).counts).toBe('Right first time: 72 of 72. Wrong keys: 0.')
    expect(finishAnnouncement(runResult({ score: run, best: run, hands: 'both' }))).toContain('100% right first time: 72 of 72 notes, 0 wrong keys. Clean run.')
  })
})

describe('scoreParts', () => {
  it('splits a Learn score into the big percent, the counts and the timing note', () => {
    const run = scoreRun(learnSummary({ wrong: 0 }), 'learn', 100)!
    expect(scoreParts(run)).toEqual({
      percent: '100%',
      label: 'Right first time',
      figures: [{ value: '100%', caption: 'right first time' }],
      counts: 'Right first time: 14 of 14. Wrong keys: 0.',
      timing: 'Learn waits for you, so timing is not scored.'
    })
  })

  it('labels a Learn percent Right first time, and has no label for Play along', () => {
    expect(scoreParts(scoreRun(learnSummary({ total: 8, hit: 8, wrong: 37, firstTry: 2 }), 'learn', 100)!).percent).toBe('25%')
    expect(scoreParts(scoreRun(learnSummary({ total: 8, hit: 8, wrong: 37 }), 'learn', 100)!).label).toBe('Right first time')
    expect(scoreParts(scoreRun(watchSummary(), 'watch', 100)!).label).toBe('')
  })

  it('the Learn announcement says the percent is right first time and keeps the counts', () => {
    const run = scoreRun(learnSummary({ total: 8, hit: 8, wrong: 37, firstTry: 2 }), 'learn', 100)!
    const text = finishAnnouncement(runResult({ score: run, hands: 'both' }))
    expect(text).toContain('Song finished. 25% right first time: 2 of 8 notes, 37 wrong keys.')
    expect(text).not.toContain('Clean run.')
  })

  it('Play along has two figures with captions, notes right and on time; Learn has one', () => {
    const run = scoreRun(watchSummary(), 'watch', 100)!
    expect(scoreParts(run).figures).toEqual([
      { value: '86%', caption: 'notes right' },
      { value: '83%', caption: 'on time' }
    ])
    const none = scoreRun(watchSummary({ hit: 0, onTime: 0, early: 0, late: 0 }), 'watch', 100)!
    expect(scoreParts(none).figures).toEqual([
      { value: '0%', caption: 'notes right' },
      { value: '0%', caption: 'on time' }
    ])
    expect(scoreParts(scoreRun(learnSummary({ total: 8, hit: 8, wrong: 37, firstTry: 2 }), 'learn', 100)!).figures).toEqual([
      { value: '25%', caption: 'right first time' }
    ])
  })

  it('gives the on-time note for Play along, and says so when no note was played', () => {
    const run = scoreRun(watchSummary(), 'watch', 100)!
    expect(scoreParts(run).timing).toBe('On time: 10 of 12 (83%). Early 1, late 1.')
    expect(scoreParts(run).counts).toBe('Notes right: 12 of 14. Wrong keys: 1.')
    const none = scoreRun(watchSummary({ hit: 0, onTime: 0, early: 0, late: 0 }), 'watch', 100)!
    expect(scoreParts(none).timing).toBe('On time: none played.')
    expect(scoreParts(none).percent).toBe('0%')
  })
})

describe('nextStep text after one clean round', () => {
  const learn = (over: Partial<RunScore> = {}): RunScore =>
    score({ mode: 'learn', total: 100, hit: 100, pitchPercent: 100, wrong: 0, onTime: 100, timingPercent: undefined, tempoPercent: 50, ...over })
  const watch = (over: Partial<RunScore> = {}): RunScore =>
    score({ mode: 'watch', total: 100, hit: 100, pitchPercent: 100, wrong: 0, onTime: 90, timingPercent: 90, tempoPercent: 50, ...over })

  it('asks for one more clean run when the streak is 1', () => {
    expect(nextStep(runResult({ score: learn(), hands: 'both', stepNote: ONCE_MORE })).text).toBe('Clean run. One more clean run at 50% speed, then it goes faster.')
    expect(nextStep(runResult({ score: watch({ tempoPercent: 70 }), hands: 'both', stepNote: ONCE_MORE })).text).toBe('Clean run. One more clean run at 70% speed, then it goes faster.')
  })

  it('names the faster step when the streak is 2', () => {
    expect(nextStep(runResult({ score: learn(), hands: 'both', stepNote: STEPPED })).text).toBe('Two clean runs. Speed is now 60%.')
  })

  it('does not ask for one more at full speed, there is no step up', () => {
    expect(nextStep(runResult({ score: learn({ tempoPercent: 100 }), hands: 'right', stepNote: ONCE_MORE })).text).toBe('Try the left hand.')
  })

  it('a poor Play along run (under 60% right) names the slower step', () => {
    expect(nextStep(runResult({ score: watch({ hit: 59, pitchPercent: 59, tempoPercent: 70 }), hands: 'right', stepNote: STEPPED })).text).toBe('Try 60% speed next.')
    expect(nextStep(runResult({ score: watch({ hit: 60, pitchPercent: 60, tempoPercent: 70 }), hands: 'both', stepNote: STEPPED })).text).toBe('Try again a bit slower, or loop the hardest bars.')
  })

  it('a poor Play along run at 25% keeps the plain advice', () => {
    expect(nextStep(runResult({ score: watch({ hit: 30, pitchPercent: 30, tempoPercent: 25 }), hands: 'right', stepNote: STEPPED })).text).toBe('Try again, or loop the hardest bars.')
  })

  it('a Learn run that is not clean names its slip bar and says to go slowly, at any tempo', () => {
    const slips = { fromBar: 5, toBar: 5 }
    expect(nextStep(runResult({ score: learn({ wrong: 5, tempoPercent: 70 }), slips })).text).toBe('Loop bar 5 and go slowly.')
    expect(nextStep(runResult({ score: learn({ wrong: 5, tempoPercent: 25 }), slips: { fromBar: 3, toBar: 4 } })).text).toBe('Loop bars 3 and 4 and go slowly.')
  })

  it('the short row line of a Learn run with slips is the loop button label, then slowly', () => {
    expect(nextStep(runResult({ score: learn({ wrong: 5, tempoPercent: 70 }), slips: { fromBar: 5, toBar: 5 } })).short).toBe('Loop bar 5, slowly.')
    expect(nextStep(runResult({ score: learn({ wrong: 5, tempoPercent: 25 }), slips: { fromBar: 12, toBar: 13 } })).short).toBe('Loop bars 12 and 13, slowly.')
  })

  it('a Learn run that is not clean and has no slips says to go slowly and try again', () => {
    expect(nextStep(runResult({ score: learn({ wrong: 5, tempoPercent: 70 }), hands: 'both', stepNote: STEPPED })).text).toBe('Go slowly and try again.')
  })
  // E1
  it('a clean run below full speed with the step-up box on but no note (the tempo was changed by hand) never promises a step-up', () => {
    expect(nextStep(runResult({ score: learn() })).text).toBe("Clean run. Try 60% speed when you're ready.")
    expect(nextStep(runResult({ score: watch({ tempoPercent: 70 }) })).text).toBe("Clean run. Try 80% speed when you're ready.")
  })
  it('says the once-more note once and adds a step-up note after the next step', () => {
    const run = scoreRun(learnSummary({ wrong: 0 }), 'learn', 50)!
    const once = finishAnnouncement(runResult({ score: run, best: run, hands: 'both', stepNote: ONCE_MORE }))
    expect(once.match(/One more clean run at 50% speed, then it goes faster/g)).toHaveLength(1)
    expect(once.endsWith('then it goes faster.')).toBe(true)
    const stepped = finishAnnouncement(runResult({ score: run, best: run, hands: 'both', stepNote: STEPPED }))
    expect(stepped).toMatch(/Two clean runs\. Speed is now 60%\.$/)
  })
})

describe('nextStep text', () => {
  // A Learn run of 100 notes: all right unless told otherwise.
  const learn = (over: Partial<RunScore> = {}): RunScore =>
    score({ mode: 'learn', total: 100, hit: 100, pitchPercent: 100, wrong: 0, onTime: 100, timingPercent: undefined, tempoPercent: 50, ...over })
  const watch = (over: Partial<RunScore> = {}): RunScore =>
    score({ mode: 'watch', total: 100, hit: 100, pitchPercent: 100, wrong: 0, onTime: 90, timingPercent: 90, tempoPercent: 50, ...over })

  it('suggests the next faster tempo step after a good run below full speed', () => {
    expect(nextStep(runResult({ score: learn({ tempoPercent: 50 }), hands: 'both', stepNote: STEPPED })).text).toBe('Two clean runs. Speed is now 60%.')
    expect(nextStep(runResult({ score: learn({ tempoPercent: 90 }), hands: 'right', stepNote: STEPPED })).text).toBe('Two clean runs. Speed is now 100%.')
    expect(nextStep(runResult({ score: watch({ tempoPercent: 70 }), hands: 'both', stepNote: STEPPED })).text).toBe('Two clean runs. Speed is now 80%.')
  })

  it('agrees with the step-up rule: 90% right and few wrong keys already counts as good', () => {
    expect(nextStep(runResult({ score: learn({ hit: 90, pitchPercent: 90, tempoPercent: 50 }), hands: 'both', stepNote: STEPPED })).text).toBe('Two clean runs. Speed is now 60%.')
    expect(nextStep(runResult({ score: learn({ hit: 90, pitchPercent: 90, wrong: 11, tempoPercent: 50 }), hands: 'both', stepNote: STEPPED })).text).toBe('Go slowly and try again.')
  })

  it('compares the counts, not the rounded percents', () => {
    // 199 of 200 rounds to 100% but is not perfect: no hand advice at full speed.
    const almost = learn({ total: 200, hit: 199, pitchPercent: 100, tempoPercent: 100 })
    expect(nextStep(runResult({ score: almost, hands: 'right', stepNote: STEPPED })).text).toBe('Once more, then try the other hand.')
    // 179 of 200 is 89.5%, which rounds to 90% but is under 90%.
    const under = learn({ total: 200, hit: 179, pitchPercent: 90, tempoPercent: 70 })
    expect(nextStep(runResult({ score: under, hands: 'both', stepNote: STEPPED })).text).toBe('Go slowly and try again.')
  })

  it('names the other hand after a perfect one-hand run at full speed', () => {
    expect(nextStep(runResult({ score: learn({ tempoPercent: 100 }), hands: 'right', stepNote: STEPPED })).text).toBe('Try the left hand.')
    expect(nextStep(runResult({ score: learn({ tempoPercent: 100 }), hands: 'left', stepNote: STEPPED })).text).toBe('Try the right hand.')
    expect(nextStep(runResult({ score: learn({ tempoPercent: 100 }), hands: 'right', stepNote: STEPPED })).text).toBe('Try the left hand.')
  })

  it('names both hands together when the other hand already has a best run', () => {
    expect(nextStep(runResult({ score: learn({ tempoPercent: 100 }), hands: 'right', stepNote: STEPPED, otherHandDone: true })).text).toBe('Now try both hands together.')
    expect(nextStep(runResult({ score: learn({ tempoPercent: 100 }), hands: 'left', stepNote: STEPPED, otherHandDone: true })).text).toBe('Now try both hands together.')
    expect(nextStep(runResult({ score: watch({ tempoPercent: 100 }), hands: 'left', stepNote: STEPPED, otherHandDone: true })).text).toBe('Now try both hands together.')
  })

  it('both hands at full speed in Learn point to Play along at 50%', () => {
    expect(nextStep(runResult({ score: learn({ tempoPercent: 100 }), hands: 'both', stepNote: STEPPED })).text).toBe('Now try Play along at 50% speed.')
  })

  it('both hands at full speed in Play along say to play once more so he remembers it', () => {
    expect(nextStep(runResult({ score: watch({ tempoPercent: 100 }), hands: 'both', stepNote: STEPPED })).text).toBe('Play it once more so you remember it.')
  })

  it('a Learn run under 90% right says to go slowly, at any tempo (no slips are named under 60%)', () => {
    expect(nextStep(runResult({ score: learn({ hit: 50, pitchPercent: 50, tempoPercent: 70 }), hands: 'right', stepNote: STEPPED })).text).toBe('Go slowly and try again.')
    expect(nextStep(runResult({ score: learn({ hit: 50, pitchPercent: 50, tempoPercent: 25 }), hands: 'right', stepNote: STEPPED })).text).toBe('Go slowly and try again.')
  })

  it('a Play along run under 90% right keeps the tempo advice, and drops "slower" at the slowest tempo', () => {
    expect(nextStep(runResult({ score: watch({ hit: 70, pitchPercent: 70, tempoPercent: 70 }), hands: 'both', stepNote: STEPPED })).text).toBe(
      'Try again a bit slower, or loop the hardest bars.'
    )
    expect(nextStep(runResult({ score: watch({ hit: 70, pitchPercent: 70, tempoPercent: 25 }), hands: 'both', stepNote: STEPPED })).text).toBe(
      'Try again, or loop the hardest bars.'
    )
  })

  it('a Play along run with every note right and at most 1 wrong key is almost clean', () => {
    expect(nextStep(runResult({ score: watch({ wrong: 1, tempoPercent: 70 }), hands: 'both', stepNote: STEPPED })).text).toBe('Almost clean. Once more at this speed.')
    expect(nextStep(runResult({ score: watch({ wrong: 0, onTime: 60, timingPercent: 60 }), hands: 'both', stepNote: STEPPED })).text).toBe('Almost clean. Once more at this speed.')
    expect(nextStep(runResult({ score: watch({ wrong: 2 }), hands: 'both', stepNote: STEPPED })).text).toBe('Try again a bit slower, or loop the hardest bars.')
    expect(nextStep(runResult({ score: watch({ hit: 99, wrong: 1 }), hands: 'both', stepNote: STEPPED })).text).toBe('Try again a bit slower, or loop the hardest bars.')
  })

  it('does not say faster after a Play along run with many wrong keys, and agrees with the tempo step-up on timing', () => {
    expect(nextStep(runResult({ score: watch({ wrong: 11 }), hands: 'both', stepNote: STEPPED })).text).toBe('Try again a bit slower, or loop the hardest bars.')
    // Play along also needs 70% of the hit notes on time to be clean (C2), like the step-up rule.
    expect(nextStep(runResult({ score: watch({ onTime: 60, timingPercent: 60 }), hands: 'both', stepNote: STEPPED })).text).toBe('Almost clean. Once more at this speed.')
    expect(nextStep(runResult({ score: watch({ onTime: 70, timingPercent: 70 }), hands: 'both', stepNote: STEPPED })).text).toBe('Two clean runs. Speed is now 60%.')
  })

  it('says to play once more for a good run that is not perfect at full speed', () => {
    expect(nextStep(runResult({ score: watch({ hit: 95, pitchPercent: 95, tempoPercent: 100 }), hands: 'both', stepNote: STEPPED })).text).toBe('Nice. Play it once more so you remember it.')
  })

  it('at full speed with 19 of 20 right and 0 wrong: one hand moves on, Learn never says once more so you remember it', () => {
    const l = learn({ total: 20, hit: 19, pitchPercent: 95, tempoPercent: 100 })
    const w = watch({ total: 20, hit: 19, pitchPercent: 95, onTime: 19, tempoPercent: 100 })
    expect(nextStep(runResult({ score: l, hands: 'right', stepNote: STEPPED })).text).toBe('Once more, then try the other hand.')
    expect(nextStep(runResult({ score: l, hands: 'left', stepNote: STEPPED })).text).toBe('Once more, then try the other hand.')
    expect(nextStep(runResult({ score: w, hands: 'right', stepNote: STEPPED })).text).toBe('Once more, then try the other hand.')
    expect(nextStep(runResult({ score: l, hands: 'both', stepNote: STEPPED })).text).toBe('Once more with every note right.')
    expect(nextStep(runResult({ score: w, hands: 'both', stepNote: STEPPED })).text).toBe('Nice. Play it once more so you remember it.')
  })
})

describe('nextStep text: timing, the other hand and the step-up box', () => {
  const learn = (over: Partial<RunScore> = {}): RunScore =>
    score({ mode: 'learn', total: 100, hit: 100, pitchPercent: 100, wrong: 0, onTime: 100, timingPercent: undefined, tempoPercent: 50, ...over })
  // 10 notes, all right, 0 wrong keys, so only the timing can make the run not clean.
  const timed = (onTime: number, over: Partial<RunScore> = {}): RunScore =>
    score({ mode: 'watch', total: 10, hit: 10, pitchPercent: 100, wrong: 0, onTime, timingPercent: onTime * 10, tempoPercent: 70, ...over })

  it('every note right but 0% on time is a timing problem, not almost clean', () => {
    expect(nextStep(runResult({ score: timed(0), hands: 'both', stepNote: STEPPED })).text).toBe('Every note right. Now the timing: try 60% speed and count the beats.')
  })

  it('every note right but 30% on time is a timing problem too', () => {
    expect(nextStep(runResult({ score: timed(3), hands: 'both', stepNote: STEPPED })).text).toBe('Every note right. Now the timing: try 60% speed and count the beats.')
  })

  it('every note right with 60% on time is almost clean, and 70% is already clean', () => {
    expect(nextStep(runResult({ score: timed(6), hands: 'both', stepNote: STEPPED })).text).toBe('Almost clean. Once more at this speed.')
    expect(nextStep(runResult({ score: timed(7), hands: 'both', stepNote: STEPPED })).text).toBe('Two clean runs. Speed is now 80%.')
    expect(nextStep(runResult({ score: timed(5), hands: 'both', stepNote: STEPPED })).text).toBe('Every note right. Now the timing: try 60% speed and count the beats.')
  })

  it('every note right but mostly late says he was behind the music, then keeps the speed step', () => {
    expect(nextStep(runResult({ score: timed(0, { early: 2, late: 8 }), hands: 'both', stepNote: STEPPED })).text).toBe(
      'Every note right, but late. Press as each note reaches the keys. Try 60% speed and count the beats.'
    )
    expect(nextStep(runResult({ score: timed(2, { early: 3, late: 5 }), hands: 'both', stepNote: STEPPED })).text).toContain('Every note right, but late.')
  })

  it('every note right but mostly early says he was ahead, then keeps the speed step', () => {
    expect(nextStep(runResult({ score: timed(0, { early: 9, late: 1 }), hands: 'both', stepNote: STEPPED })).text).toBe(
      'Every note right, but early. Wait for each note to reach the keys. Try 60% speed and count the beats.'
    )
  })

  it('names neither when early and late are close, or fewer than half the notes', () => {
    expect(nextStep(runResult({ score: timed(0, { early: 5, late: 5 }), hands: 'both', stepNote: STEPPED })).text).toBe('Every note right. Now the timing: try 60% speed and count the beats.')
    expect(nextStep(runResult({ score: timed(5, { early: 2, late: 3 }), hands: 'both', stepNote: STEPPED })).text).toBe('Every note right. Now the timing: try 60% speed and count the beats.')
  })

  it('the early or late advice at 25% speed keeps only the count of beats', () => {
    expect(nextStep(runResult({ score: timed(0, { tempoPercent: 25, early: 0, late: 10 }), hands: 'both', stepNote: STEPPED })).text).toBe(
      'Every note right, but late. Press as each note reaches the keys. Count the beats.'
    )
  })

  it('a timing problem at 25% speed drops the speed part', () => {
    expect(nextStep(runResult({ score: timed(0, { tempoPercent: 25 }), hands: 'both', stepNote: STEPPED })).text).toBe('Every note right. Now the timing: count the beats.')
  })

  it('one wrong key with every note right and poor timing is still a timing problem', () => {
    expect(nextStep(runResult({ score: timed(3, { wrong: 1 }), hands: 'both', stepNote: STEPPED })).text).toBe('Every note right. Now the timing: try 60% speed and count the beats.')
  })

  it('a clean one-hand run with a few notes missed says both hands together when the other hand is done', () => {
    const run = learn({ total: 20, hit: 19, tempoPercent: 100 })
    expect(nextStep(runResult({ score: run, hands: 'right', stepNote: STEPPED, otherHandDone: true })).text).toBe('Once more, then try both hands together.')
    expect(nextStep(runResult({ score: run, hands: 'right', stepNote: STEPPED })).text).toBe('Once more, then try the other hand.')
  })

  it('with the step-up box off no once-more promise is made', () => {
    expect(nextStep(runResult({ score: learn(), hands: 'both', stepNote: ONCE_MORE, auto: false })).text).toBe("Clean run. Try 60% speed when you're ready.")
    expect(nextStep(runResult({ score: learn(), hands: 'both', stepNote: STEPPED, auto: false })).text).toBe("Clean run. Try 60% speed when you're ready.")
    expect(nextStep(runResult({ score: learn(), hands: 'both', stepNote: ONCE_MORE })).text).toBe('Clean run. One more clean run at 50% speed, then it goes faster.')
  })

  it('a Learn run with every note right and one wrong key is almost clean', () => {
    expect(nextStep(runResult({ score: learn({ wrong: 1 }), hands: 'both', stepNote: STEPPED })).text).toBe('Almost clean. Once more with no wrong keys.')
    expect(nextStep(runResult({ score: learn({ wrong: 2 }), hands: 'both', stepNote: STEPPED })).text).toBe('Go slowly and try again.')
  })
})

describe('nextStep action: the next step as a button', () => {
  const learn = (over: Partial<RunScore> = {}): RunScore =>
    score({ mode: 'learn', total: 100, hit: 100, pitchPercent: 100, wrong: 0, onTime: 100, timingPercent: undefined, tempoPercent: 100, ...over })
  const watch = (over: Partial<RunScore> = {}): RunScore =>
    score({ mode: 'watch', total: 100, hit: 100, pitchPercent: 100, wrong: 0, onTime: 90, timingPercent: 90, tempoPercent: 100, ...over })

  it('the other hand at full speed: the button sets hands, the mode that ran and 50% together, and resets the streak', () => {
    const action = nextStep(runResult({ score: learn(), hands: 'right' })).action
    expect(action).toEqual({ label: 'Try the left hand at 50% speed', hands: 'left', mode: 'learn', tempoPercent: 50, resetStreak: true })
    expect(nextStep(runResult({ score: watch(), hands: 'left' })).action).toMatchObject({ label: 'Try the right hand at 50% speed', hands: 'right', mode: 'watch', tempoPercent: 50 })
  })

  it('the other hand already learned: both hands together at 50%', () => {
    expect(nextStep(runResult({ score: learn(), hands: 'right', otherHandDone: true })).action).toMatchObject({ hands: 'both', tempoPercent: 50, resetStreak: true })
  })

  it('both hands at full speed in Learn: Play along at 50% speed', () => {
    expect(nextStep(runResult({ score: learn() })).action).toEqual({ label: 'Play along at 50% speed', mode: 'watch', tempoPercent: 50, resetStreak: true })
  })

  it('a clean run with the step-up off: the button sets the faster tempo only', () => {
    const action = nextStep(runResult({ score: learn({ tempoPercent: 50 }), auto: false })).action
    expect(action).toMatchObject({ label: 'Try 60% speed', tempoPercent: 60, mode: 'learn', resetStreak: true })
    expect(action?.hands).toBeUndefined()
  })

  it('a Play along run under 60% right with one hand, or every note right but late: the button sets the slower tempo', () => {
    const poorOneHand = watch({ hit: 59, pitchPercent: 59, tempoPercent: 70 })
    expect(nextStep(runResult({ score: poorOneHand, hands: 'right' })).action).toMatchObject({ label: 'Try 60% speed', tempoPercent: 60, mode: 'watch' })
    const late = watch({ hit: 100, onTime: 10, timingPercent: 10, tempoPercent: 70 })
    expect(nextStep(runResult({ score: late })).action).toMatchObject({ tempoPercent: 60 })
  })

  it('steps that are only notes have no button', () => {
    expect(nextStep(runResult({ score: watch(), hands: 'both' })).action).toBeUndefined()
    expect(nextStep(runResult({ score: learn({ tempoPercent: 50 }), stepNote: ONCE_MORE })).action).toBeUndefined()
    expect(nextStep(runResult({ score: learn({ tempoPercent: 50 }), stepNote: STEPPED })).action).toBeUndefined()
    expect(nextStep(runResult({ score: learn({ wrong: 5 }) })).action).toBeUndefined()
  })
})

describe('Both hands and under 60% right: try one hand first', () => {
  const poor = (over: Partial<RunScore> = {}): RunScore =>
    score({ mode: 'watch', total: 100, hit: 59, pitchPercent: 59, wrong: 0, onTime: 50, timingPercent: 85, tempoPercent: 70, ...over })
  const learnPoor = (over: Partial<RunScore> = {}): RunScore =>
    score({ mode: 'learn', total: 100, hit: 100, firstTry: 50, pitchPercent: 50, wrong: 50, onTime: 100, timingPercent: undefined, tempoPercent: 70, ...over })
  // The Canon opening: the right hand has 8 notes, the left hand 64.
  const CANON = { right: 8, left: 64 }

  it('says so, and the button is Learn the right hand at 50% speed, even when the left hand has more notes', () => {
    const run = runResult({ score: poor(), handNotes: CANON })
    expect(nextStep(run).text).toBe('Try one hand first.')
    expect(nextStep(run).action).toEqual({ label: 'Learn the right hand at 50% speed', hands: 'right', mode: 'learn', tempoPercent: 50, resetStreak: true })
    expect(nextStep(runResult({ score: poor(), handNotes: { right: 10, left: 30 } })).action).toMatchObject({ hands: 'right' })
  })

  it('with the hand notes not known it is the right hand too', () => {
    expect(nextStep(runResult({ score: poor() })).action).toMatchObject({ hands: 'right', label: 'Learn the right hand at 50% speed' })
  })

  it('a weak Learn run with both hands (first try under 60%) gets the same button', () => {
    const run = runResult({ score: learnPoor(), handNotes: CANON })
    expect(nextStep(run).text).toBe('Try one hand first.')
    expect(nextStep(run).action).toEqual({ label: 'Learn the right hand at 50% speed', hands: 'right', mode: 'learn', tempoPercent: 50, resetStreak: true })
  })

  it('a Learn run at exactly 60% first try is not weak', () => {
    expect(nextStep(runResult({ score: learnPoor({ firstTry: 60, pitchPercent: 60 }), handNotes: CANON })).action).toBeUndefined()
  })

  it('does not fire at 60%, with one hand, or when only one hand has notes', () => {
    expect(nextStep(runResult({ score: poor({ hit: 60, pitchPercent: 60 }) })).text).toBe('Try again a bit slower, or loop the hardest bars.')
    expect(nextStep(runResult({ score: poor(), hands: 'right' })).text).toBe('Try 60% speed next.')
    const one = runResult({ score: poor(), handNotes: { right: 20, left: 0 } })
    expect(nextStep(one).text).toBe('Try 60% speed next.')
    expect(nextStep(runResult({ score: learnPoor(), hands: 'right' })).text).toBe('Go slowly and try again.')
  })
})

describe('belowSixty: a run with under 60% of the notes right', () => {
  it('compares the counts: Play along by right notes, Learn by right first time', () => {
    expect(belowSixty(score({ total: 10, hit: 5 }))).toBe(true)
    expect(belowSixty(score({ total: 10, hit: 6 }))).toBe(false)
    expect(belowSixty(score({ mode: 'learn', total: 10, hit: 10, firstTry: 5, wrong: 5 }))).toBe(true)
    expect(belowSixty(score({ mode: 'learn', total: 10, hit: 10, firstTry: 6, wrong: 4 }))).toBe(false)
  })
})

describe('nextStep short line for the narrow result row', () => {
  const watch = (over: Partial<RunScore> = {}): RunScore =>
    score({ mode: 'watch', total: 10, hit: 10, pitchPercent: 100, wrong: 0, onTime: 0, timingPercent: 0, tempoPercent: 100, early: 0, late: 10, ...over })
  const learn = (over: Partial<RunScore> = {}): RunScore =>
    score({ mode: 'learn', total: 10, hit: 10, pitchPercent: 100, wrong: 0, onTime: 10, timingPercent: undefined, tempoPercent: 100, ...over })

  it('names being behind or ahead in a short sentence, with the speed step', () => {
    expect(nextStep(runResult({ score: watch() })).short).toBe('Behind the music: try 90% speed.')
    expect(nextStep(runResult({ score: watch({ early: 10, late: 0 }) })).short).toBe('Ahead of the music: try 90% speed.')
    expect(nextStep(runResult({ score: watch({ early: 5, late: 5 }) })).short).toBe('Timing: try 90% speed.')
  })

  it('keeps the button sentences short but equal in meaning', () => {
    expect(nextStep(runResult({ score: learn({ tempoPercent: 50 }), stepNote: undefined })).short).toBe('Clean run. Try 60% speed.')
    expect(nextStep(runResult({ score: learn(), hands: 'right' })).short).toBe('Try the left hand.')
    expect(nextStep(runResult({ score: learn() })).short).toBe('Now try Play along.')
    expect(nextStep(runResult({ score: watch({ onTime: 10, timingPercent: 100, late: 0 }) })).short).toBe('Play it once more.')
  })

  it('advice without a button is short too', () => {
    expect(nextStep(runResult({ score: learn({ hit: 10, wrong: 1, pitchPercent: 90, firstTry: 9 }) })).short).toBe('Almost clean: once more.')
    expect(nextStep(runResult({ score: learn({ hit: 8, wrong: 4, pitchPercent: 70, firstTry: 7 }) })).short).toBe('Go slowly and try again.')
  })

  it('the full sentence is unchanged, and every short line is at most 34 characters', () => {
    const cases: RunResult[] = [
      runResult({ score: watch() }),
      runResult({ score: watch({ early: 10, late: 0 }) }),
      runResult({ score: learn() }),
      runResult({ score: learn({ tempoPercent: 50 }) }),
      runResult({ score: learn({ hit: 8, wrong: 4, pitchPercent: 70, firstTry: 7 }) }),
      runResult({ score: learn({ hit: 3, pitchPercent: 30, firstTry: 3 }) }),
      runResult({ score: watch({ hit: 7, pitchPercent: 70, onTime: 7, late: 0 }), hands: 'right' }),
      runResult({ score: watch({ hit: 7, pitchPercent: 70, onTime: 7, late: 0 }), hands: 'right', otherHandDone: true }),
      runResult({ score: watch({ hit: 7, pitchPercent: 70, onTime: 7, late: 0 }) }),
      runResult({ score: learn({ tempoPercent: 50 }), stepNote: ONCE_MORE }),
      runResult({ score: learn({ tempoPercent: 50 }), stepNote: STEPPED })
    ]
    for (const result of cases) {
      const step = nextStep(result)
      expect(step.short.length, step.short).toBeGreaterThan(0)
      expect(step.short.length, step.short).toBeLessThanOrEqual(34)
    }
    expect(nextStep(runResult({ score: watch() })).text).toBe(
      'Every note right, but late. Press as each note reaches the keys. Try 90% speed and count the beats.'
    )
  })

  it('a short line that starts with Clean run. keeps saysClean in step with the full one', () => {
    const step = nextStep(runResult({ score: learn({ tempoPercent: 50 }) }))
    expect(step.saysClean).toBe(true)
    expect(step.short.startsWith('Clean run.')).toBe(true)
  })
})

describe('rowLine: the first line of the narrow result row', () => {
  it('Play along says the percent right and on time in one short line, and a star for a new best', () => {
    const run = score({ mode: 'watch', total: 10, hit: 10, pitchPercent: 100, onTime: 0, timingPercent: 0 })
    expect(rowLine(run, false)).toEqual({ star: '', percent: '100%', text: ' notes right · 0% on time' })
    expect(rowLine(run, true).star).toBe('★ ')
  })

  it('a Learn run with no wrong keys says only the percent right first time, so the line stays short', () => {
    const run = score({ mode: 'learn', total: 8, hit: 8, wrong: 0, pitchPercent: 100, timingPercent: undefined })
    expect(rowLine(run, true)).toEqual({ star: '★ ', percent: '100%', text: ' right first time' })
  })

  it('Learn says one wrong key in the singular', () => {
    const run = score({ mode: 'learn', total: 8, hit: 8, wrong: 1, pitchPercent: 88, timingPercent: undefined })
    expect(rowLine(run, false).text).toBe(' right first time · 1 wrong key')
  })

  it('Learn says the percent right first time and the wrong keys, in the same shape as Play along', () => {
    const run = score({ mode: 'learn', total: 8, hit: 8, wrong: 2, pitchPercent: 75, timingPercent: undefined })
    expect(rowLine(run, false)).toEqual({ star: '', percent: '75%', text: ' right first time · 2 wrong keys' })
    expect(rowLine(run, true).star).toBe('★ ')
  })
})

describe('K1b: late or early Play along run with some notes missed', () => {
  const run = (over: Partial<RunScore> = {}): RunScore =>
    score({ mode: 'watch', total: 10, hit: 7, pitchPercent: 70, wrong: 0, onTime: 2, timingPercent: 29, early: 0, late: 5, tempoPercent: 70, ...over })

  it('names being late before the slower-speed sentence', () => {
    expect(nextStep(runResult({ score: run() })).text).toBe(
      'You were behind the music: press as each note reaches the keys. Try again a bit slower, or loop the hardest bars.'
    )
  })

  it('names being early before the slower-speed sentence', () => {
    expect(nextStep(runResult({ score: run({ early: 5, late: 0 }) })).text).toBe(
      'You were ahead: wait for each note to reach the keys. Try again a bit slower, or loop the hardest bars.'
    )
  })

  it('has no advice when neither early nor late dominates', () => {
    expect(nextStep(runResult({ score: run({ early: 1, late: 1 }) })).text).toBe('Try again a bit slower, or loop the hardest bars.')
  })

  it('offers the same speed button as the under-60% branch', () => {
    expect(nextStep(runResult({ score: run() })).action).toEqual({ label: 'Try 60% speed', mode: 'watch', tempoPercent: 60, resetStreak: true })
  })
})

describe('K1c: loadBest rejects a stored Play along best under the bar', () => {
  it('drops a stored Watch best with under 80% right', () => {
    const stored = score({ mode: 'watch', total: 10, hit: 7, pitchPercent: 70, onTime: 7, timingPercent: 100 })
    const storage = memoryStorage({ 'score:song-1:watch:both': JSON.stringify(stored) })
    expect(loadBest(storage, 'song-1', 'watch', 'both')).toBeUndefined()
  })

  it('drops a stored Watch best with under 60% on time', () => {
    const stored = score({ mode: 'watch', total: 10, hit: 10, pitchPercent: 100, onTime: 5, timingPercent: 50 })
    const storage = memoryStorage({ 'score:song-1:watch:both': JSON.stringify(stored) })
    expect(loadBest(storage, 'song-1', 'watch', 'both')).toBeUndefined()
  })
})

describe('K1d: the automatic step-up says Two clean runs once', () => {
  it('says the new speed and counts as saying clean', () => {
    const clean = score({ mode: 'learn', total: 10, hit: 10, pitchPercent: 100, wrong: 0, onTime: 10, timingPercent: undefined, tempoPercent: 50 })
    const result = runResult({ score: clean, stepNote: STEPPED })
    expect(nextStep(result)).toMatchObject({ text: 'Two clean runs. Speed is now 60%.', saysClean: true })
    expect(cleanLine(result)).toBe('')
    expect(finishAnnouncement(result).match(/clean run/gi)).toHaveLength(1)
  })
})

describe('starsFor: 0 to 3 stars for a finished run', () => {
  const watchStars = (pitchPercent: number, timingPercent: number | undefined, wrong = 0): number =>
    starsFor(score({ mode: 'watch', pitchPercent, timingPercent, wrong }))
  const learnStars = (pitchPercent: number, wrong = 0): number => starsFor(score({ mode: 'learn', pitchPercent, timingPercent: undefined, wrong, firstTry: 0 }))

  it('Play along: 3 stars at 95% right and 80% on time', () => {
    expect(watchStars(95, 80)).toBe(3)
    expect(watchStars(100, 100)).toBe(3)
  })

  it('Play along: 2 stars at 85% right and 60% on time, but not 3 when the timing is 79%', () => {
    expect(watchStars(85, 60)).toBe(2)
    expect(watchStars(94, 100)).toBe(2)
    expect(watchStars(100, 79)).toBe(2)
  })

  it('Play along: 1 star at 70% right whatever the timing', () => {
    expect(watchStars(70, 0)).toBe(1)
    expect(watchStars(84, 100)).toBe(1)
  })

  it('Play along: 0 stars under 70% right', () => {
    expect(watchStars(69, 100)).toBe(0)
    expect(watchStars(0, 0)).toBe(0)
  })

  it('Play along: a missing timing counts as 0, so a run with 100% right and no timing has 1 star', () => {
    expect(watchStars(100, undefined)).toBe(1)
  })

  it('Learn: 3 stars at 95%, 2 at 80%, 1 at 60%, 0 under 60% (the first-try percent, timing not used)', () => {
    expect(learnStars(95)).toBe(3)
    expect(learnStars(94)).toBe(2)
    expect(learnStars(80)).toBe(2)
    expect(learnStars(79)).toBe(1)
    expect(learnStars(60)).toBe(1)
    expect(learnStars(59)).toBe(0)
  })

  it('wrong keys never change the stars', () => {
    expect(watchStars(95, 80, 0)).toBe(watchStars(95, 80, 9))
    expect(learnStars(80, 0)).toBe(learnStars(80, 9))
  })

  it('uses the percent the big number shows: a Learn run from scoreRun gets the stars of its percent', () => {
    // 8 notes, 6 first try: 75% shown, so 1 star.
    const run = scoreRun(learnSummary({ total: 8, hit: 8, wrong: 31, firstTry: 6 }), 'learn', 100)!
    expect(run.pitchPercent).toBe(75)
    expect(starsFor(run)).toBe(1)
  })
})
