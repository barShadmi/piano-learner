import { useEffect } from 'react'
import type { Activity } from './playState'

// Tells the main process while a Listen, Play along or Learn run is playing, so the background update check waits
// until the run is over. It only sends a true or false; it never touches the sound.
export function usePractising(activity: Activity): void {
  const playing = activity === 'listen' || activity === 'watch' || activity === 'learn'
  useEffect(() => {
    void window.pianoLearner.updates?.practising(playing).catch(() => undefined)
  }, [playing])
  useEffect(
    () => () => {
      void window.pianoLearner.updates?.practising(false).catch(() => undefined)
    },
    []
  )
}
