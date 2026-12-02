import { useCallback, useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react'
import { SongClock } from '../falling/clock'
import { correction } from '../falling/follow'
import type { SongLoop } from '../../../shared/audio'
import { engineStart, type Mode } from '../../../shared/practice'
import { leadInEnd, soundIsRunning, SOUND_OFF, type Activity } from './playState'
import type { PlaySettings } from './usePlaySettings'

type SongEvents = PlaySettings['plan']['events']

/**
 * The range the engine repeats while Listen loops a section, in engine milliseconds (song time divided by the speed).
 * It starts where a round starts on the clock (the lead-in before the section), not at the section's first bar, so that
 * when the engine wraps by itself and the clock jumps back to the same place, both show the same moment. The engine
 * cannot start before time 0, so a round that would begin in the lead-in before the song starts at 0 (`loopStartS`).
 */
export function listenLoop(roundStartS: number, sectionEndS: number, spd: number): SongLoop {
  return { startMs: Math.round((loopStartS(roundStartS) * 1000) / spd), endMs: Math.round((sectionEndS * 1000) / spd) }
}

/** Where the clock goes back to at the end of a Listen round: the round start, but never before time 0 (the engine's loop cannot start there). */
export function loopStartS(roundStartS: number): number {
  return Math.max(0, roundStartS)
}

// The engine song of the Listen mode: asking the native engine to play the song, stopping it, restarting it after a
// change, and keeping the clock in step with the engine's position. Sound runs in the engine, never here; this only
// sends it the events. The state of the run (`activity`, `mode`) belongs to usePlayRun, which hands the setters in.
export function useListenEngine({
  clock,
  listening,
  speedRef,
  restartMatching,
  restartWaiter,
  setActivity,
  setMode
}: {
  clock: SongClock
  /** True while the engine is meant to be playing the song. */
  listening: boolean
  speedRef: MutableRefObject<number>
  restartMatching: (fromS: number) => void
  restartWaiter: (fromS: number) => void
  setActivity: Dispatch<SetStateAction<Activity>>
  setMode: Dispatch<SetStateAction<Mode | undefined>>
}) {
  // Plain reason when the engine could not play the song. The notes keep falling.
  const [heard, setHeard] = useState<string | undefined>(undefined)
  // True when the last Listen was not heard (the sound was off, or the engine refused the song). Unlike `heard` it stays after the song ends, so the end line can say so.
  const [silentLast, setSilentLast] = useState(false)
  // `session` changes whenever Listen starts or stops, so a late answer from an older press is ignored.
  // `leadInTimer` starts the engine song when the lead-in (before time 0) ends.
  const session = useRef(0)
  const leadInTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  // The loop the engine was asked to repeat (undefined: none), kept so the position check reads a wrapping position right.
  const activeLoop = useRef<SongLoop | undefined>(undefined)

  // Stops the engine song and any start that is still waiting. Silent when nothing plays.
  const stopListening = useCallback(() => {
    session.current++
    clearTimeout(leadInTimer.current)
    leadInTimer.current = undefined
    activeLoop.current = undefined
    setHeard(undefined)
    window.pianoLearner.song.stop().then(
      () => undefined,
      () => undefined
    )
  }, [])

  // Leaving the screen stops the engine song.
  useEffect(() => {
    return () => stopListening()
  }, [stopListening])

  // Starts the engine song at the clock position, at tempo `spd` (a fraction). Also used to restart it after a tempo change.
  // With `loop` the engine repeats that range by itself: nothing restarts it at the end of a round.
  const startListening = useCallback((spd: number, events: SongEvents, loop?: SongLoop) => {
    const mine = ++session.current
    clearTimeout(leadInTimer.current)
    leadInTimer.current = undefined
    activeLoop.current = loop
    setHeard(undefined)
    setSilentLast(false)
    setMode('listen')
    // Until the engine answers, Listen is pressed and the status says the sound is starting.
    setActivity('starting')

    const fromS = clock.nowSeconds()
    // Listen does not match: wipe any marks Watch left.
    restartMatching(fromS)
    restartWaiter(fromS)

    // The clock is started whatever the engine says: the notes keep falling without sound.
    const answer = (reply: { ok: true } | { ok: false; error: string }): void => {
      if (mine !== session.current) return
      if (reply.ok) {
        setHeard(undefined)
      } else {
        // Still Listen: the notes fall silently, nothing is matched or counted, and the status gives the reason.
        setActivity('listen')
        setHeard(reply.error)
        setSilentLast(true)
      }
      clock.play(spd)
    }
    const send = (fromMs: number): void => {
      window.pianoLearner.song.play(events, fromMs, loop).then(answer, () =>
        answer({ ok: false, error: 'The song could not start.' })
      )
    }
    const begin = (): void => {
      const start = engineStart(fromS, spd)
      if (start.kind === 'wait') {
        // In the lead-in the clock starts now, and the engine starts when the clock reaches 0.
        clock.play(spd)
        leadInTimer.current = setTimeout(() => {
          leadInTimer.current = undefined
          if (mine !== session.current) return
          const first = leadInEnd()
          clock.seek(first.seekS)
          send(first.fromMs)
        }, start.waitMs)
      } else {
        send(start.fromMs)
      }
    }

    // Ask the engine first. When the sound is off, go straight to the reason: no "Playing with sound." flash.
    window.pianoLearner.audio.state().then(
      (state) => {
        if (mine !== session.current) return
        if (!soundIsRunning(state)) {
          // Still Listen (not Play along): no matching, no Missed count, no score at the end.
          setActivity('listen')
          setHeard(SOUND_OFF)
          setSilentLast(true)
          clock.play(spd)
          return
        }
        setActivity('listen')
        begin()
      },
      () => {
        if (mine !== session.current) return
        answer({ ok: false, error: 'The song could not start.' })
      }
    )
  }, [clock, restartMatching, restartWaiter, setActivity, setMode])

  // Listen again from the clock (or from `seekToS`): the clock waits until the engine answers, then both go on.
  // One place for what a tempo change, a hands change, a loop change and the end of a Listen round all do.
  const restartListen = useCallback(
    (spd: number, events: SongEvents, seekToS?: number, loop?: SongLoop) => {
      clock.pause()
      stopListening()
      if (seekToS !== undefined) clock.seek(seekToS)
      startListening(spd, events, loop)
    },
    [clock, stopListening, startListening]
  )

  // While Listen plays, check the engine's position every second and move the clock if it drifted.
  useEffect(() => {
    if (!listening) return
    const timer = setInterval(() => {
      const mine = session.current
      const clockAtAsk = clock.nowSeconds()
      window.pianoLearner.song.position().then(
        (reply) => {
          if (!reply.ok || mine !== session.current || !clock.isPlaying) return
          // With a loop the engine position wraps by itself, and the distance is measured round the section.
          const loop = activeLoop.current
          const spd = speedRef.current
          const next = correction(clockAtAsk, reply.positionMs, undefined, spd, loop === undefined ? undefined : { startS: (loop.startMs / 1000) * spd, endS: (loop.endMs / 1000) * spd })
          if (next !== undefined) clock.seek(next)
        },
        () => undefined
      )
    }, 1000)
    return () => clearInterval(timer)
  }, [listening, clock, speedRef])

  return { heard, silentLast, stopListening, startListening, restartListen }
}
