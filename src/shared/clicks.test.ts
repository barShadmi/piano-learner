import { describe, expect, it } from 'vitest'
import { barOf, beatsOfBar, countInClicks, metronomeClicks, toEngineClicks } from './clicks'

// 120 bpm in 4/4: a bar is 2 seconds, a beat is 0.5 seconds.
const FOUR_BARS = { measureStartsS: [0, 2, 4, 6], beatsPerBar: [4, 4, 4, 4], endS: 8 }

describe('beatsOfBar', () => {
  it('gives the start, the beat step and the beat count of a 4/4 bar', () => {
    expect(beatsOfBar(FOUR_BARS.measureStartsS, FOUR_BARS.beatsPerBar, FOUR_BARS.endS, 0)).toEqual({
      startS: 0,
      stepS: 0.5,
      beats: 4
    })
  })

  it('gives the last bar its length up to the end of the song', () => {
    expect(beatsOfBar(FOUR_BARS.measureStartsS, FOUR_BARS.beatsPerBar, FOUR_BARS.endS, 3)).toEqual({
      startS: 6,
      stepS: 0.5,
      beats: 4
    })
  })

  it('gives 3 beats of 0.5 seconds for a 3/4 bar', () => {
    expect(beatsOfBar([0, 1.5, 3], [3, 3, 3], 4.5, 1)).toEqual({ startS: 1.5, stepS: 0.5, beats: 3 })
  })

  it('gives 6 clicks for a 6/8 bar of 3 seconds', () => {
    expect(beatsOfBar([0, 3], [6, 6], 6, 0)).toEqual({ startS: 0, stepS: 0.5, beats: 6 })
  })

  it('uses each bar own length when the tempo changes', () => {
    // Bar 1 is 1 second long, so its beats are 0.25 seconds apart.
    expect(beatsOfBar([0, 2, 3], [4, 4, 4], 4, 1)).toEqual({ startS: 2, stepS: 0.25, beats: 4 })
  })

  it('gives no beats for a bar after the end of the song', () => {
    const bar = beatsOfBar(FOUR_BARS.measureStartsS, FOUR_BARS.beatsPerBar, FOUR_BARS.endS, 4)
    expect(bar.beats).toBe(0)
    expect(bar.stepS).toBe(0)
  })
})

describe('countInClicks', () => {
  it('counts in one bar before bar 0 at the bar own length, the first click accented', () => {
    expect(countInClicks({ anchorBar: 0, ...FOUR_BARS })).toEqual([
      { atS: -2, accent: true },
      { atS: -1.5, accent: false },
      { atS: -1, accent: false },
      { atS: -0.5, accent: false }
    ])
  })

  it('fills the span of the previous bar when the anchor is a later bar', () => {
    expect(countInClicks({ anchorBar: 1, ...FOUR_BARS })).toEqual([
      { atS: 0, accent: true },
      { atS: 0.5, accent: false },
      { atS: 1, accent: false },
      { atS: 1.5, accent: false }
    ])
  })

  it('uses the previous bar length when the tempo changed before the anchor', () => {
    // Bar 1 is 1 second long, so the count-in is 4 clicks 0.25 seconds apart, ending at 2.75 before bar 2 (3 s).
    const clicks = countInClicks({
      anchorBar: 2,
      measureStartsS: [0, 2, 3],
      beatsPerBar: [4, 4, 4],
      endS: 4
    })
    expect(clicks).toEqual([
      { atS: 2, accent: true },
      { atS: 2.25, accent: false },
      { atS: 2.5, accent: false },
      { atS: 2.75, accent: false }
    ])
  })

  it('gives 3 clicks for a 3/4 count-in', () => {
    expect(countInClicks({ anchorBar: 1, measureStartsS: [0, 1.5, 3], beatsPerBar: [3, 3, 3], endS: 4.5 })).toEqual([
      { atS: 0, accent: true },
      { atS: 0.5, accent: false },
      { atS: 1, accent: false }
    ])
  })

  it('gives 6 clicks for a 6/8 count-in', () => {
    const clicks = countInClicks({ anchorBar: 1, measureStartsS: [0, 3], beatsPerBar: [6, 6], endS: 6 })
    expect(clicks.map((c) => c.atS)).toEqual([0, 0.5, 1, 1.5, 2, 2.5])
    expect(clicks.map((c) => c.accent)).toEqual([true, false, false, false, false, false])
  })

  it('gives 3 clicks before bar 0 of a 3/4 song', () => {
    const clicks = countInClicks({ anchorBar: 0, measureStartsS: [0, 1.5, 3], beatsPerBar: [3, 3, 3], endS: 4.5 })
    expect(clicks.map((c) => c.atS)).toEqual([-1.5, -1, -0.5])
  })

  it('gives no clicks for an anchor bar after the end of the song', () => {
    expect(countInClicks({ anchorBar: 4, ...FOUR_BARS })).toEqual([])
  })
})

describe('metronomeClicks', () => {
  it('gives every beat from 0 with the accent on beat 1 of each bar', () => {
    const clicks = metronomeClicks({ fromS: 0, toS: 4, ...FOUR_BARS })
    expect(clicks.map((c) => c.atS)).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5])
    expect(clicks.filter((c) => c.accent).map((c) => c.atS)).toEqual([0, 2])
  })

  it('includes fromS and leaves out toS', () => {
    const clicks = metronomeClicks({ fromS: 1, toS: 2.5, ...FOUR_BARS })
    expect(clicks).toEqual([
      { atS: 1, accent: false },
      { atS: 1.5, accent: false },
      { atS: 2, accent: true }
    ])
  })

  it('accents beat 1 of every 3/4 bar', () => {
    const clicks = metronomeClicks({ fromS: 0, toS: 4.5, measureStartsS: [0, 1.5, 3], beatsPerBar: [3, 3, 3], endS: 4.5 })
    expect(clicks.map((c) => c.atS)).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4])
    expect(clicks.filter((c) => c.accent).map((c) => c.atS)).toEqual([0, 1.5, 3])
  })

  it('gives 6 clicks per 6/8 bar with the accent on beat 1 only', () => {
    const clicks = metronomeClicks({ fromS: 0, toS: 6, measureStartsS: [0, 3], beatsPerBar: [6, 6], endS: 6 })
    expect(clicks).toHaveLength(12)
    expect(clicks.filter((c) => c.accent).map((c) => c.atS)).toEqual([0, 3])
  })

  it('never gives a click at or after the end of the song', () => {
    // The last bar is 1 second long with 4 beats, so its clicks are 0.25 seconds apart and stop before 3.
    const clicks = metronomeClicks({ fromS: 0, toS: 100, measureStartsS: [0, 2], beatsPerBar: [4, 4], endS: 3 })
    expect(clicks.map((c) => c.atS)).toEqual([0, 0.5, 1, 1.5, 2, 2.25, 2.5, 2.75])
    expect(clicks.every((c) => c.atS < 3)).toBe(true)
  })

  it('gives nothing for a window after the end of the song', () => {
    expect(metronomeClicks({ fromS: 8, toS: 20, ...FOUR_BARS })).toEqual([])
  })
})

describe('barOf', () => {
  const starts = [0, 2, 4, 6]

  it('gives the bar that contains a time', () => {
    expect(barOf(starts, 0)).toBe(0)
    expect(barOf(starts, 1.9)).toBe(0)
    expect(barOf(starts, 2)).toBe(1)
    expect(barOf(starts, 7)).toBe(3)
  })

  it('gives bar 0 before the first bar', () => {
    expect(barOf(starts, -1)).toBe(0)
  })

  it('gives the last bar after the end', () => {
    expect(barOf(starts, 100)).toBe(3)
  })

  it('gives bar 0 when there are no bars', () => {
    expect(barOf([], 5)).toBe(0)
  })
})

describe('toEngineClicks', () => {
  const clicks = [
    { atS: 0, accent: true },
    { atS: 0.5, accent: false },
    { atS: 1, accent: false }
  ]

  it('shifts times so that now is 0, in milliseconds', () => {
    expect(toEngineClicks(clicks, 0.25, 1)).toEqual([
      { timeMs: 250, accent: false },
      { timeMs: 750, accent: false }
    ])
  })

  it('divides by the speed, so half speed doubles the wait', () => {
    expect(toEngineClicks(clicks, 0, 0.5)).toEqual([
      { timeMs: 0, accent: true },
      { timeMs: 1000, accent: false },
      { timeMs: 2000, accent: false }
    ])
  })

  it('drops clicks that are already in the past', () => {
    expect(toEngineClicks([{ atS: -2, accent: true }, ...clicks], 0.5, 1)).toEqual([
      { timeMs: 0, accent: false },
      { timeMs: 500, accent: false }
    ])
  })

  it('keeps a click that is only a rounding error before now, at 0', () => {
    expect(toEngineClicks([{ atS: 0.4999999, accent: true }], 0.5, 1)).toEqual([{ timeMs: 0, accent: true }])
  })

  it('sorts the clicks by time', () => {
    expect(
      toEngineClicks(
        [
          { atS: 2, accent: false },
          { atS: 1, accent: true }
        ],
        0,
        1
      )
    ).toEqual([
      { timeMs: 1000, accent: true },
      { timeMs: 2000, accent: false }
    ])
  })

  it('gives no clicks for a speed that is not above zero', () => {
    expect(toEngineClicks(clicks, 0, 0)).toEqual([])
    expect(toEngineClicks(clicks, 0, Number.NaN)).toEqual([])
  })
})
