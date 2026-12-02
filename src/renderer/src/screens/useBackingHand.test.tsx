// @vitest-environment jsdom
import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SongEvent, SongLoop } from '../../../shared/audio'
import { SongClock } from '../falling/clock'
import type { Activity } from './playState'
import { learnSegment, useBackingHand } from './useBackingHand'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const EVENTS: SongEvent[] = [
  { timeMs: 0, note: 48, velocity: 80, on: true },
  { timeMs: 500, note: 48, velocity: 0, on: false }
]
const OTHER_EVENTS: SongEvent[] = [{ timeMs: 100, note: 50, velocity: 80, on: true }, { timeMs: 900, note: 50, velocity: 0, on: false }]

interface Props {
  activity: Activity
  enabled: boolean
  holding: boolean
  speed: number
  events: SongEvent[]
  loop?: SongLoop
  round: number
  stepStarts?: number[]
  restartKey?: number
}
const BASE: Props = { activity: 'learn', enabled: true, holding: false, speed: 1, events: EVENTS, round: 1 }

let root: Root
let host: HTMLElement
let clock: SongClock
let realMs: number
let playCalls: Array<{ events: SongEvent[]; fromMs: number; loop?: SongLoop }>
let stopCalls: number
let sound: () => Promise<{ phase: string }>
let position: () => Promise<{ ok: true; positionMs: number | null } | { ok: false; error: string }>
let stopBacking: () => void
let stateCalls: number

function Harness(props: Props) {
  const back = useBackingHand({ clock, ...props })
  useEffect(() => {
    stopBacking = back.stopBacking
  })
  return null
}
const show = async (over: Partial<Props> = {}, current: Props = { ...BASE, ...over }): Promise<void> => {
  await act(async () => {
    root.render(<Harness {...current} />)
  })
}
let shown: Props
const update = async (over: Partial<Props>): Promise<void> => {
  shown = { ...shown, ...over }
  await show({}, shown)
}
const start = async (over: Partial<Props> = {}): Promise<void> => {
  shown = { ...BASE, ...over }
  await show({}, shown)
}
const run = async (ms: number): Promise<void> => {
  for (let left = ms; left > 0; left -= 25) {
    const step = Math.min(25, left)
    realMs += step
    await act(async () => {
      vi.advanceTimersByTime(step)
    })
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  realMs = 0
  clock = new SongClock({ now: () => realMs })
  playCalls = []
  stopCalls = 0
  stateCalls = 0
  sound = () => Promise.resolve({ phase: 'on' })
  position = () => Promise.resolve({ ok: false, error: 'no' })
  ;(window as unknown as { pianoLearner: unknown }).pianoLearner = {
    audio: { state: () => { stateCalls++; return sound() } },
    song: {
      play: (events: SongEvent[], fromMs: number, loop?: SongLoop) => {
        playCalls.push({ events, fromMs, loop })
        return Promise.resolve({ ok: true })
      },
      stop: () => {
        stopCalls++
        return Promise.resolve({ ok: true })
      },
      position: () => position()
    }
  }
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.useRealTimers()
})

describe('useBackingHand', () => {
  it('starts the backing song from the clock position when Learn runs', async () => {
    clock.seek(0)
    clock.play(1)
    await start()
    expect(playCalls).toHaveLength(1)
    expect(playCalls[0].events).toEqual(EVENTS)
    expect(playCalls[0].fromMs).toBe(0)
    expect(playCalls[0].loop).toBeUndefined()
  })

  it('plays nothing when it is not enabled, or when nothing runs', async () => {
    clock.seek(1)
    await start({ enabled: false })
    await update({ activity: 'idle', enabled: true })
    await update({ activity: 'listen' })
    expect(playCalls).toHaveLength(0)
  })

  it('plays nothing when the other hand has no notes', async () => {
    clock.seek(1)
    await start({ events: [] })
    expect(playCalls).toHaveLength(0)
  })

  it('Learn plays the backing in segments: a chord at the next step is not sent before the hold ends, and is played from exactly that step when it is done', async () => {
    const chord: SongEvent[] = [
      { timeMs: 1000, note: 40, velocity: 80, on: true },
      { timeMs: 1500, note: 40, velocity: 0, on: false },
      { timeMs: 2000, note: 48, velocity: 80, on: true },
      { timeMs: 2000, note: 52, velocity: 80, on: true },
      { timeMs: 2500, note: 48, velocity: 0, on: false },
      { timeMs: 2500, note: 52, velocity: 0, on: false },
      { timeMs: 4000, note: 55, velocity: 80, on: true },
      { timeMs: 4500, note: 55, velocity: 0, on: false }
    ]
    clock.seek(0)
    clock.play(1)
    await start({ events: chord, stepStarts: [2, 4] })
    expect(playCalls).toHaveLength(1)
    // Only what comes before the step at 2 s.
    expect(playCalls[0].events).toEqual(chord.slice(0, 2))
    // The song stops at the step: the clock waits at exactly 2 s.
    await run(2000)
    clock.pause()
    clock.seek(2)
    await update({ holding: true })
    // The engine is not stopped at the hold (a crossing note keeps ringing) and nothing new is sent.
    await run(1000)
    expect(stopCalls).toBe(0)
    expect(playCalls).toHaveLength(1)
    // The step is done a little after the clock was stopped; the clock has moved on by some ms.
    clock.play(1)
    await run(0)
    realMs += 30
    await update({ holding: false })
    expect(playCalls).toHaveLength(2)
    expect(playCalls[1].fromMs).toBe(2000)
    expect(playCalls[1].events).toEqual(chord.slice(2, 6))
  })

  it('a segment holds the note-offs of notes that cross the next step', () => {
    const events: SongEvent[] = [
      { timeMs: 3000, note: 60, velocity: 80, on: true },
      { timeMs: 5000, note: 60, velocity: 0, on: false },
      { timeMs: 4000, note: 62, velocity: 80, on: true },
      { timeMs: 4200, note: 62, velocity: 0, on: false }
    ].sort((a, b) => a.timeMs - b.timeMs)
    const seg = learnSegment(events, 2, 4, 1)
    expect(seg.map((e) => [e.note, e.on])).toEqual([[60, true], [60, false]])
    expect(learnSegment(events, 4, undefined, 1).map((e) => [e.note, e.on])).toEqual([[62, true], [62, false]])
  })

  it('a segment is cut in engine time, so a slower tempo scales its limits', () => {
    const events: SongEvent[] = [
      { timeMs: 2000, note: 60, velocity: 80, on: true },
      { timeMs: 3000, note: 60, velocity: 0, on: false },
      { timeMs: 4000, note: 62, velocity: 80, on: true },
      { timeMs: 5000, note: 62, velocity: 0, on: false }
    ]
    // Half speed: song time 1 s is engine 2 s, song time 2 s is engine 4 s.
    expect(learnSegment(events, 1, 2, 0.5).map((e) => e.note)).toEqual([60, 60])
  })

  it('Learn: a step done early (no hold) still starts the next segment from that step', async () => {
    const ev: SongEvent[] = [
      { timeMs: 500, note: 40, velocity: 80, on: true },
      { timeMs: 800, note: 40, velocity: 0, on: false },
      { timeMs: 1500, note: 41, velocity: 80, on: true },
      { timeMs: 1800, note: 41, velocity: 0, on: false }
    ]
    clock.seek(0)
    clock.play(1)
    await start({ events: ev, stepStarts: [1, 3] })
    expect(playCalls).toHaveLength(1)
    expect(playCalls[0].events).toEqual(ev.slice(0, 2))
    await run(1200)
    expect(playCalls).toHaveLength(2)
    expect(playCalls[1].fromMs).toBe(1000)
    expect(playCalls[1].events).toEqual(ev.slice(2))
  })

  it('asks the sound state once per run, so a restart does not wait for it', async () => {
    clock.seek(1)
    await start({ activity: 'watch' })
    await update({ speed: 0.5, events: OTHER_EVENTS })
    expect(playCalls).toHaveLength(2)
    expect(stateCalls).toBe(1)
  })

  it('starts again when the restart key changes (the song engine was stopped by someone else)', async () => {
    clock.seek(1)
    await start({ activity: 'watch' })
    await update({ restartKey: 1 })
    expect(playCalls).toHaveLength(2)
  })

  it('switching from Learn to Play along plays the whole backing from the clock', async () => {
    clock.seek(1)
    clock.play(1)
    await start({ stepStarts: [2] })
    await update({ activity: 'watch' })
    expect(playCalls).toHaveLength(2)
    expect(playCalls[1].events).toBe(EVENTS)
  })

  it('stops when the song is paused, finished or idle', async () => {
    clock.seek(1)
    await start()
    await update({ activity: 'paused' })
    expect(stopCalls).toBe(1)
    await update({ activity: 'learn' })
    expect(playCalls).toHaveLength(2)
    await update({ activity: 'finished' })
    expect(stopCalls).toBe(2)
  })

  it('stops when the screen is left', async () => {
    clock.seek(1)
    await start()
    act(() => root.unmount())
    expect(stopCalls).toBe(1)
    root = createRoot(host)
  })

  it('starts again with the new events and speed after a tempo change', async () => {
    clock.seek(2)
    await start({ activity: 'watch' })
    await update({ speed: 0.5, events: OTHER_EVENTS })
    expect(playCalls).toHaveLength(2)
    expect(playCalls[1].events).toBe(OTHER_EVENTS)
    // 2 s of song at half speed is 4 s of engine time.
    expect(playCalls[1].fromMs).toBe(4000)
    expect(stopCalls).toBe(1)
  })

  it('passes the loop to the engine in Play along and does not restart at the end of a round', async () => {
    clock.seek(1)
    clock.play(1)
    const loop = { startMs: 1000, endMs: 4000 }
    await start({ activity: 'watch', loop })
    expect(playCalls).toHaveLength(1)
    expect(playCalls[0].loop).toEqual(loop)
    await update({ round: 2 })
    expect(playCalls).toHaveLength(1)
  })

  it('starts again at a new round when the engine does not loop (Learn)', async () => {
    clock.seek(5)
    await start()
    clock.seek(1)
    await update({ round: 2 })
    expect(playCalls).toHaveLength(2)
    expect(playCalls[1].fromMs).toBe(1000)
  })

  it('waits out the lead-in before the clock reaches 0', async () => {
    clock.seek(-1)
    clock.play(1)
    await start({ activity: 'watch' })
    expect(playCalls).toHaveLength(0)
    await run(1100)
    expect(playCalls).toHaveLength(1)
    expect(playCalls[0].fromMs).toBeGreaterThanOrEqual(0)
    expect(playCalls[0].fromMs).toBeLessThan(200)
  })

  it('stopBacking silences it at once, without a second stop when the effect follows', async () => {
    clock.seek(1)
    await start()
    act(() => stopBacking())
    expect(stopCalls).toBe(1)
    await update({ activity: 'listen' })
    expect(stopCalls).toBe(1)
  })

  it('does nothing and says nothing when the sound is off', async () => {
    sound = () => Promise.resolve({ phase: 'off' })
    clock.seek(1)
    await start()
    await run(100)
    expect(playCalls).toHaveLength(0)
    expect(stopCalls).toBe(0)
    expect(host.textContent).toBe('')
  })

  it('ignores a late sound answer from an older start', async () => {
    let answer: (state: { phase: string }) => void = () => undefined
    sound = () => new Promise((resolve) => (answer = resolve))
    clock.seek(1)
    await start()
    await update({ activity: 'paused' })
    await act(async () => answer({ phase: 'on' }))
    expect(playCalls).toHaveLength(0)
  })

  it('in Play along restarts when the engine drifts more than 60 ms from the clock, and not for less', async () => {
    clock.seek(1)
    clock.play(1)
    await start({ activity: 'watch' })
    expect(playCalls).toHaveLength(1)
    // 40 ms off: left alone.
    position = () => Promise.resolve({ ok: true, positionMs: clock.nowSeconds() * 1000 - 40 })
    await run(1000)
    expect(playCalls).toHaveLength(1)
    // 100 ms off: the backing starts again from the clock, which is not moved.
    position = () => Promise.resolve({ ok: true, positionMs: clock.nowSeconds() * 1000 - 100 })
    const clockBefore = clock.nowSeconds()
    await run(1000)
    expect(playCalls).toHaveLength(2)
    expect(clock.nowSeconds()).toBeGreaterThan(clockBefore)
    expect(playCalls[1].fromMs).toBeGreaterThan(playCalls[0].fromMs)
  })

  it('in Learn does not check the engine position', async () => {
    clock.seek(1)
    clock.play(1)
    const spy = vi.fn(() => Promise.resolve({ ok: true as const, positionMs: 0 }))
    position = spy
    await start()
    await run(3000)
    expect(spy).not.toHaveBeenCalled()
    expect(playCalls).toHaveLength(1)
  })
})
