// Learn mode on the Play screen: the song waits at each note (or chord) until Bar has pressed its keys.
// It reads key events and moves the song clock. It makes no sound and never touches the engine.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { MidiEvent } from '../../../shared/audio'
import { DEFAULT_WINDOW_S } from '../../../shared/matching'
import { createWaiter, type Step } from '../../../shared/waitForKey'
import { useLatest } from '../useLatest'

/** How often the clock is checked against the next step. */
const TICK_MS = 15

export interface WaitClock {
  readonly isPlaying: boolean
  nowSeconds(): number
  play(speed?: number): void
  pause(): void
  seek(seconds: number): void
  /** The clock cannot read past this second between two ticks. Undefined removes the limit. Optional so a simple clock still fits. */
  setCeiling?(seconds: number | undefined): void
}

export interface UseWaitForKeyOptions {
  steps: readonly Step[]
  clock: WaitClock
  subscribe: (callback: (events: readonly MidiEvent[]) => void) => () => void
  /** The keys that are down now (the newest set is read on every tick). */
  keysDown: ReadonlySet<number>
  /** True only while Learn is playing. Otherwise key presses and the clock are ignored. */
  active: boolean
  /** Called once for every step that is done, by any route (keys pressed, already held, or tapped early): its pitches and its start time. */
  onStepDone?: (pitches: readonly number[], atS: number) => void
  /** Called for every key-down while active: ok is true when the pitch belongs to the current step; counts is true when it is also close enough to the step to count (not more than 0.3 s early). */
  onKey?: (pitch: number, ok: boolean, atS: number, counts: boolean) => void
  /** The hit window now (hitWindowS): a key counts from this long before its step. Default 0.3 s. */
  windowS?: number
}

export interface WaitForKey {
  /** The song is stopped at a step and waits for keys. */
  holding: boolean
  /** The keys of that step not pressed yet. */
  waitingFor: readonly number[]
  /** Start again from the step at `fromS`. Call it on every seek (restart, new Learn, end of song). */
  restart: (fromS: number) => void
  /** Every step has been done (or there are none): the song cannot be held any more. */
  isDone: () => boolean
}

interface Shown {
  holding: boolean
  waitingFor: readonly number[]
}

const NOT_HOLDING: Shown = { holding: false, waitingFor: [] }

function same(a: Shown, b: Shown): boolean {
  return (
    a.holding === b.holding &&
    a.waitingFor.length === b.waitingFor.length &&
    a.waitingFor.every((p, i) => p === b.waitingFor[i])
  )
}

export function useWaitForKey({ steps, clock, subscribe, keysDown, active, onStepDone, onKey, windowS = DEFAULT_WINDOW_S }: UseWaitForKeyOptions): WaitForKey {
  const waiter = useMemo(() => createWaiter(steps, { earlyS: windowS }), [steps]) // eslint-disable-line react-hooks/exhaustive-deps -- windowS changes go through setEarlyS, so the place is kept
  useEffect(() => {
    waiter.setEarlyS(windowS)
  }, [waiter, windowS])
  const [shown, setShown] = useState<Shown>(NOT_HOLDING)
  // True from the moment the clock was stopped at a step until that step is done.
  const holding = useRef(false)

  // The newest values, read by the listener and the timer without restarting them.
  const live = useLatest({ active, clock, keysDown, onStepDone, onKey, windowS })

  const publish = useCallback(
    (next: Shown) => {
      setShown((prev) => (same(prev, next) ? prev : next))
    },
    []
  )
  const publishWaiter = useCallback(() => {
    publish({ holding: holding.current, waitingFor: holding.current ? waiter.waitingFor() : [] })
  }, [publish, waiter])

  // The clock may not run past the next step that is waiting, even when a frame or a tick comes late.
  // The ceiling follows Learn: set while it is active, removed when it stops or the waiter is replaced.
  // A waiter made while the song is playing (the steps changed, e.g. the loop was turned off) starts at the clock, so its
  // first step is not behind the clock and the ceiling never pulls the song back.
  const startedAt = useRef<typeof waiter | undefined>(undefined)
  useEffect(() => {
    if (active) {
      if (startedAt.current !== waiter) {
        startedAt.current = waiter
        waiter.reset(clock.nowSeconds())
      }
      clock.setCeiling?.(waiter.nextStartS())
    }
    return () => clock.setCeiling?.(undefined)
  }, [active, waiter, clock])

  // The song reaches a step: stop the clock at the step start.
  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => {
      const { clock: c, keysDown: down } = live.current
      const before = waiter.progress().step
      const at = waiter.holdAt(c.nowSeconds(), down)
      // Steps that were passed in this tick were passed by keys already down (a press passes its step at once).
      const passedTo = waiter.progress().step
      for (let i = before; i < passedTo; i++) live.current.onStepDone?.(steps[i].pitches, steps[i].startS)
      if (at === undefined) {
        c.setCeiling?.(waiter.nextStartS())
        // The step was done by keys already down, or by a press: the song goes on.
        if (holding.current) {
          holding.current = false
          c.play()
        }
        publishWaiter()
        return
      }
      // Stop and move back once. Seeking again only when something started the clock while the step waits.
      if (!holding.current || c.isPlaying) {
        c.pause()
        c.seek(at)
      }
      c.setCeiling?.(at)
      holding.current = true
      publishWaiter()
    }, TICK_MS)
    return () => clearInterval(timer)
  }, [active, waiter, steps, publishWaiter, live])

  // Key presses. Only while Learn is active: a paused song does not count keys.
  useEffect(() => {
    return subscribe((events) => {
      if (!live.current.active) return
      for (const ev of events) {
        if (ev.kind !== 'on' || ev.velocity <= 0) continue
        const at = live.current.clock.nowSeconds()
        const index = waiter.progress().step
        // A key is right only when it belongs to the step and is not too early to count (the window).
        const step = steps[index]
        const ok = waiter.expects(ev.note)
        const counts = ok && step !== undefined && at >= step.startS - live.current.windowS
        live.current.onKey?.(ev.note, ok, at, counts)
        if (waiter.press(ev.note, at)) {
          live.current.onStepDone?.(steps[index].pitches, steps[index].startS)
          // Only a stopped song is started again. After an early tap the clock has not stopped.
          if (holding.current) {
            holding.current = false
            live.current.clock.play()
          }
        }
      }
      live.current.clock.setCeiling?.(waiter.nextStartS())
      publishWaiter()
    })
  }, [subscribe, waiter, steps, publishWaiter, live])

  const restart = useCallback(
    (fromS: number) => {
      waiter.reset(fromS)
      holding.current = false
      if (active) clock.setCeiling?.(waiter.nextStartS())
      publish(NOT_HOLDING)
    },
    [waiter, publish, active, clock]
  )

  const isDone = useCallback(() => waiter.done(), [waiter])

  return { holding: shown.holding, waitingFor: shown.waitingFor, restart, isDone }
}
