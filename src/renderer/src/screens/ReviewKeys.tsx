// Listeners of the Review screen: the keyboard of the computer and the keys of the piano.
import { useEffect, useRef, useState } from 'react'
import type { MidiEvent, MidiStatusReply } from '../../../shared/audio'

// Listens for keys on the whole window while it is shown.
// It subscribes once and always calls the newest handler.
export function Keys({ onKey }: { onKey: (event: KeyboardEvent) => void }): null {
  const latest = useRef(onKey)
  useEffect(() => {
    latest.current = onKey
  })
  useEffect(() => {
    const listener = (event: KeyboardEvent): void => latest.current(event)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])
  return null
}

// Listens to the piano's keys while it is shown. Only the screen's "Play the correct key" state shows it.
export function PianoKeys({ onKeys }: { onKeys: (events: MidiEvent[]) => void }): null {
  const latest = useRef(onKeys)
  useEffect(() => {
    latest.current = onKeys
  })
  useEffect(() => window.pianoLearner.midi.onEvents((events) => latest.current(events)), [])
  return null
}

// Is the piano connected? Checked now and every 2 seconds, as on the Play screen. Undefined until the first answer.
export function usePianoStatus(active: boolean): MidiStatusReply | undefined {
  const [piano, setPiano] = useState<MidiStatusReply | undefined>(undefined)
  useEffect(() => {
    if (!active) return
    let cancelled = false
    const ask = (): void => {
      const show = (reply: MidiStatusReply): void => {
        if (!cancelled) setPiano(reply)
      }
      window.pianoLearner.midi.status().then(show, () => show({ ok: false, error: 'The piano did not answer.' }))
    }
    ask()
    const timer = setInterval(ask, 2000)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [active])
  return piano
}
