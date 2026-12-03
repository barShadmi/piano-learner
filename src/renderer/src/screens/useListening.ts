// "Listen to this line / bar / the whole song": the notes go to the audio engine, and the song clock says which
// notes sound, so the screen can mark them. Sound never goes through the screen.
import { useEffect, useRef, useState, type RefObject } from 'react'
import { barRange, soundingAtBeat, type Draft, type LineSpan, type Sounding } from '../../../shared/review'
import { SongClock } from '../falling/clock'
import { songEventsPlan } from '../falling/songEvents'
import { beatToSeconds, secondsToBeat, songNotesInSeconds } from '../../../shared/songTime'
import { SOUND_OFF, soundIsRunning } from './playState'
import { COULD_NOT_START, prefersReducedMotion, scopeKey, type Scope } from './reviewHelpers'

interface Options {
  present: Draft | undefined
  span: LineSpan | undefined
  host: RefObject<HTMLElement | null>
  setLineIndex: (index: number) => void
  setMessage: (text: string) => void
  setWaitingFor: (id: string | undefined) => void
}

export function useListening({ present, span, host, setLineIndex, setMessage, setWaitingFor }: Options) {
  // Listening: what the engine plays now. `session` changes on every start and stop, so a late answer is ignored.
  const [listening, setListening] = useState<string | undefined>(undefined)
  // What sounds now, from the song clock. It only changes when a note starts or ends, never every frame.
  const [now, setNow] = useState<Sounding | undefined>(undefined)
  const clock = useRef(new SongClock())
  const latestSong = useRef<Draft | undefined>(undefined)
  const lastNowKey = useRef('')
  const session = useRef(0)
  const soundOn = useRef(false)
  const endTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  // Stops the engine song and the timer that ends it. Silent when nothing plays.
  const stopSound = (): void => {
    session.current++
    clearTimeout(endTimer.current)
    endTimer.current = undefined
    clock.current.pause()
    setListening(undefined)
    if (!soundOn.current) return
    soundOn.current = false
    window.pianoLearner.song.stop().then(
      () => undefined,
      () => undefined
    )
  }

  // Leaving the screen stops the sound.
  useEffect(() => {
    return () => {
      // A counter, not a node: the latest value is wanted here, so a late answer cannot start sound after leaving.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      session.current++
      clearTimeout(endTimer.current)
      if (soundOn.current) {
        soundOn.current = false
        window.pianoLearner.song.stop().then(
          () => undefined,
          () => undefined
        )
      }
    }
  }, [])

  useEffect(() => {
    latestSong.current = present
  })

  // While the engine plays, the song clock says which notes sound. It is only read here, one frame at a time.
  useEffect(() => {
    if (!listening) return
    let raf = 0
    const tick = (): void => {
      const draftNow = latestSong.current
      if (draftNow) {
        const beat = secondsToBeat(draftNow.song.tempos, clock.current.nowSeconds())
        const at = soundingAtBeat(draftNow.song, beat)
        const key = `${at.ids.join(',')}|${at.bar}|${at.newestStart}`
        if (key !== lastNowKey.current) {
          lastNowKey.current = key
          setNow(at)
          // The list shows one line, so it moves to the line of the note that sounds.
          if (at.newestStart !== undefined) {
            const start = at.newestStart
            const to = draftNow.lines.findIndex((l) => start >= l.startBeat && start < l.endBeat)
            if (to >= 0) setLineIndex(to)
          }
        }
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [listening, setLineIndex])

  // The bar and the note that sound are kept in view, without smooth scrolling when the user wants less motion.
  const soundingBar = listening ? now?.bar : undefined
  const soundingKey = listening ? (now?.ids.join(',') ?? '') : ''
  useEffect(() => {
    if (soundingBar === undefined) return
    const behavior = prefersReducedMotion() ? 'auto' : 'smooth'
    const root = host.current
    const bar = root?.querySelector<HTMLElement>('section[data-bar][data-sounding]')
    const chipNow = root?.querySelector<HTMLElement>('button[data-chip][data-sounding]')
    bar?.scrollIntoView?.({ block: 'nearest', behavior })
    chipNow?.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior })
  }, [soundingBar, soundingKey, host])

  // Plays this line (from the start of the line) or the whole song through the engine, as the Play screen does.
  const listenTo = (scope: Scope): void => {
    if (!present) return
    const draft = present
    const mine = ++session.current
    clearTimeout(endTimer.current)
    endTimer.current = undefined
    setWaitingFor(undefined)
    const timed = songNotesInSeconds(draft.song)
    let notes = timed.notes
    // The part to play: the line, or one bar. The song clock starts at the beginning of that part.
    const part = scope === 'line' ? span : typeof scope === 'object' ? barRange(draft.song, scope.bar) : undefined
    let offset = 0
    if (part) {
      const inside = new Set(
        draft.song.notes.filter((n) => n.start >= part.startBeat && n.start < part.endBeat).map((n) => n.id)
      )
      offset = beatToSeconds(draft.song.tempos, part.startBeat)
      notes = notes.filter((n) => inside.has(n.id)).map((n) => ({ ...n, startS: n.startS - offset, endS: n.endS - offset }))
    }
    if (notes.length === 0) {
      setListening(undefined)
      setMessage('There are no notes to listen to.')
      return
    }
    const { events } = songEventsPlan({ notes, maxDurationS: timed.maxDurationS })
    const endMs = events.reduce((most, e) => Math.max(most, e.timeMs), 0)
    const failed = (reason: string): void => {
      if (mine !== session.current) return
      soundOn.current = false
      setListening(undefined)
      setMessage(reason)
    }
    window.pianoLearner.audio.state().then(
      (state) => {
        if (mine !== session.current) return
        if (!soundIsRunning(state)) {
          failed(SOUND_OFF)
          return
        }
        soundOn.current = true
        window.pianoLearner.song.play(events, 0).then(
          (reply) => {
            if (mine !== session.current) return
            if (!reply.ok) {
              failed(reply.error)
              return
            }
            lastNowKey.current = ''
            setNow(undefined)
            clock.current.seek(offset)
            clock.current.play()
            setListening(scopeKey(scope))
            setMessage(
              scope === 'line' ? 'Playing this line.' : scope === 'song' ? 'Playing the whole song.' : `Playing bar ${scope.bar + 1}.`
            )
            // The engine does not say when the song ends, so the screen works it out.
            endTimer.current = setTimeout(() => {
              if (mine !== session.current) return
              endTimer.current = undefined
              soundOn.current = false
              setListening(undefined)
              setMessage('')
            }, endMs + 500)
          },
          () => failed(COULD_NOT_START)
        )
      },
      () => failed(COULD_NOT_START)
    )
  }

  const stop = (): void => {
    if (!listening && !soundOn.current) return
    stopSound()
    setMessage('Stopped.')
  }

  return { listening, shown: listening ? now : undefined, listenTo, stop, stopSound, soundOn }
}
