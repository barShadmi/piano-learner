import { useCallback, useEffect, useMemo, useState } from 'react'
import { applyEvents, type KeysState } from '../keyboard/keysDown'

// What a lesson screen needs to know about the piano. It only listens: the sound is made by the audio engine.
export interface KeysPlayed {
  /** The keys held down right now. */
  down: ReadonlySet<number>
  /** Every key pressed since the last reset, oldest first. */
  played: readonly number[]
  /** When each key in `played` was pressed, in seconds, by the engine's own clock. */
  times: readonly number[]
  /** Forget the presses (a new step starts). */
  reset: () => void
  /** Whether the piano is there: 'unknown' until the first answer. */
  piano: 'unknown' | 'connected' | 'missing'
}

const NOTHING_DOWN: KeysState = { down: new Set(), pedal: false }
const ASK_EVERY_MS = 2000

export function useKeysPlayed(): KeysPlayed {
  const [keys, setKeys] = useState<KeysState>(NOTHING_DOWN)
  const [presses, setPresses] = useState<readonly { note: number; seconds: number }[]>([])
  const [piano, setPiano] = useState<KeysPlayed['piano']>('unknown')

  // Subscribes once. The listener only sets state, so nothing here can hold up the engine.
  useEffect(() => {
    return window.pianoLearner.midi.onEvents((events) => {
      setKeys((now) => applyEvents(now, events))
      const fresh = events
        .filter((e) => e.kind === 'on' && e.velocity > 0)
        .map((e) => ({ note: e.note, seconds: e.timeUs / 1e6 }))
      if (fresh.length > 0) setPresses((now) => [...now, ...fresh])
    })
  }, [])

  // Asks if the piano is connected now, and every 2 seconds. A missing piano lets every key go up.
  useEffect(() => {
    let alive = true
    const ask = (): void => {
      const show = (connected: boolean): void => {
        if (!alive) return
        setPiano(connected ? 'connected' : 'missing')
        if (!connected) setKeys(NOTHING_DOWN)
      }
      window.pianoLearner.midi.status().then(
        (reply) => show(reply.ok && reply.status.connected),
        () => show(false)
      )
    }
    ask()
    const timer = setInterval(ask, ASK_EVERY_MS)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [])

  const reset = useCallback(() => setPresses([]), [])
  const played = useMemo(() => presses.map((p) => p.note), [presses])
  const times = useMemo(() => presses.map((p) => p.seconds), [presses])

  return { down: keys.down, played, times, reset, piano }
}
