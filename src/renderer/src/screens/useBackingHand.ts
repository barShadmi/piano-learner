import { useCallback, useEffect, useRef, useState } from 'react'
import type { SongEvent, SongLoop } from '../../../shared/audio'
import { SongClock } from '../falling/clock'
import { correction } from '../falling/follow'
import { engineStart } from '../../../shared/practice'
import { useLatest } from '../useLatest'
import { soundIsRunning, type Activity } from './playState'

const NO_STEPS: readonly number[] = []

/** In Play along the backing starts again when the engine is more than this far (seconds) from the clock. */
export const BACKING_DRIFT_S = 0.06

/**
 * One Learn segment of the backing: the note-ons from `fromS` up to (not including) `nextS`, and the note-offs of those
 * notes, even when an off falls after `nextS`, so a note that crosses the next step keeps ringing until the next segment's
 * play() releases it. Nothing at or after `nextS` is a note-on, so nothing can sound before its step. `nextS` undefined: to the
 * end of the song. The events are in engine time (song time divided by `speed`), so the limits are scaled the same way.
 */
/**
 * Where the engine starts for a step at `fromS`: rounded like the event times (see songEventsPlan), so a note that begins
 * exactly at the step is never earlier than the start. engineStart does not round, which would skip such a note.
 */
export function learnFromMs(fromS: number, speed: number): number {
  return Math.max(0, Math.round((fromS * 1000) / speed))
}

export function learnSegment(events: readonly SongEvent[], fromS: number, nextS: number | undefined, speed: number): SongEvent[] {
  const fromMs = Math.round((fromS * 1000) / speed)
  const nextMs = nextS === undefined ? Infinity : Math.round((nextS * 1000) / speed)
  const taken = new Map<number, boolean>()
  const out: SongEvent[] = []
  for (const e of events) {
    if (e.on) {
      const inside = e.timeMs >= fromMs && e.timeMs < nextMs
      taken.set(e.note, inside)
      if (inside) out.push(e)
    } else if (taken.get(e.note) === true) {
      taken.set(e.note, false)
      out.push(e)
    }
  }
  return out
}

// The other hand as a backing track while Bar practises one hand (Learn or Play along). Sound runs in the native engine,
// never here: this only sends it the other hand's events, like useListenEngine. The clock is the master. In Learn the
// song stops at every step, so the backing stops with it and starts again from the clock when the step is done. In Play
// along the clock decides Bar's score, so a backing that drifts is restarted, never the clock moved.
export function useBackingHand({
  clock,
  activity,
  enabled,
  holding,
  speed,
  events,
  loop,
  round,
  stepStarts = NO_STEPS,
  restartKey = 0
}: {
  clock: SongClock
  activity: Activity
  /** Hands is one hand and the other hand is set to Hear it. */
  enabled: boolean
  /** Learn is stopped at a step, waiting for keys. */
  holding: boolean
  /** The tempo as a fraction; the events were built with it. */
  speed: number
  /** The other hand's engine events (empty: nothing to play). */
  events: readonly SongEvent[]
  /** The range the engine repeats by itself (Play along with a loop). Undefined: the backing starts again at each new round. */
  loop?: SongLoop
  round: number
  /** The start times (song seconds) of Learn's steps, in order. Learn plays the backing one step at a time. */
  stepStarts?: readonly number[]
  /** Changes whenever something else stopped the engine song (stopListening): the backing then starts again. */
  restartKey?: number
}) {
  const active = enabled && events.length > 0 && (activity === 'watch' || activity === 'learn')
  const learning = activity === 'learn'
  const checkDrift = active && activity === 'watch'
  // `session` changes at every start and stop, so a late answer from an older start is ignored.
  const session = useRef(0)
  const leadInTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  // True while a start is pending or the engine song of the backing is meant to be playing: only then is a stop sent.
  const live = useRef(false)
  // True once the engine said yes to this start (so the position check has something to ask about).
  const heard = useRef(false)
  // The engine's sound state, asked once per run so a restart does not wait for the answer.
  const soundOn = useRef<boolean | undefined>(undefined)
  // Learn: where the song stopped at the step that is waiting, and where the playing segment ends (the next step).
  const holdS = useRef<number | undefined>(undefined)
  const segmentEndS = useRef<number | undefined>(undefined)
  const holdingNow = useLatest(holding)
  const wasHolding = useRef(false)
  // Bumped when the backing drifted: the main effect runs again and starts from the clock.
  const [kick, setKick] = useState(0)
  // True when the sound is off or the engine refused the song: nothing of the backing is heard (for the words on screen).
  const [unavailable, setUnavailable] = useState(false)
  // A run that is over forgets it (set while rendering, the way React allows for state that follows a prop).
  if (!active && unavailable) setUnavailable(false)

  const stopBacking = useCallback(() => {
    session.current++
    clearTimeout(leadInTimer.current)
    leadInTimer.current = undefined
    heard.current = false
    segmentEndS.current = undefined
    if (!live.current) return
    live.current = false
    window.pianoLearner.song.stop().then(
      () => undefined,
      () => undefined
    )
  }, [])

  // Starts the engine song from `fromS` (song seconds). Play along sends the whole backing; Learn sends one segment, up to
  // the next step. The next play() replaces the engine song and releases what still rings, so no stop is sent first.
  const begin = useCallback(
    (fromS: number) => {
      const all = events
      const spd = speed
      const engineLoop = loop
      const steps = stepStarts
      const isLearn = learning
      const mine = ++session.current
      clearTimeout(leadInTimer.current)
      leadInTimer.current = undefined
      live.current = true
      heard.current = false
      let toPlay = all as SongEvent[]
      segmentEndS.current = undefined
      if (isLearn) {
        const next = steps.find((t) => t > fromS + 1e-6)
        segmentEndS.current = next
        toPlay = learnSegment(all, fromS, next, spd)
      }
      const send = (fromMs: number): void => {
        window.pianoLearner.song.play(toPlay, fromMs, engineLoop).then(
          (reply) => {
            if (mine !== session.current) return
            if (reply.ok) heard.current = true
            else {
              live.current = false
              setUnavailable(true)
            }
          },
          () => {
            if (mine === session.current) {
              live.current = false
              setUnavailable(true)
            }
          }
        )
      }
      const go = (): void => {
        const start = engineStart(fromS, spd)
        if (start.kind === 'wait') {
          leadInTimer.current = setTimeout(() => {
            leadInTimer.current = undefined
            if (mine !== session.current) return
            send(Math.max(0, Math.round((clock.nowSeconds() * 1000) / spd)))
          }, start.waitMs)
        } else {
          send(learnFromMs(fromS, spd))
        }
      }
      // The sound state is asked once per run. When the sound is off, say nothing: the backing is just absent.
      if (soundOn.current !== undefined) {
        if (soundOn.current) go()
        else {
          live.current = false
          setUnavailable(true)
        }
        return
      }
      window.pianoLearner.audio.state().then(
        (state) => {
          soundOn.current = soundIsRunning(state)
          if (mine !== session.current) return
          if (soundOn.current) go()
          else {
            live.current = false
            setUnavailable(true)
          }
        },
        () => {
          if (mine === session.current) {
            live.current = false
            setUnavailable(true)
          }
        }
      )
    },
    [clock, events, speed, loop, stepStarts, learning]
  )

  // A new round restarts the backing only when the engine does not wrap by itself.
  const roundKey = loop === undefined ? round : 0
  useEffect(() => {
    if (!active) return
    // Learn stopped at a step: the song starts again when the step is done (the effect below).
    if (!(learning && holdingNow.current)) begin(clock.nowSeconds())
    return () => {
      stopBacking()
    }
    // `events` and `loop` are new objects only when the song, the tempo, the hands or the loop changed.
  }, [active, learning, events, speed, loop, roundKey, kick, restartKey, clock, stopBacking, begin, holdingNow])

  // A new run asks the engine's sound state again.
  useEffect(() => {
    if (!active) soundOn.current = undefined
  }, [active])

  // Learn: the hold at a step begins (remember where the clock stopped) and ends (start the next segment from exactly there).
  useEffect(() => {
    const was = wasHolding.current
    wasHolding.current = holding
    if (!active || !learning) {
      // A paused hold keeps its step time: the clock stays stopped there, and the step may be done after the resume.
      if (!holding) holdS.current = undefined
      return
    }
    if (holding && !was) holdS.current = clock.nowSeconds()
    if (!holding && was) {
      const at = clock.nowSeconds()
      const stopped = holdS.current
      holdS.current = undefined
      // The clock went on a few ms since the step was done. A clock far from the step jumped (a new round): the main effect
      // started the song there already, and only a song that is not playing starts here.
      if (stopped !== undefined && at >= stopped - 1e-6 && at - stopped < 0.5) begin(stopped)
      else if (!live.current) begin(at)
    }
  }, [holding, active, learning, clock, begin])

  // Learn: a step done before the clock reached it never holds the song. When the clock is past the end of the segment,
  // the next segment starts from that step.
  useEffect(() => {
    if (!active || !learning) return
    const timer = setInterval(() => {
      const end = segmentEndS.current
      if (end === undefined || holdingNow.current || !clock.isPlaying) return
      if (clock.nowSeconds() > end + 0.02) begin(end)
    }, 20)
    return () => clearInterval(timer)
  }, [active, learning, clock, begin, holdingNow])

  // Play along: once a second, compare the engine with the clock. A backing that is off by more than the limit starts again.
  useEffect(() => {
    if (!checkDrift) return
    const timer = setInterval(() => {
      const mine = session.current
      if (!heard.current) return
      const clockAtAsk = clock.nowSeconds()
      window.pianoLearner.song.position().then(
        (reply) => {
          if (!reply.ok || mine !== session.current || !clock.isPlaying) return
          const section = loop === undefined ? undefined : { startS: (loop.startMs / 1000) * speed, endS: (loop.endMs / 1000) * speed }
          if (correction(clockAtAsk, reply.positionMs, BACKING_DRIFT_S, speed, section) !== undefined) setKick((n) => n + 1)
        },
        () => undefined
      )
    }, 1000)
    return () => clearInterval(timer)
  }, [checkDrift, clock, speed, loop, kick])

  return { stopBacking, unavailable }
}
