import { useCallback, useEffect, useRef, useState } from 'react'
import type { SongEvent, SongLoop } from '../../../shared/audio'
import { SongClock } from '../falling/clock'
import { correction } from '../falling/follow'
import { engineStart } from '../../../shared/practice'
import { soundIsRunning, type Activity } from './playState'

/** In Play along the backing starts again when the engine is more than this far (seconds) from the clock. */
export const BACKING_DRIFT_S = 0.06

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
  round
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
}) {
  const playing = enabled && events.length > 0 && (activity === 'watch' || (activity === 'learn' && !holding))
  const checkDrift = playing && activity === 'watch'
  // `session` changes at every start and stop, so a late answer from an older start is ignored.
  const session = useRef(0)
  const leadInTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  // True while a start is pending or the engine song of the backing is meant to be playing: only then is a stop sent.
  const live = useRef(false)
  // True once the engine said yes to this start (so the position check has something to ask about).
  const heard = useRef(false)
  // Bumped when the backing drifted: the main effect runs again and starts from the clock.
  const [kick, setKick] = useState(0)

  const stopBacking = useCallback(() => {
    session.current++
    clearTimeout(leadInTimer.current)
    leadInTimer.current = undefined
    heard.current = false
    if (!live.current) return
    live.current = false
    window.pianoLearner.song.stop().then(
      () => undefined,
      () => undefined
    )
  }, [])

  // A new round restarts the backing only when the engine does not wrap by itself.
  const roundKey = loop === undefined ? round : 0
  useEffect(() => {
    if (!playing) return
    const mine = ++session.current
    live.current = true
    heard.current = false
    const send = (fromMs: number): void => {
      window.pianoLearner.song.play(events as SongEvent[], fromMs, loop).then(
        (reply) => {
          if (mine !== session.current) return
          if (reply.ok) heard.current = true
          else live.current = false
        },
        () => {
          if (mine === session.current) live.current = false
        }
      )
    }
    // Ask the engine first. When the sound is off, say nothing: the backing is just absent.
    window.pianoLearner.audio.state().then(
      (state) => {
        if (mine !== session.current) return
        if (!soundIsRunning(state)) {
          live.current = false
          return
        }
        // The position is read now, after the answer, so the time the question took is not lost.
        const start = engineStart(clock.nowSeconds(), speed)
        if (start.kind === 'wait') {
          leadInTimer.current = setTimeout(() => {
            leadInTimer.current = undefined
            if (mine !== session.current) return
            send(Math.max(0, Math.round((clock.nowSeconds() * 1000) / speed)))
          }, start.waitMs)
        } else {
          send(start.fromMs)
        }
      },
      () => {
        if (mine === session.current) live.current = false
      }
    )
    return () => stopBacking()
    // `events` and `loop` are new objects only when the song, the tempo, the hands or the loop changed.
  }, [playing, events, speed, loop, roundKey, kick, clock, stopBacking])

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

  return { stopBacking }
}
