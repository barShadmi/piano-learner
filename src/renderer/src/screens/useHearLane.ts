import { useCallback, useEffect, useRef, useState } from 'react'
import type { LaneNote } from '../../../shared/replay'
import { soundIsRunning } from './playState'
import { laneEvents } from './replayView'

export type HearLane = 'song' | 'played'

/** Said when the sound is off. Replay has no Sound button of its own, so it says where to go. */
export const HEAR_SOUND_OFF = 'Sound is off. Turn it on in Sound & Delay, then try again.'
export const HEAR_NO_NOTES = 'There are no notes to hear in this lane.'
const HEAR_FAILED = 'The sound could not start.'
// The engine does not say when a song ends, so the button goes back to "Hear it" a little after the last note.
const TAIL_MS = 500

// Plays one lane of the replay through the native engine, one lane at a time. Sound runs in the engine, never here;
// this only sends it the events, and stops it again.
export function useHearLane() {
  const [hearing, setHearing] = useState<HearLane | undefined>(undefined)
  const [reason, setReason] = useState<string | undefined>(undefined)
  // Changes whenever a lane starts or stops, so a late answer from an older press is ignored.
  const session = useRef(0)
  const started = useRef(false)
  const endTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const stop = useCallback(() => {
    session.current++
    clearTimeout(endTimer.current)
    endTimer.current = undefined
    setHearing(undefined)
    if (!started.current) return
    started.current = false
    window.pianoLearner.song.stop().then(
      () => undefined,
      () => undefined
    )
  }, [])

  // Leaving the screen stops the engine song.
  useEffect(() => stop, [stop])

  const hear = useCallback(
    (lane: HearLane, notes: readonly LaneNote[]) => {
      stop()
      setReason(undefined)
      const { events } = laneEvents(notes)
      if (events.length === 0) {
        setReason(HEAR_NO_NOTES)
        return
      }
      const mine = session.current
      setHearing(lane)
      const fail = (words: string): void => {
        if (mine !== session.current) return
        setHearing(undefined)
        setReason(words)
      }
      window.pianoLearner.audio.state().then((state) => {
        if (mine !== session.current) return
        if (!soundIsRunning(state)) return fail(HEAR_SOUND_OFF)
        started.current = true
        window.pianoLearner.song.play(events, 0).then(
          (reply) => {
            if (mine !== session.current) return
            if (!reply.ok) {
              started.current = false
              return fail(reply.error)
            }
            endTimer.current = setTimeout(stop, events[events.length - 1]!.timeMs + TAIL_MS)
          },
          () => fail(HEAR_FAILED)
        )
      }, () => fail(HEAR_FAILED))
    },
    [stop]
  )

  return { hearing, reason, hear, stop }
}
