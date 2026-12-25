import { useCallback, useEffect, useRef, useState } from 'react'
import type { ClickEvent } from '../../../shared/audio'
import { barOf, countInClicks, metronomeClicks, toEngineClicks, type Click } from '../../../shared/clicks'
import { loadClickSettings, saveClickSettings, type ClickSettings } from '../../../shared/clickSettings'
import type { Song } from '../../../shared/song'
import { appStorage } from '../appStorage'
import type { SongClock } from '../falling/clock'
import type { Activity } from './playState'
import type { PlaySettings } from './usePlaySettings'

// How long the clock runs before the first count-in click, in song seconds, so the first click is not lost to a late start.
const LEAD_BEFORE_FIRST_CLICK_S = 0.3

// The engine plays the clicks. A missing API (old engine, tests) or a refused call is ignored: clicks are a help, never a reason to stop a run.
function sendClicks(events: ClickEvent[]): void {
  try {
    void window.pianoLearner?.clicks?.play(events)?.catch(() => undefined)
  } catch {
    // Ignored on purpose.
  }
}
function stopEngineClicks(): void {
  try {
    void window.pianoLearner?.clicks?.stop()?.catch(() => undefined)
  } catch {
    // Ignored on purpose.
  }
}

type ClickPlaySettings = Pick<PlaySettings, 'measureStarts' | 'endS' | 'speed' | 'span' | 'looping' | 'matchNotes' | 'practiceStart'>

// The count-in and the metronome of the Play screen: the two switches (remembered for the whole app) and the clicks the
// native engine plays for them. The clicks never touch the song's engine song, so Listen and the backing hand are not cut off.
export function useClicks({
  clock,
  settings,
  song,
  activity,
  round
}: {
  clock: SongClock
  settings: ClickPlaySettings
  song: Song
  activity: Activity
  round: number
}) {
  const [clickSettings, setClickSettings] = useState<ClickSettings>(() => loadClickSettings(appStorage()))
  const { measureStarts, endS, speed, span, looping } = settings
  const beatsPerBar = song.measures.map((m) => m.timeSignature.beats)
  // The newest values, read by startWithCountIn (called by the run's handlers, which should not change with every setting).
  const latest = useRef({ clickSettings, settings, beatsPerBar })
  useEffect(() => {
    latest.current = { clickSettings, settings, beatsPerBar }
  })
  // Whether clicks may be playing, and whether they are metronome clicks. A count-in that carries the metronome sets both.
  const anySent = useRef(false)
  const metronomeSent = useRef(false)
  // The count-in already sent the first metronome clicks: the effect below skips its next send.
  const carried = useRef(false)
  // Where the count-in ends, in clock seconds (the start of the anchor bar). Undefined when no count-in is playing or remembered.
  const countInEndS = useRef<number | undefined>(undefined)
  const inCountIn = useCallback((): boolean => countInEndS.current !== undefined && clock.nowSeconds() < countInEndS.current - 1e-6, [clock])

  const change = useCallback((patch: Partial<ClickSettings>) => {
    const next = { ...latest.current.clickSettings, ...patch }
    latest.current.clickSettings = next
    setClickSettings(next)
    saveClickSettings(appStorage(), next)
  }, [])
  const setCountIn = useCallback((on: boolean) => change({ countIn: on }), [change])
  const setMetronome = useCallback((on: boolean) => change({ metronome: on }), [change])

  // A pause keeps the count-in's end (keepCountIn), so a resume inside the count-in can start it again from its start.
  const stopClicks = useCallback((keepCountIn = false) => {
    if (!keepCountIn) countInEndS.current = undefined
    carried.current = false
    metronomeSent.current = false
    if (!anySent.current) return
    anySent.current = false
    stopEngineClicks()
  }, [])

  // A fresh Play along or Learn start. Gives the clock second the run must start at, or undefined when no count-in is wanted.
  const startWithCountIn = useCallback(
    (withMetronome = false): number | undefined => {
      const now = latest.current
      countInEndS.current = undefined
      if (!now.clickSettings.countIn) return undefined
      if (typeof window.pianoLearner?.clicks?.play !== 'function') return undefined
      const s = now.settings
      let first = Infinity
      for (const n of s.matchNotes) first = Math.min(first, n.startS)
      if (!Number.isFinite(first)) return undefined
      const anchorBar = barOf(s.measureStarts, s.looping ? s.span.startS : first)
      const clicks: Click[] = countInClicks({ anchorBar, measureStartsS: s.measureStarts, beatsPerBar: now.beatsPerBar, endS: s.endS })
      if (clicks.length === 0) return undefined
      const startS = Math.min(s.practiceStart, clicks[0].atS - LEAD_BEFORE_FIRST_CLICK_S)
      const all = [...clicks]
      const metronome = withMetronome && now.clickSettings.metronome
      if (metronome) {
        all.push(
          ...metronomeClicks({
            fromS: s.measureStarts[anchorBar],
            toS: s.looping ? s.span.endS : s.endS,
            measureStartsS: s.measureStarts,
            beatsPerBar: now.beatsPerBar,
            endS: s.endS
          })
        )
      }
      sendClicks(toEngineClicks(all, startS, s.speed))
      anySent.current = true
      countInEndS.current = s.measureStarts[anchorBar]
      metronomeSent.current = metronome
      carried.current = metronome
      return startS
    },
    []
  )

  // The metronome of Play along: a click on every beat from the clock to the end of the section or song. It is sent again for
  // each loop round and for a new speed, and stopped when anything else runs (and when the screen goes).
  const metronomeOn = activity === 'watch' && clickSettings.metronome
  useEffect(() => {
    // While the count-in plays, the Metronome switch is ignored (nothing is sent or stopped, so the count-in is not cut off).
    // It takes effect on the next start, or the next effect run (a new round or speed) after the count-in.
    if (!carried.current && inCountIn()) return
    if (!metronomeOn) {
      carried.current = false
      if (metronomeSent.current) {
        metronomeSent.current = false
        anySent.current = false
        stopEngineClicks()
      }
      return
    }
    if (carried.current) {
      carried.current = false
      return
    }
    const from = clock.nowSeconds()
    const clicks = metronomeClicks({ fromS: from, toS: looping ? span.endS : endS, measureStartsS: measureStarts, beatsPerBar: latest.current.beatsPerBar, endS })
    sendClicks(toEngineClicks(clicks, from, speed))
    anySent.current = true
    metronomeSent.current = true
  }, [metronomeOn, round, speed, clock, looping, span, endS, measureStarts, inCountIn])

  useEffect(
    () => () => {
      if (anySent.current) stopEngineClicks()
    },
    []
  )

  return { clickSettings, setCountIn, setMetronome, startWithCountIn, stopClicks, inCountIn }
}
