// @vitest-environment jsdom
import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MidiEvent } from '../../../shared/audio'
import type { Step } from '../../../shared/waitForKey'
import { SongClock } from '../falling/clock'
import { useWaitForKey, type WaitForKey } from './useWaitForKey'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const STEPS: Step[] = [
  { startS: 1, pitches: [62, 66] },
  { startS: 3, pitches: [60] }
]

let stepsNow: Step[] = STEPS
let root: Root
let host: HTMLElement
let realMs: number
let clock: SongClock
let renders: number
const listeners: Array<(events: readonly MidiEvent[]) => void> = []
const holder: { value?: WaitForKey } = {}
const cur = (): WaitForKey => holder.value!

const on = (note: number, velocity = 80): MidiEvent => ({ kind: 'on', note, velocity, timeUs: 0 })
const off = (note: number): MidiEvent => ({ kind: 'off', note, velocity: 0, timeUs: 0 })

const passed: Array<{ pitches: readonly number[]; atS: number }> = []
const keyLog: Array<{ pitch: number; ok: boolean; counts: boolean }> = []

function Harness({ active, down }: { active: boolean; down: ReadonlySet<number> }) {
  renders++
  const wait = useWaitForKey({
    steps: stepsNow,
    clock,
    subscribe: (cb) => {
      listeners.push(cb)
      return () => {
        listeners.splice(listeners.indexOf(cb), 1)
      }
    },
    keysDown: down,
    active,
    onStepDone: (pitches, atS) => passed.push({ pitches, atS }),
    onKey: (pitch, ok, _atS, counts) => keyLog.push({ pitch, ok, counts })
  })
  useEffect(() => {
    holder.value = wait
  })
  return null
}

const NONE: ReadonlySet<number> = new Set()

async function show(active = true, down: ReadonlySet<number> = NONE) {
  await act(async () => {
    root.render(<Harness active={active} down={down} />)
  })
}

async function send(...events: MidiEvent[]) {
  await act(async () => {
    for (const l of listeners) l(events)
  })
}

// Real time moves on and the 15 ms timer runs, in small steps like the real app.
async function advance(ms: number) {
  for (let left = ms; left > 0; left -= 15) {
    const step = Math.min(15, left)
    realMs += step
    await act(async () => {
      vi.advanceTimersByTime(step)
    })
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  realMs = 0
  renders = 0
  stepsNow = STEPS
  passed.length = 0
  keyLog.length = 0
  clock = new SongClock({ now: () => realMs })
  clock.seek(0)
  clock.play(1)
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

describe('useWaitForKey step done and key reports', () => {
  it('reports a step passed by keys that were already down, at the step start', async () => {
    await show(true, new Set([62, 66]))
    await advance(1500)
    expect(passed).toEqual([{ pitches: [62, 66], atS: 1 }])
  })

  it('reports a step completed by pressing the keys, once', async () => {
    await show()
    await advance(1200)
    await send(on(62), on(66))
    await advance(100)
    expect(passed).toEqual([{ pitches: [62, 66], atS: 1 }])
  })

  it('early taps up to 0.3 s before the step let the song pass without stopping', async () => {
    await show()
    await advance(800)
    await send(on(62), on(66))
    expect(passed).toEqual([{ pitches: [62, 66], atS: 1 }])
    await advance(700)
    expect(clock.isPlaying).toBe(true)
    expect(cur().holding).toBe(false)
    expect(clock.nowSeconds()).toBeCloseTo(1.5, 3)
    expect(keyLog.every((k) => k.ok)).toBe(true)
  })

  it('a key held from more than 0.3 s early is not wrong, and counts when the song arrives', async () => {
    await show()
    await advance(300)
    await send(on(62))
    await show(true, new Set([62, 66]))
    await advance(1000)
    expect(keyLog).toEqual([{ pitch: 62, ok: true, counts: false }])
    expect(passed).toEqual([{ pitches: [62, 66], atS: 1 }])
    expect(clock.isPlaying).toBe(true)
  })

  it('a key that is not in the step is reported wrong, a pitch of the step never is, even pressed twice', async () => {
    await show()
    await advance(1200)
    await send(on(61), on(62), on(62))
    expect(keyLog).toEqual([
      { pitch: 61, ok: false, counts: false },
      { pitch: 62, ok: true, counts: true },
      { pitch: 62, ok: true, counts: true }
    ])
    expect(clock.isPlaying).toBe(false)
  })

  it('a key already held for the step is not wrong when it is released and pressed again later', async () => {
    await show()
    await advance(1200)
    await send(on(62), on(66))
    await advance(100)
    // Now the next step (C4 at 3 s) is current: C4 is expected, a repeat of D3 is wrong.
    await send(on(60))
    expect(keyLog[keyLog.length - 1]).toEqual({ pitch: 60, ok: true, counts: false })
  })
})

describe('useWaitForKey', () => {
  it('holds the clock exactly at the step start and names the keys', async () => {
    await show()
    await advance(1200)
    expect(clock.isPlaying).toBe(false)
    expect(clock.nowSeconds()).toBe(1)
    expect(cur().holding).toBe(true)
    expect(cur().waitingFor).toEqual([62, 66])
  })

  it('does not touch the clock before the step is reached', async () => {
    await show()
    await advance(900)
    expect(clock.isPlaying).toBe(true)
    expect(cur().holding).toBe(false)
  })

  it('moves the clock back once, not on every tick', async () => {
    await show()
    const seek = vi.spyOn(clock, 'seek')
    await advance(1200)
    await advance(1000)
    expect(seek).toHaveBeenCalledTimes(1)
    expect(seek).toHaveBeenCalledWith(1)
  })

  it('does not render again on every tick', async () => {
    await show()
    await advance(900)
    const before = renders
    await advance(900)
    await advance(1000)
    // Only the hold itself changes what is shown.
    expect(renders - before).toBeLessThanOrEqual(2)
  })

  it('carries on after the right keys, in any order, for a chord', async () => {
    await show()
    await advance(1200)
    await send(on(66))
    expect(clock.isPlaying).toBe(false)
    expect(cur().waitingFor).toEqual([62])
    await send(on(62))
    expect(clock.isPlaying).toBe(true)
    expect(cur().holding).toBe(false)
    expect(cur().waitingFor).toEqual([])
    await advance(100)
    expect(clock.nowSeconds()).toBeCloseTo(1.1, 3)
  })

  it('a wrong key does not let the song go on', async () => {
    await show()
    await advance(1200)
    await send(on(61), on(60), off(62), on(62, 0))
    expect(clock.isPlaying).toBe(false)
    expect(cur().holding).toBe(true)
    expect(cur().waitingFor).toEqual([62, 66])
  })

  it('holds again at the next step', async () => {
    await show()
    await advance(1200)
    await send(on(62), on(66))
    await advance(2500)
    expect(clock.isPlaying).toBe(false)
    expect(clock.nowSeconds()).toBe(3)
    expect(cur().waitingFor).toEqual([60])
  })

  it('does not stop for keys that are already down when the song arrives', async () => {
    await show(true, new Set([62, 66]))
    await advance(1500)
    expect(clock.isPlaying).toBe(true)
    expect(cur().holding).toBe(false)
  })

  it('restart forgets the hold and holds again on the next pass', async () => {
    await show()
    await advance(1200)
    await send(on(62))
    await act(async () => {
      clock.seek(0)
      clock.play(1)
      cur().restart(0)
    })
    expect(cur().holding).toBe(false)
    expect(cur().waitingFor).toEqual([])
    await advance(1200)
    expect(clock.nowSeconds()).toBe(1)
    // The key pressed before the restart does not count.
    expect(cur().waitingFor).toEqual([62, 66])
  })

  it('does nothing while it is not active', async () => {
    await show(false)
    await advance(1500)
    await send(on(62), on(66))
    expect(clock.isPlaying).toBe(true)
    expect(clock.nowSeconds()).toBeCloseTo(1.5, 3)
    expect(cur().holding).toBe(false)
  })

  it('pause while holding keeps the clock paused and ignores keys until it is active again', async () => {
    await show()
    await advance(1200)
    await show(false)
    await send(on(62), on(66))
    await advance(500)
    expect(clock.isPlaying).toBe(false)
    expect(clock.nowSeconds()).toBe(1)
    // Active again: the same step is still waited for, the keys pressed while paused did not count.
    await show(true)
    await advance(100)
    expect(clock.isPlaying).toBe(false)
    expect(cur().holding).toBe(true)
    expect(cur().waitingFor).toEqual([62, 66])
    await send(on(62), on(66))
    expect(clock.isPlaying).toBe(true)
  })

  it('stops the clock again when it is started while the step is still waiting', async () => {
    await show()
    await advance(1200)
    await show(false)
    await act(async () => clock.play(1))
    await show(true)
    await advance(100)
    expect(clock.isPlaying).toBe(false)
    expect(clock.nowSeconds()).toBe(1)
  })
})

describe('useWaitForKey keeps the tempo', () => {
  it('goes on at the same speed after a step is done at half tempo', async () => {
    clock.play(0.5)
    await show()
    await advance(2400)
    expect(cur().holding).toBe(true)
    await send(on(62), on(66))
    expect(clock.isPlaying).toBe(true)
    expect(clock.speed).toBe(0.5)
  })

  it('goes on at the same speed after keys that were already down', async () => {
    clock.play(0.25)
    await show(true, new Set([62, 66]))
    await advance(1500)
    expect(clock.speed).toBe(0.25)
  })

  it('a tempo set while the song holds at a step is used when the keys release it', async () => {
    await show()
    await advance(1200)
    expect(cur().holding).toBe(true)
    expect(clock.isPlaying).toBe(false)
    await act(async () => clock.setSpeed(0.4))
    expect(clock.isPlaying).toBe(false)
    await send(on(62), on(66))
    expect(clock.isPlaying).toBe(true)
    expect(clock.speed).toBe(0.4)
  })
})

describe('useWaitForKey ceiling', () => {
  it('a frame that comes late cannot read past the next waiting step', async () => {
    await show()
    realMs += 5000 // no 15 ms tick ran in between
    expect(clock.nowSeconds()).toBe(1)
  })

  it('after the step is done the ceiling moves to the next step', async () => {
    await show()
    await advance(1200)
    await send(on(62), on(66))
    realMs += 5000
    expect(clock.nowSeconds()).toBe(3)
  })

  it('is gone when Learn is not active', async () => {
    await show()
    await show(false)
    realMs += 5000
    expect(clock.nowSeconds()).toBeCloseTo(5, 3)
  })

  it('is set again from the new place after a restart', async () => {
    await show()
    await act(async () => {
      clock.seek(2)
      cur().restart(2)
    })
    realMs += 5000
    expect(clock.nowSeconds()).toBe(3)
  })

  it('new steps while the clock is playing (loop turned off) never move the clock back', async () => {
    stepsNow = [{ startS: 20, pitches: [60] }, { startS: 35, pitches: [62] }]
    await show()
    await act(async () => {
      clock.seek(29.7)
    })
    // The whole song now: its first step is far behind the clock.
    stepsNow = [{ startS: 1, pitches: [60] }, ...stepsNow]
    await show()
    expect(clock.nowSeconds()).toBeCloseTo(29.7, 3)
    await advance(100)
    expect(clock.nowSeconds()).toBeGreaterThanOrEqual(29.7)
    realMs += 20000
    expect(clock.nowSeconds()).toBe(35)
  })
})
