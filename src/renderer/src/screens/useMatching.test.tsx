// @vitest-environment jsdom
import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MidiEvent } from '../../../shared/audio'
import type { MatchNote } from '../../../shared/matching'
import { isOtherHandKey, matchStatusText, useMatching, type Matching } from './useMatching'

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

const on = (note: number, velocity = 80): MidiEvent => ({ kind: 'on', note, velocity, timeUs: 0 })
const off = (note: number): MidiEvent => ({ kind: 'off', note, velocity: 0, timeUs: 0 })

function Harness({
  active,
  notes,
  raw,
  others
}: {
  active: boolean
  notes: readonly MatchNote[]
  raw?: boolean
  others?: readonly MatchNote[]
}) {
  const matching = useMatching({
    notes,
    others,
    clock: { nowSeconds: () => nowS },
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

  it('starts with the pass number while looping, and has no Finished line then', () => {
    expect(matchStatusText(base, false, 3)).toBe('Round 3 · Right 12 · Missed 2 · Wrong keys 3')
    expect(matchStatusText({ ...base, waiting: 0 }, true, 3)).toBe('Round 3 · Right 12 · Missed 2 · Wrong keys 3')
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

describe('isOtherHandKey', () => {
  it('is true when only the other hand has the pitch within the matcher window of the press', () => {
    expect(isOtherHandKey(RIGHT_ONLY, LEFT_OTHER, 48, 1.2)).toBe(true)
    expect(isOtherHandKey(RIGHT_ONLY, LEFT_OTHER, 48, 1.3)).toBe(true)
  })

  it('is false when the other hand has no such pitch, or it is too far in time', () => {
    expect(isOtherHandKey(RIGHT_ONLY, LEFT_OTHER, 50, 1)).toBe(false)
    expect(isOtherHandKey(RIGHT_ONLY, LEFT_OTHER, 48, 1.6)).toBe(false)
    expect(isOtherHandKey(RIGHT_ONLY, LEFT_OTHER, 48, 0.6)).toBe(false)
  })

  it('is false when the practised hand has the pitch at that time too (a shared pitch is matched normally)', () => {
    const shared: MatchNote[] = [{ id: 'x', pitch: 60, startS: 3.1, durationS: 0.5, hand: 'right' }]
    expect(isOtherHandKey(shared, LEFT_OTHER, 60, 3)).toBe(false)
    expect(isOtherHandKey(RIGHT_ONLY, LEFT_OTHER, 60, 3)).toBe(true)
  })

  it('is false when there are no notes of the other hand', () => {
    expect(isOtherHandKey(RIGHT_ONLY, [], 48, 1)).toBe(false)
  })
})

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
