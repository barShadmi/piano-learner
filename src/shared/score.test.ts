import { describe, expect, it } from 'vitest'
import type { MatchSummary } from './matching'
import {
  bestText,
  isBetter,
  loadBest,
  saveBest,
  scoreRun,
  scoreText,
  type RunScore,
  type ScoreStorage
} from './score'

/** A storage that keeps values in a Map, like localStorage would. */
function memoryStorage(initial: Record<string, string> = {}): ScoreStorage & {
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
const brokenStorage: ScoreStorage = {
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

/** A finished Learn run: 14 notes, all right, 2 wrong keys. */
function learnSummary(over: Partial<MatchSummary> = {}): MatchSummary {
  return {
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
    const run = scoreRun(learnSummary(), 'learn', 100)
    expect(run?.pitchPercent).toBe(100)
    expect(run?.timingPercent).toBeUndefined()
  })

  it('has no timing percent when no note was hit', () => {
    const run = scoreRun(watchSummary({ hit: 0, onTime: 0, early: 0, late: 0, missed: 14 }), 'watch', 70)
    expect(run?.pitchPercent).toBe(0)
    expect(run?.timingPercent).toBeUndefined()
  })
})

describe('scoreText', () => {
  it('gives the Watch sentence with early and late counts', () => {
    const run = scoreRun(watchSummary(), 'watch', 70)
    expect(scoreText(run as RunScore)).toBe(
      'Finished. Right notes: 12 of 14 (86%). On time: 10 of 12 (83%). Early 1, late 1. Wrong keys: 1.'
    )
  })

  it('gives the Learn sentence without any timing', () => {
    const run = scoreRun(learnSummary(), 'learn', 100)
    expect(scoreText(run as RunScore)).toBe(
      'Finished. Right notes: 14 of 14 (100%). Wrong keys: 2. Learn waits for you, so timing is not scored.'
    )
  })

  it('says none played instead of the on-time count when no note was hit', () => {
    const run = scoreRun(watchSummary({ hit: 0, onTime: 0, early: 0, late: 0, missed: 14, wrong: 1 }), 'watch', 70)
    expect(scoreText(run as RunScore)).toBe(
      'Finished. Right notes: 0 of 14 (0%). On time: none played. Wrong keys: 1.'
    )
  })

  it('writes a one-note run with the same words', () => {
    const run = scoreRun(watchSummary({ total: 1, hit: 1, onTime: 1, early: 0, late: 0, missed: 0, wrong: 0 }), 'watch', 100)
    expect(scoreText(run as RunScore)).toBe(
      'Finished. Right notes: 1 of 1 (100%). On time: 1 of 1 (100%). Early 0, late 0. Wrong keys: 0.'
    )
  })
})

describe('isBetter', () => {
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
    expect(loadBest(memoryStorage(), 'song-1', 'watch')).toBeUndefined()
  })

  it('reads back what saveBest wrote under score:<songId>:<mode>', () => {
    const storage = memoryStorage()
    const best = score({ mode: 'learn', timingPercent: undefined })
    saveBest(storage, 'song-1', best)
    expect(storage.data.has('score:song-1:learn')).toBe(true)
    expect(loadBest(storage, 'song-1', 'learn')).toEqual(best)
  })

  it('does not read the best of another song or another mode', () => {
    const storage = memoryStorage()
    saveBest(storage, 'song-2', score())
    saveBest(storage, 'song-1', score({ mode: 'learn', timingPercent: undefined }))
    expect(loadBest(storage, 'song-1', 'watch')).toBeUndefined()
  })

  it('gives undefined for corrupt stored text', () => {
    const storage = memoryStorage({ 'score:song-1:watch': '{not json' })
    expect(loadBest(storage, 'song-1', 'watch')).toBeUndefined()
  })

  it('gives undefined when the stored value is not an object', () => {
    const storage = memoryStorage({ 'score:song-1:watch': JSON.stringify(92) })
    expect(loadBest(storage, 'song-1', 'watch')).toBeUndefined()
  })

  it('gives undefined when the stored mode is not the mode it is read for', () => {
    const storage = memoryStorage({ 'score:song-1:watch': JSON.stringify(score({ mode: 'learn' })) })
    expect(loadBest(storage, 'song-1', 'watch')).toBeUndefined()
  })

  it('gives undefined when the stored mode is not a known mode', () => {
    const storage = memoryStorage({
      'score:song-1:watch': JSON.stringify({ ...score(), mode: 'listen' })
    })
    expect(loadBest(storage, 'song-1', 'watch')).toBeUndefined()
  })

  it('gives undefined when a right-note percent is above 100', () => {
    const storage = memoryStorage({ 'score:song-1:watch': JSON.stringify(score({ pitchPercent: 101 })) })
    expect(loadBest(storage, 'song-1', 'watch')).toBeUndefined()
  })

  it('gives undefined when a timing percent is below 0', () => {
    const storage = memoryStorage({ 'score:song-1:watch': JSON.stringify(score({ timingPercent: -1 })) })
    expect(loadBest(storage, 'song-1', 'watch')).toBeUndefined()
  })

  it('gives undefined when the tempo percent is outside 0 to 100', () => {
    const storage = memoryStorage({ 'score:song-1:watch': JSON.stringify(score({ tempoPercent: 150 })) })
    expect(loadBest(storage, 'song-1', 'watch')).toBeUndefined()
  })

  it('gives undefined when a count is not a whole number', () => {
    const storage = memoryStorage({ 'score:song-1:watch': JSON.stringify(score({ early: 1.5 })) })
    expect(loadBest(storage, 'song-1', 'watch')).toBeUndefined()
  })

  it('gives undefined when more notes were hit than asked for', () => {
    const storage = memoryStorage({ 'score:song-1:watch': JSON.stringify(score({ hit: 15 })) })
    expect(loadBest(storage, 'song-1', 'watch')).toBeUndefined()
  })

  it('gives undefined when a field has the wrong type', () => {
    const storage = memoryStorage({
      'score:song-1:watch': JSON.stringify({ ...score(), pitchPercent: '92' })
    })
    expect(loadBest(storage, 'song-1', 'watch')).toBeUndefined()
  })

  it('gives undefined when a field is missing', () => {
    const missing: Partial<RunScore> = score()
    delete missing.wrong
    const storage = memoryStorage({ 'score:song-1:watch': JSON.stringify(missing) })
    expect(loadBest(storage, 'song-1', 'watch')).toBeUndefined()
  })

  it('gives undefined when storage throws', () => {
    expect(loadBest(brokenStorage, 'song-1', 'watch')).toBeUndefined()
  })
})

describe('saveBest', () => {
  it('writes the score as JSON under score:<songId>:<mode>', () => {
    const storage = memoryStorage()
    const best = score()
    saveBest(storage, 'song-1', best)
    expect(JSON.parse(storage.data.get('score:song-1:watch') as string)).toEqual(best)
  })

  it('does not throw when storage throws', () => {
    expect(() => saveBest(brokenStorage, 'song-1', score())).not.toThrow()
  })
})

describe('bestText', () => {
  it('says New best for a Watch run that beat the old one', () => {
    expect(bestText(score({ pitchPercent: 92, timingPercent: 80, tempoPercent: 70 }), true)).toBe(
      'New best! 92% right, 80% on time, at 70% speed.'
    )
  })

  it('names the old Watch best without New best', () => {
    expect(bestText(score({ pitchPercent: 92, timingPercent: 80, tempoPercent: 70 }), false)).toBe(
      'Best Watch run: 92% right, 80% on time, at 70% speed.'
    )
  })

  it('says New best for a Learn run that beat the old one, without timing', () => {
    expect(bestText(score({ mode: 'learn', pitchPercent: 100, timingPercent: undefined, tempoPercent: 100 }), true)).toBe(
      'New best! 100% right, at 100% speed.'
    )
  })

  it('names the old Learn best without New best, without timing', () => {
    expect(bestText(score({ mode: 'learn', pitchPercent: 100, timingPercent: undefined, tempoPercent: 100 }), false)).toBe(
      'Best Learn run: 100% right, at 100% speed.'
    )
  })

  it('shows 0% on time for a Watch best with no note hit', () => {
    expect(bestText(score({ pitchPercent: 0, timingPercent: undefined, tempoPercent: 70 }), true)).toBe(
      'New best! 0% right, 0% on time, at 70% speed.'
    )
  })
})
