// @vitest-environment jsdom
import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MidiEvent } from '../../../shared/audio'
import type { MatchNote } from '../../../shared/matching'
import { matchStatusText, useMatching, type Matching } from './useMatching'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const NOTES: MatchNote[] = [
  { id: 'a', pitch: 60, startS: 1, durationS: 0.5, hand: 'right' },
  { id: 'b', pitch: 64, startS: 2, durationS: 0.5, hand: 'right' },
  { id: 'c', pitch: 48, startS: 3, durationS: 0.5, hand: 'left' }
]

let root: Root
let host: HTMLElement
let nowS: number
const listeners: Array<(events: readonly MidiEvent[]) => void> = []
const holder: { value?: Matching } = {}
const cur = (): Matching => holder.value!

// A key delivered the moment it is pressed: stamped with the clock the screen reads, so it never looks late.
const on = (note: number, velocity = 80): MidiEvent => ({ kind: 'on', note, velocity, timeUs: performance.now() * 1000 })
const off = (note: number): MidiEvent => ({ kind: 'off', note, velocity: 0, timeUs: performance.now() * 1000 })

function Harness({
  active,
  notes,
  raw,
  others,
  windowS,
  speed
}: {
  active: boolean
  notes: readonly MatchNote[]
  raw?: boolean
  others?: readonly MatchNote[]
  windowS?: number
  speed?: number
}) {
  const matching = useMatching({
    notes,
    others,
    clock: { nowSeconds: () => nowS, speed },
    windowS,
    subscribe: (cb) => {
      listeners.push(cb)
      return () => {
        listeners.splice(listeners.indexOf(cb), 1)
      }
    },
    active,
    raw
  })
  useEffect(() => {
    holder.value = matching
  })
  return null
}

async function show(active = true, notes: readonly MatchNote[] = NOTES, raw?: boolean, others?: readonly MatchNote[]) {
  await act(async () => {
    root.render(<Harness active={active} notes={notes} raw={raw} others={others} />)
  })
}

async function send(...events: MidiEvent[]) {
  await act(async () => {
    for (const l of listeners) l(events)
  })
}

async function advance(ms: number) {
  await act(async () => {
    vi.advanceTimersByTime(ms)
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  nowS = 0
  listeners.length = 0
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('useMatching', () => {
  it('a key on time is a hit: the note and the key are marked, and the count shows within half a second', async () => {
    await show()
    nowS = 1.05
    await send(on(60))
    expect(cur().marks.get('a')).toBe('hit')
    expect(cur().keyMarks.get(60)).toBe('hit')
    // The count is only published twice a second.
    expect(cur().summary.hit).toBe(0)
    await advance(500)
    expect(cur().summary.hit).toBe(1)
    expect(cur().summary.waiting).toBe(2)
  })

  it('a hit key mark stays a full second, as long as the fade', async () => {
    await show()
    nowS = 1
    await send(on(60))
    await advance(900)
    expect(cur().keyMarks.get(60)).toBe('hit')
    await advance(150)
    expect(cur().keyMarks.has(60)).toBe(false)
  })

  it('a second press of the same key gets a new sequence number, so its badge fade starts again', async () => {
    await show()
    nowS = 1
    await send(on(61))
    const first = cur().keySeq.get(61)
    expect(first).toBeDefined()
    await advance(600)
    await send(on(61))
    expect(cur().keySeq.get(61)).not.toBe(first)
    // The first press's timer must not remove the second press's mark.
    await advance(500)
    expect(cur().keyMarks.get(61)).toBe('wrong')
    await advance(600)
    expect(cur().keyMarks.has(61)).toBe(false)
    expect(cur().keySeq.has(61)).toBe(false)
  })

  it('a wrong key is marked wrong on its key for about a second, and counted', async () => {
    await show()
    nowS = 1
    await send(on(61))
    expect(cur().keyMarks.get(61)).toBe('wrong')
    expect(cur().marks.get('a')).toBeUndefined()
    await advance(500)
    expect(cur().summary.wrong).toBe(1)
    expect(cur().keyMarks.get(61)).toBe('wrong')
    await advance(600)
    expect(cur().keyMarks.has(61)).toBe(false)
  })

  it('a note nobody played is missed once the window has passed', async () => {
    await show()
    nowS = 1.2
    await advance(100)
    expect(cur().marks.get('a')).toBeUndefined()
    nowS = 1.4
    await advance(100)
    expect(cur().marks.get('a')).toBe('missed')
    await advance(500)
    expect(cur().summary.missed).toBe(1)
  })

  it('a key after the note was missed is wrong, not a hit', async () => {
    await show()
    nowS = 1.4
    await advance(100)
    await send(on(60))
    expect(cur().marks.get('a')).toBe('missed')
    expect(cur().keyMarks.get(60)).toBe('wrong')
  })

  it('does nothing while it is not active (Listen, paused, idle)', async () => {
    await show(false)
    nowS = 1
    await send(on(60))
    nowS = 9
    await advance(1000)
    expect(cur().marks.get('a')).toBeUndefined()
    expect(cur().keyMarks.size).toBe(0)
    expect(cur().summary).toMatchObject({ hit: 0, missed: 0, wrong: 0, waiting: 3 })
  })

  it('ignores key releases and presses with velocity 0', async () => {
    await show()
    nowS = 1
    await send(off(60), on(60, 0))
    await advance(500)
    expect(cur().summary).toMatchObject({ hit: 0, wrong: 0 })
  })

  it('keeps the order of a batch: two notes of one chord are both matched', async () => {
    await show(true, [
      { id: 'x', pitch: 60, startS: 1, durationS: 0.5, hand: 'right' },
      { id: 'y', pitch: 60, startS: 1.1, durationS: 0.5, hand: 'right' }
    ])
    nowS = 1.02
    await send(on(60), on(60))
    expect(cur().marks.get('x')).toBe('hit')
    expect(cur().marks.get('y')).toBe('hit')
  })

  it('restart clears the marks and the counts', async () => {
    await show()
    nowS = 1
    await send(on(60), on(61))
    await advance(500)
    expect(cur().summary.hit).toBe(1)
    await act(async () => cur().restart(0))
    expect(cur().marks.get('a')).toBeUndefined()
    expect(cur().keyMarks.size).toBe(0)
    expect(cur().summary).toMatchObject({ total: 3, hit: 0, wrong: 0, waiting: 3 })
    // And it matches again from the start.
    nowS = 1
    await send(on(60))
    expect(cur().marks.get('a')).toBe('hit')
  })

  it('readSummary gives the counts at once, before the next render publishes them', async () => {
    await show()
    nowS = 1
    await send(on(60))
    expect(cur().readSummary().hit).toBe(1)
    act(() => cur().finish())
    expect(cur().readSummary()).toMatchObject({ hit: 1, missed: 2 })
  })

  it('readSlipTimes gives the start of each missed note and the time of each wrong key', async () => {
    await show()
    nowS = 1
    await send(on(60))
    nowS = 2.05
    await send(on(70))
    act(() => cur().finish())
    // Note a was hit on time; b and c are missed; the wrong key 70 was pressed at 2.05.
    expect(cur().readSlipTimes()).toEqual([2, 3, 2.05])
  })

  it('readDetail gives each note hit or missed with its delta, and the wrong keys, for the replay', async () => {
    await show()
    nowS = 1.1
    await send(on(60))
    nowS = 2.05
    await send(on(70))
    act(() => cur().finish())
    const detail = cur().readDetail()
    expect(detail.notes.map((n) => [n.id, n.s])).toEqual([['a', 'hit'], ['b', 'missed'], ['c', 'missed']])
    expect(detail.notes[0].d).toBeCloseTo(0.1, 2)
    expect(detail.notes[1].d).toBeUndefined()
    expect(detail.wrong).toEqual([{ p: 70, t: 2.05 }])
    expect(cur().readDetail(false).notes[0].d).toBeUndefined()
  })

  it('restart in the middle of the song leaves out the notes that are already past', async () => {
    await show()
    await act(async () => cur().restart(2.5))
    expect(cur().summary.total).toBe(1)
    nowS = 9
    await advance(100)
    expect(cur().marks.get('a')).toBeUndefined()
    expect(cur().marks.get('c')).toBe('missed')
  })

  it('finish marks every note nobody played as missed and publishes at once', async () => {
    await show()
    nowS = 1
    await send(on(60))
    await act(async () => cur().finish())
    expect(cur().marks.get('b')).toBe('missed')
    expect(cur().marks.get('c')).toBe('missed')
    expect(cur().summary).toMatchObject({ total: 3, hit: 1, missed: 2, waiting: 0 })
  })

  it('the marks object changes its version when a mark is set, so the drawing notices', async () => {
    await show()
    const v = cur().marks.version
    nowS = 1
    await send(on(60))
    expect(cur().marks.version).toBeGreaterThan(v)
  })
})

describe('useMatching credit (Learn: a key already held when the song arrived)', () => {
  it('counts the note as a hit at its start time, with no wrong key, and it is never missed', async () => {
    await show()
    await act(async () => cur().credit([60], 1))
    expect(cur().marks.get('a')).toBe('hit')
    nowS = 5
    await advance(600)
    expect(cur().marks.get('a')).toBe('hit')
    expect(cur().summary).toMatchObject({ hit: 1, onTime: 1, wrong: 0 })
    expect(cur().summary.missed).toBe(2)
  })

  it('does not count a note that was already hit by a real press as a wrong key', async () => {
    await show()
    nowS = 0.9
    await send(on(60))
    await act(async () => cur().credit([60], 1))
    await advance(500)
    expect(cur().summary).toMatchObject({ hit: 1, wrong: 0 })
  })

  it('credits every pitch of a chord, and ignores a pitch that has no note there', async () => {
    await show(true, [
      { id: 'x', pitch: 60, startS: 1, durationS: 0.5, hand: 'right' },
      { id: 'y', pitch: 64, startS: 1.04, durationS: 0.5, hand: 'right' }
    ])
    await act(async () => cur().credit([60, 64, 70], 1))
    expect(cur().marks.get('x')).toBe('hit')
    expect(cur().marks.get('y')).toBe('hit')
    await advance(500)
    expect(cur().summary).toMatchObject({ hit: 2, wrong: 0 })
  })

  it('credits both notes when both hands have the same pitch in one step', async () => {
    await show(true, [
      { id: 'r', pitch: 65, startS: 1, durationS: 0.5, hand: 'right' },
      { id: 'l', pitch: 65, startS: 1, durationS: 0.5, hand: 'left' }
    ])
    await act(async () => cur().credit([65], 1))
    expect(cur().marks.get('r')).toBe('hit')
    expect(cur().marks.get('l')).toBe('hit')
    await advance(500)
    expect(cur().summary).toMatchObject({ hit: 2, missed: 0, wrong: 0 })
  })
})

describe('useMatching in Learn (keys are not matched by the hook itself)', () => {
  it('ignores raw key presses when raw is off, but still marks nothing as missed for credited notes', async () => {
    await show(true, NOTES, false)
    nowS = 1
    await send(on(60), on(61))
    expect(cur().marks.get('a')).toBeUndefined()
    expect(cur().keyMarks.size).toBe(0)
    await advance(500)
    expect(cur().summary).toMatchObject({ hit: 0, wrong: 0 })
  })

  it('wrong() counts one wrong key and marks the key', async () => {
    await show(true, NOTES, false)
    await act(async () => cur().wrong(61, 1))
    expect(cur().keyMarks.get(61)).toBe('wrong')
    expect(cur().summary.wrong).toBe(1)
  })

  it('rightKey() marks the key as hit and counts nothing', async () => {
    await show(true, NOTES, false)
    await act(async () => cur().rightKey(60))
    expect(cur().keyMarks.get(60)).toBe('hit')
    expect(cur().summary).toMatchObject({ hit: 0, wrong: 0 })
  })
})

describe('matchStatusText', () => {
  const base = { total: 42, hit: 12, onTime: 10, early: 1, late: 1, missed: 2, wrong: 3, waiting: 28 }

  it('says hit, missed and wrong keys while playing', () => {
    expect(matchStatusText(base, false)).toBe('Right 12 · Missed 2 · Wrong keys 3')
  })

  it('says how many notes were hit when the song is over', () => {
    expect(matchStatusText({ ...base, hit: 38, missed: 4, waiting: 0 }, true)).toBe('Finished: 38 of 42 notes right.')
  })

  it('starts with the round number while looping, and has no Finished line then', () => {
    expect(matchStatusText(base, false, 3)).toBe('Round 3 · Right 12 · Missed 2 · Wrong keys 3')
    expect(matchStatusText({ ...base, waiting: 0 }, true, 3)).toBe('Round 3 · Right 12 · Missed 2 · Wrong keys 3')
  })

  it('Learn says the notes right first time and the wrong keys, and never Missed', () => {
    expect(matchStatusText({ ...base, firstTry: 9 }, false, undefined, 'learn')).toBe('Right first time 9 · Wrong keys 3')
  })

  it('Learn with a loop starts with the round number', () => {
    expect(matchStatusText({ ...base, firstTry: 9 }, false, 3, 'learn')).toBe('Round 3 · Right first time 9 · Wrong keys 3')
  })

  it('Learn with no first-time figure counts none', () => {
    expect(matchStatusText(base, false, undefined, 'learn')).toBe('Right first time 0 · Wrong keys 3')
  })

  it('Play along stays the same when the mode is given', () => {
    expect(matchStatusText(base, false, 3, 'watch')).toBe('Round 3 · Right 12 · Missed 2 · Wrong keys 3')
  })

  it('says there are no notes for the hand instead of 0 of 0', () => {
    const none = { total: 0, hit: 0, onTime: 0, early: 0, late: 0, missed: 0, wrong: 0, waiting: 0 }
    expect(matchStatusText(none, true)).toBe('No notes for this hand in this song')
    expect(matchStatusText(none, false)).toBe('No notes for this hand in this song')
    expect(matchStatusText(none, false, 2)).toBe('No notes for this hand in this song')
  })

  it('uses the singular for one note', () => {
    expect(matchStatusText({ ...base, total: 1, hit: 1, missed: 0, waiting: 0 }, true)).toBe(
      'Finished: 1 of 1 note right.'
    )
  })
})

// One hand practised: the notes of the other hand are not asked, and its keys are not wrong keys.
const RIGHT_ONLY: MatchNote[] = [{ id: 'r', pitch: 60, startS: 1, durationS: 0.5, hand: 'right' }]
const LEFT_OTHER: MatchNote[] = [
  { id: 'l', pitch: 48, startS: 1, durationS: 0.5, hand: 'left' },
  { id: 'u', pitch: 60, startS: 3, durationS: 0.5, hand: 'left' }
]

describe('useMatching with one hand practised', () => {
  it('a key only the other hand has at that time is not wrong and not a hit in Watch', async () => {
    await show(true, RIGHT_ONLY, undefined, LEFT_OTHER)
    nowS = 1
    await send(on(48))
    await advance(500)
    expect(cur().summary.wrong).toBe(0)
    expect(cur().summary.hit).toBe(0)
    expect(cur().keyMarks.size).toBe(0)
    expect(cur().marks.get('l')).toBeUndefined()
  })

  it('a key neither hand has is still a wrong key', async () => {
    await show(true, RIGHT_ONLY, undefined, LEFT_OTHER)
    nowS = 1
    await send(on(50))
    await advance(500)
    expect(cur().summary.wrong).toBe(1)
    expect(cur().keyMarks.get(50)).toBe('wrong')
  })

  it('the practised hand notes still hit, and the total counts them only', async () => {
    await show(true, RIGHT_ONLY, undefined, LEFT_OTHER)
    nowS = 1
    await send(on(60))
    await advance(500)
    expect(cur().summary.total).toBe(1)
    expect(cur().summary.hit).toBe(1)
  })

  it('wrong() ignores a key only the other hand has (Learn)', async () => {
    await show(true, RIGHT_ONLY, false, LEFT_OTHER)
    await act(async () => cur().wrong(48, 1))
    expect(cur().summary.wrong).toBe(0)
    expect(cur().keyMarks.size).toBe(0)
    await act(async () => cur().wrong(50, 1))
    expect(cur().summary.wrong).toBe(1)
  })

  it('a new set of notes restarted by the caller counts only the new notes', async () => {
    await show(true, NOTES)
    expect(cur().summary.total).toBe(3)
    await show(true, RIGHT_ONLY, undefined, LEFT_OTHER)
    await act(async () => cur().restart(0))
    expect(cur().summary.total).toBe(1)
  })

  it('restarting at the practice start keeps every practised note waiting, so none shows Missed', async () => {
    await show(true, RIGHT_ONLY, undefined, LEFT_OTHER)
    await act(async () => cur().restart(1 - 2))
    expect(cur().summary.total).toBe(1)
    nowS = 1 - 2 + 0.5
    await advance(500)
    expect(cur().summary.missed).toBe(0)
  })
})

// Learn: a note is right first time when the first key pressed for its step was the right one.
describe('useMatching first-time counts (Learn)', () => {
  const CHORD: MatchNote[] = [
    { id: 'p', pitch: 60, startS: 1, durationS: 0.5, hand: 'right' },
    { id: 'q', pitch: 64, startS: 1, durationS: 0.5, hand: 'right' },
    { id: 'r', pitch: 67, startS: 2, durationS: 0.5, hand: 'right' }
  ]

  it('counts every note whose step had no wrong key', async () => {
    await show(true, NOTES, false)
    await act(async () => cur().credit([60], 1))
    await act(async () => cur().credit([64], 2))
    expect(cur().readSummary().firstTry).toBe(2)
  })

  it('a wrong key before the right one takes that note out, and the next step starts clean', async () => {
    await show(true, NOTES, false)
    await act(async () => cur().wrong(62, 0.9))
    await act(async () => cur().credit([60], 1))
    expect(cur().readSummary().firstTry).toBe(0)
    await act(async () => cur().credit([64], 2))
    expect(cur().readSummary().firstTry).toBe(1)
    expect(cur().readSummary().hit).toBe(2)
  })

  it('two wrong keys on one note still take out only that one note', async () => {
    await show(true, NOTES, false)
    await act(async () => cur().wrong(62, 0.9))
    await act(async () => cur().wrong(63, 0.95))
    await act(async () => cur().credit([60], 1))
    await act(async () => cur().credit([64], 2))
    await act(async () => cur().credit([48], 3))
    expect(cur().readSummary().firstTry).toBe(2)
    expect(cur().readSummary().wrong).toBe(2)
  })

  it('in a chord, a key pressed right before the wrong one still counts', async () => {
    await show(true, CHORD, false)
    await act(async () => cur().rightKey(60))
    await act(async () => cur().wrong(62, 1))
    await act(async () => cur().credit([60, 64], 1))
    expect(cur().readSummary().firstTry).toBe(1)
  })

  it('a key only the other hand has is not a wrong key and spoils nothing', async () => {
    await show(true, RIGHT_ONLY, false, LEFT_OTHER)
    await act(async () => cur().wrong(48, 1))
    await act(async () => cur().credit([60], 1))
    expect(cur().readSummary().firstTry).toBe(1)
  })

  it('starts again at zero after a restart', async () => {
    await show(true, NOTES, false)
    await act(async () => cur().credit([60], 1))
    await act(async () => cur().restart(0))
    expect(cur().readSummary().firstTry).toBe(0)
  })
})

describe('useMatching: the events of one batch', () => {
  const at = (note: number, timeUs: number): MidiEvent => ({ kind: 'on', note, velocity: 80, timeUs })
  const tight = async (speed?: number): Promise<void> => {
    const notes: MatchNote[] = [
      { id: 'a', pitch: 60, startS: 1, durationS: 0.1, hand: 'right' },
      { id: 'b', pitch: 62, startS: 1.2, durationS: 0.1, hand: 'right' }
    ]
    await act(async () => {
      root.render(<Harness active notes={notes} windowS={0.05} speed={speed} />)
    })
  }

  it('two key presses 0.2 s apart in one batch are judged 0.2 song-seconds apart, the last at the batch time', async () => {
    await tight()
    nowS = 1.2
    await send(at(60, 5_000_000), at(62, 5_200_000))
    expect(cur().marks.get('a')).toBe('hit')
    expect(cur().marks.get('b')).toBe('hit')
  })

  it('the gap is in song-seconds: at half speed 0.2 s of real time is 0.1 song-seconds', async () => {
    await tight(0.5)
    nowS = 1.1
    await send(at(60, 5_000_000), at(62, 5_200_000))
    // The first key is judged at 1.0 (on its note); the last at 1.1, which is outside note b's window.
    expect(cur().marks.get('a')).toBe('hit')
    expect(cur().marks.get('b')).toBeUndefined()
  })

  it('a batch in reversed order: the newest key is judged at the batch time, no key in the future', async () => {
    await tight()
    nowS = 1.2
    await send(at(62, 5_200_000), at(60, 5_000_000))
    expect(cur().marks.get('a')).toBe('hit')
    expect(cur().marks.get('b')).toBe('hit')
  })

  // The engine stamps each key with its own clock. The smallest gap between that clock and performance.now seen so far
  // is the delivery with no delay, so a later batch that is slower than that is judged at the time the key was pressed.
  const clockNow = (ms: number): void => {
    vi.spyOn(performance, 'now').mockReturnValue(ms)
  }

  it('a batch delivered 90 ms after the press is judged at the press time, not at the arrival time', async () => {
    await tight()
    // The first batch arrives at once: it tells the offset between the two clocks.
    clockNow(5_000)
    nowS = 1
    await send(at(60, 5_000_000))
    expect(cur().marks.get('a')).toBe('hit')
    // Key 62 was pressed at song time 1.2 (engine time 6.2 s) and arrives 90 ms late: the song clock is at 1.29.
    clockNow(6_290)
    nowS = 1.29
    await send(at(62, 6_200_000))
    expect(cur().marks.get('b')).toBe('hit')
  })

  it('without the offset a late batch is judged at its arrival: the same press is a wrong key when it is the first batch', async () => {
    await tight()
    clockNow(6_290)
    nowS = 1.29
    await send(at(62, 6_200_000))
    expect(cur().marks.get('b')).toBeUndefined()
    expect(cur().keyMarks.get(62)).toBe('wrong')
  })

  it('the offset is the smallest gap seen: a faster batch later lowers it, and the slower one is judged by it', async () => {
    await tight()
    clockNow(5_090)
    nowS = 1
    // The first batch itself was 90 ms late (nothing to compare with): judged at arrival.
    await send(at(60, 5_000_000))
    clockNow(6_200)
    nowS = 1.2
    // This one came with no delay: the offset is now the true one.
    await send(at(62, 6_200_000))
    expect(cur().marks.get('b')).toBe('hit')
    expect(cur().marks.get('a')).toBe('hit')
  })

  // Hostile stamps: a bad timeUs must never move a key far from its arrival time, and never give NaN.
  const normalFirst = async (): Promise<void> => {
    await tight()
    clockNow(5_000)
    nowS = 1
    await send(at(60, 5_000_000))
    expect(cur().marks.get('a')).toBe('hit')
  }
  const lateGood = async (): Promise<void> => {
    clockNow(6_290)
    nowS = 1.29
    await send(at(62, 6_200_000))
  }

  it('a huge timeUs after a normal batch does not poison the offset', async () => {
    await normalFirst()
    clockNow(5_500)
    nowS = 1.5
    await send(at(60, 1e15))
    await lateGood()
    expect(cur().marks.get('b')).toBe('hit')
  })

  it('a huge timeUs in the first batch is judged at arrival and the offset recovers within 5 batches', async () => {
    await tight()
    clockNow(5_000)
    nowS = 1
    await send(at(60, 1e15))
    expect(cur().marks.get('a')).toBe('hit')
    clockNow(6_000)
    await send(offAt(6_000_000))
    clockNow(7_000)
    await send(offAt(7_000_000))
    clockNow(7_500)
    await send(offAt(7_500_000))
    clockNow(8_090)
    nowS = 1.29
    await send(at(62, 8_000_000))
    expect(cur().marks.get('b')).toBe('hit')
    expect(Number.isFinite(cur().readSummary().hit)).toBe(true)
    expect(cur().readSummary()).toMatchObject({ hit: 2, onTime: 2 })
  })

  it('timeUs 0, a negative one and NaN after a normal batch are judged at arrival and do not move the offset', async () => {
    await normalFirst()
    clockNow(6_290)
    nowS = 1.29
    await send(at(62, 0), at(62, -5), at(62, Number.NaN), at(62, Infinity))
    expect(cur().marks.get('b')).toBeUndefined()
    await send(at(62, 6_200_000))
    expect(cur().marks.get('b')).toBe('hit')
  })

  it('a NaN timeUs in the first batch is judged at arrival', async () => {
    await tight()
    clockNow(5_000)
    nowS = 1
    await send(at(60, Number.NaN))
    expect(cur().marks.get('a')).toBe('hit')
  })

  it('a key is never judged more than 0.25 song-seconds before arrival', async () => {
    await normalFirst()
    clockNow(6_200)
    nowS = 1.2
    // Stamped a full second before the first batch's gap says: clamped to 0.25 s, so 0.95: outside note b's window.
    await send(at(62, 5_200_000))
    expect(cur().marks.get('b')).toBeUndefined()
    expect(cur().keyMarks.get(62)).toBe('wrong')
  })

  // A key-up carries a stamp too: it moves the offset but is never judged.
  const offAt = (timeUs: number): MidiEvent => ({ kind: 'off', note: 62, velocity: 0, timeUs })

  it('a stamp 1.5 s in the future after calibration does not make the next on-time key wrong', async () => {
    await normalFirst()
    clockNow(6_000)
    nowS = 1.0
    await send(offAt(7_500_000))
    clockNow(6_200)
    nowS = 1.2
    await send(at(62, 6_200_000))
    expect(cur().marks.get('b')).toBe('hit')
  })

  it('a first stamp of 1 (a 60 s gap) is recovered within 5 batches', async () => {
    await tight()
    clockNow(60_000)
    nowS = 1
    await send(at(60, 1))
    expect(cur().marks.get('a')).toBe('hit')
    clockNow(61_000)
    await send(offAt(61_000_000))
    clockNow(62_000)
    await send(offAt(62_000_000))
    clockNow(62_500)
    await send(offAt(62_500_000))
    // The 5th batch is 90 ms late and is corrected.
    clockNow(63_090)
    nowS = 1.29
    await send(at(62, 63_000_000))
    expect(cur().marks.get('b')).toBe('hit')
    expect(cur().readSummary()).toMatchObject({ hit: 2, onTime: 2 })
  })

  it('a first batch stamped 1 s in the future is corrected by the next normal batches: the late key is on time', async () => {
    await tight()
    clockNow(5_000)
    nowS = 1
    await send(at(60, 5_000_000 + 1_000_000))
    expect(cur().marks.get('a')).toBe('hit')
    // Normal batches (no delay, stamps equal the clock) pass; the offset climbs back to the true gap.
    for (let i = 1; i <= 12; i++) {
      clockNow(5_000 + i * 100)
      await send(offAt(5_000_000 + i * 100_000))
    }
    clockNow(6_490)
    nowS = 1.29
    await send(at(62, 6_400_000))
    expect(cur().marks.get('b')).toBe('hit')
    expect(cur().readSummary()).toMatchObject({ hit: 2, onTime: 2 })
  })

  it('one batch delivered 6 s late does not turn the correction off', async () => {
    await normalFirst()
    clockNow(12_000)
    nowS = 1.0
    await send(offAt(6_000_000))
    clockNow(13_090)
    nowS = 1.29
    await send(at(62, 13_000_000))
    expect(cur().marks.get('b')).toBe('hit')
  })

  it('a batch that arrives late still judges its last key at the time of arrival', async () => {
    await tight()
    nowS = 1.2
    // The first key is old (0.2 s before the last one): at 1.0, on its note. The last is judged at 1.2.
    await send(at(60, 1_000_000), at(62, 1_200_000))
    expect(cur().marks.get('a')).toBe('hit')
    expect(cur().marks.get('b')).toBe('hit')
    nowS = 3
    await send(at(62, 7_000_000))
    expect(cur().keyMarks.get(62)).toBe('wrong')
  })
})
