import { describe, expect, it } from 'vitest'
import {
  DEFAULT_TEMPO,
  hasSavedTempo,
  TEMPO_STEPS,
  faster,
  loadTempo,
  nearestTempo,
  roundWasClean,
  saveTempo,
  slower,
  speedOf,
  stepUpAfterRun,
  wentWell,
  type TempoStorage
} from './tempo'

/** A storage that keeps values in a Map, like localStorage would. */
function memoryStorage(initial: Record<string, string> = {}): TempoStorage & {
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
const brokenStorage: TempoStorage = {
  getItem: () => {
    throw new Error('no storage')
  },
  setItem: () => {
    throw new Error('no storage')
  }
}

describe('tempo steps', () => {
  it('has the eight steps from 25 to 100 percent', () => {
    expect([...TEMPO_STEPS]).toEqual([25, 40, 50, 60, 70, 80, 90, 100])
  })

  it('defaults to 50 percent, so a new song opens at half speed', () => {
    expect(DEFAULT_TEMPO).toBe(50)
  })
})

describe('nearestTempo', () => {
  it('keeps a step as it is', () => {
    expect(nearestTempo(60)).toBe(60)
  })

  it('snaps a number between steps to the nearer one', () => {
    expect(nearestTempo(56)).toBe(60)
    expect(nearestTempo(44)).toBe(40)
  })

  it('clamps numbers below the first step and above the last', () => {
    expect(nearestTempo(0)).toBe(25)
    expect(nearestTempo(-50)).toBe(25)
    expect(nearestTempo(250)).toBe(100)
  })

  it('gives the default 50 for numbers that are not finite', () => {
    expect(nearestTempo(Number.NaN)).toBe(50)
    expect(nearestTempo(Number.POSITIVE_INFINITY)).toBe(50)
    expect(nearestTempo(Number.NEGATIVE_INFINITY)).toBe(50)
  })

  it('clamps huge finite numbers to the ends', () => {
    expect(nearestTempo(1e308)).toBe(100)
    expect(nearestTempo(-1e308)).toBe(25)
  })

  it('sends a number exactly between two steps to the lower step', () => {
    expect(nearestTempo(55)).toBe(50)
    expect(nearestTempo(32.5)).toBe(25)
    expect(nearestTempo(95)).toBe(90)
  })
})

describe('slower and faster', () => {
  it('moves to the neighbouring step', () => {
    expect(slower(60)).toBe(50)
    expect(faster(60)).toBe(70)
  })

  it('stays at 25 when going slower from the first step', () => {
    expect(slower(25)).toBe(25)
  })

  it('stays at 100 when going faster from the last step', () => {
    expect(faster(100)).toBe(100)
  })

  it('moves from the nearest step when given a number between steps', () => {
    expect(slower(56)).toBe(50)
    expect(faster(56)).toBe(70)
  })

  it('treats NaN as the default 50: slower gives 40, faster gives 60', () => {
    expect(slower(Number.NaN)).toBe(40)
    expect(faster(Number.NaN)).toBe(60)
  })
})

describe('speedOf', () => {
  it('turns a percent into a clock speed', () => {
    expect(speedOf(100)).toBe(1)
    expect(speedOf(50)).toBe(0.5)
    expect(speedOf(25)).toBe(0.25)
  })
})

describe('wentWell', () => {
  it('is true for a perfect run', () => {
    expect(wentWell({ total: 20, hit: 20, wrong: 0 })).toBe(true)
  })

  it('is false when fewer than 90 percent of the notes were hit', () => {
    expect(wentWell({ total: 10, hit: 8, wrong: 0 })).toBe(false)
  })

  it('allows one slip in a short run: 5 of 5 hit with 1 wrong is true', () => {
    expect(wentWell({ total: 5, hit: 5, wrong: 1 })).toBe(true)
  })

  it('is false for 5 of 5 hit with 2 wrong', () => {
    expect(wentWell({ total: 5, hit: 5, wrong: 2 })).toBe(false)
  })

  it('is false at 89 of 100 hit and true at 90 of 100', () => {
    expect(wentWell({ total: 100, hit: 89, wrong: 0 })).toBe(false)
    expect(wentWell({ total: 100, hit: 90, wrong: 0 })).toBe(true)
  })

  it('allows 10 wrong in 100 notes but not 11', () => {
    expect(wentWell({ total: 100, hit: 100, wrong: 10 })).toBe(true)
    expect(wentWell({ total: 100, hit: 100, wrong: 11 })).toBe(false)
  })

  it('is false when the song has no notes', () => {
    expect(wentWell({ total: 0, hit: 0, wrong: 0 })).toBe(false)
  })

  it('is false for negative or non-finite counts', () => {
    expect(wentWell({ total: -10, hit: -10, wrong: 0 })).toBe(false)
    expect(wentWell({ total: 10, hit: 10, wrong: -1 })).toBe(false)
    expect(wentWell({ total: Number.NaN, hit: 0, wrong: 0 })).toBe(false)
    expect(wentWell({ total: 10, hit: Number.POSITIVE_INFINITY, wrong: 0 })).toBe(false)
    expect(wentWell({ total: 10, hit: 10, wrong: Number.NaN })).toBe(false)
  })
})

describe('stepUpAfterRun', () => {
  const good = { total: 10, hit: 10, wrong: 0 }
  const poor = { total: 10, hit: 5, wrong: 5 }

  it('goes up one step after a good run when auto is on', () => {
    expect(stepUpAfterRun(60, good, true, 'learn', 2)).toBe(70)
  })

  it('goes up to 100 from 90', () => {
    expect(stepUpAfterRun(90, good, true, 'learn', 2)).toBe(100)
  })

  it('does nothing after a poor run', () => {
    expect(stepUpAfterRun(60, poor, true, 'learn', 2)).toBeUndefined()
  })

  it('does nothing when auto is off', () => {
    expect(stepUpAfterRun(60, good, false, 'learn', 2)).toBeUndefined()
  })

  it('does nothing when already at 100', () => {
    expect(stepUpAfterRun(100, good, true, 'learn', 2)).toBeUndefined()
  })

  it('snaps a percent that is not a step before stepping up: 52 snaps to 50 and goes to 60', () => {
    expect(stepUpAfterRun(52, good, true, 'learn', 2)).toBe(60)
  })

  it('snaps 56 to 60 first, so the step after it is 70', () => {
    expect(stepUpAfterRun(56, good, true, 'learn', 2)).toBe(70)
  })

  it('does nothing when a non-step percent snaps to 100: 97 gives undefined', () => {
    expect(stepUpAfterRun(97, good, true, 'learn', 2)).toBeUndefined()
  })

  it('never steps up for a non-finite percent', () => {
    expect(stepUpAfterRun(Number.NaN, good, true, 'learn', 2)).toBeUndefined()
    expect(stepUpAfterRun(Number.POSITIVE_INFINITY, good, true, 'learn', 2)).toBeUndefined()
    expect(stepUpAfterRun(Number.NEGATIVE_INFINITY, good, true, 'learn', 2)).toBeUndefined()
  })
})

describe('loadTempo', () => {
  it('gives 50 and auto on when nothing is stored', () => {
    expect(loadTempo(memoryStorage(), 'song-1')).toEqual({ percent: 50, auto: true })
  })

  it('reads the value stored under tempo:<songId>', () => {
    const storage = memoryStorage({
      'tempo:song-1': JSON.stringify({ percent: 50, auto: false })
    })
    expect(loadTempo(storage, 'song-1')).toEqual({ percent: 50, auto: false })
  })

  it('does not read another song\'s value', () => {
    const storage = memoryStorage({
      'tempo:song-2': JSON.stringify({ percent: 40, auto: false })
    })
    expect(loadTempo(storage, 'song-1')).toEqual({ percent: 50, auto: true })
  })

  it('gives the defaults for corrupt stored text', () => {
    const storage = memoryStorage({ 'tempo:song-1': '{not json' })
    expect(loadTempo(storage, 'song-1')).toEqual({ percent: 50, auto: true })
  })

  it('gives the defaults when the stored value has the wrong shape', () => {
    const storage = memoryStorage({
      'tempo:song-1': JSON.stringify({ percent: 'fast', auto: 'yes' })
    })
    expect(loadTempo(storage, 'song-1')).toEqual({ percent: 50, auto: true })
  })

  it('snaps a stored percent that is not a step', () => {
    const storage = memoryStorage({
      'tempo:song-1': JSON.stringify({ percent: 37, auto: true })
    })
    expect(loadTempo(storage, 'song-1')).toEqual({ percent: 40, auto: true })
  })

  it('gives the defaults when storage throws', () => {
    expect(loadTempo(brokenStorage, 'song-1')).toEqual({ percent: 50, auto: true })
  })
})

describe('saveTempo', () => {
  it('writes the value under tempo:<songId> as JSON', () => {
    const storage = memoryStorage()
    saveTempo(storage, 'song-1', { percent: 60, auto: false })
    expect(storage.data.get('tempo:song-1')).toBe(JSON.stringify({ percent: 60, auto: false }))
  })

  it('round-trips through loadTempo', () => {
    const storage = memoryStorage()
    saveTempo(storage, 'song-1', { percent: 25, auto: false })
    expect(loadTempo(storage, 'song-1')).toEqual({ percent: 25, auto: false })
  })

  it('does not throw when storage throws', () => {
    expect(() => saveTempo(brokenStorage, 'song-1', { percent: 60, auto: true })).not.toThrow()
  })
})

describe('hasSavedTempo', () => {
  it('is false when nothing is stored for the song', () => {
    expect(hasSavedTempo(memoryStorage(), 'song-1')).toBe(false)
  })

  it('is true once a setting is stored for that song, even one equal to the default', () => {
    const storage = memoryStorage()
    saveTempo(storage, 'song-1', { percent: 50, auto: true })
    expect(hasSavedTempo(storage, 'song-1')).toBe(true)
  })

  it('is false for another song', () => {
    const storage = memoryStorage()
    saveTempo(storage, 'song-2', { percent: 60, auto: false })
    expect(hasSavedTempo(storage, 'song-1')).toBe(false)
  })

  it('is false when storage throws', () => {
    expect(hasSavedTempo(brokenStorage, 'song-1')).toBe(false)
  })
})

describe('roundWasClean', () => {
  const sum = (over: Partial<{ total: number; hit: number; wrong: number; onTime: number }> = {}) => ({
    total: 10,
    hit: 10,
    wrong: 0,
    onTime: 10,
    ...over
  })

  it('is a good Learn round: timing is not looked at', () => {
    expect(roundWasClean(sum({ onTime: 0 }), 'learn')).toBe(true)
    expect(roundWasClean(sum({ hit: 8 }), 'learn')).toBe(false)
  })

  it('needs at least 70% of the hit notes on time in Play along', () => {
    expect(roundWasClean(sum({ onTime: 7 }), 'watch')).toBe(true)
    expect(roundWasClean(sum({ onTime: 6 }), 'watch')).toBe(false)
    // 70% of 20 hit notes is 14; compare counts: 13 is under.
    expect(roundWasClean(sum({ total: 20, hit: 20, onTime: 14 }), 'watch')).toBe(true)
    expect(roundWasClean(sum({ total: 20, hit: 20, onTime: 13 }), 'watch')).toBe(false)
  })

  it('is not clean in Play along when the summary has no on-time count', () => {
    expect(roundWasClean({ total: 10, hit: 10, wrong: 0 }, 'watch')).toBe(false)
  })

  it('allows no wrong key at all, in a short section or a long one', () => {
    expect(roundWasClean(sum({ total: 4, hit: 4, onTime: 4, wrong: 1 }), 'learn')).toBe(false)
    expect(roundWasClean(sum({ total: 4, hit: 4, onTime: 4, wrong: 0 }), 'learn')).toBe(true)
    expect(roundWasClean(sum({ total: 5, hit: 5, onTime: 5, wrong: 1 }), 'learn')).toBe(false)
    expect(roundWasClean(sum({ total: 20, hit: 20, onTime: 20, wrong: 1 }), 'watch')).toBe(false)
  })

  it('is false when wentWell is false', () => {
    expect(roundWasClean(sum({ total: 0, hit: 0, onTime: 0 }), 'learn')).toBe(false)
  })
})

describe('stepUpAfterRun after two clean rounds', () => {
  const good = { total: 10, hit: 10, wrong: 0, onTime: 10 }

  it('does not step up on the first clean round', () => {
    expect(stepUpAfterRun(60, good, true, 'learn', 1)).toBeUndefined()
  })

  it('steps up on the second clean round in a row', () => {
    expect(stepUpAfterRun(60, good, true, 'learn', 2)).toBe(70)
    expect(stepUpAfterRun(60, good, true, 'watch', 3)).toBe(70)
  })

  it('does not step up on a Play along round with poor timing, however long the streak', () => {
    expect(stepUpAfterRun(60, { ...good, onTime: 6 }, true, 'watch', 5)).toBeUndefined()
  })

  it('does not step up on a 4-note loop with one wrong key', () => {
    expect(stepUpAfterRun(60, { total: 4, hit: 4, wrong: 1, onTime: 4 }, true, 'learn', 2)).toBeUndefined()
  })
})
