import { useCallback, useEffect, useRef, useState } from 'react'
import type { AudioState, MidiEvent, MidiStatusReply } from '../../../shared/audio'
import AppearanceControl from '../AppearanceControl'
import { ScreenTitle } from '../ShellSlots'
import page from '../styles/page.module.css'
import SoundSettings from './SoundSettings'
import UpdatesBox from './UpdatesBox'
import {
  fallbackLine,
  lastKeyLine,
  latestKeyDown,
  LOCAL_CONTROL_TIP,
  localControlLine,
  PIANO_SOUND_CREDIT,
  pianoHelp,
  pianoLine,
  pianoProblem,
  pianoSoundLine,
  statusLine
} from './soundText'

// What the screen shows when the main process does not answer.
const didNotAnswer = (now: AudioState): AudioState => ({
  phase: 'failed',
  error: 'The sound engine did not answer.',
  piano: now.piano,
  pianoError: now.pianoError
})

// Words and a shape for each phase, so colour is never the only signal.
const badge = {
  starting: { label: 'Starting', glyph: '…' },
  on: { label: 'On', glyph: '✓' },
  off: { label: 'Off', glyph: '○' },
  failed: { label: 'Problem', glyph: '▲' }
} as const

// The same idea for the piano sound.
const pianoSoundBadge = {
  loading: { label: 'Loading', glyph: '…' },
  ready: { label: 'Ready', glyph: '✓' },
  failed: { label: 'Problem', glyph: '▲' }
} as const

export default function Sound() {
  const [state, setState] = useState<AudioState>({ phase: 'starting', piano: 'loading' })
  const [beep, setBeep] = useState('')
  const busy = useRef(false)
  // undefined until the first answer from the main process.
  const [piano, setPiano] = useState<MidiStatusReply | undefined>(undefined)
  const [lastKey, setLastKey] = useState<MidiEvent | undefined>(undefined)

  const askPiano = useCallback(() => {
    window.pianoLearner.midi.status().then(
      (reply) => setPiano(reply),
      () => setPiano({ ok: false, error: 'The piano did not answer.' })
    )
  }, [])

  // Check the piano now, and again every 2 seconds so a plugged-in piano shows up by itself.
  useEffect(() => {
    askPiano()
    const timer = setInterval(askPiano, 2000)
    return () => clearInterval(timer)
  }, [askPiano])

  // Key presses for the "Last key" line. The sound itself never comes through here.
  useEffect(() => {
    return window.pianoLearner.midi.onEvents((events) => {
      const key = latestKeyDown(events)
      if (key) setLastKey(key)
    })
  }, [])

  const reconnectPiano = () => {
    window.pianoLearner.midi.reconnect().then(
      (reply) => {
        if (reply.ok) askPiano()
        else setPiano(reply)
      },
      () => setPiano({ ok: false, error: 'The piano did not answer.' })
    )
  }

  // Ask the main process what sound is doing now.
  useEffect(() => {
    let cancelled = false
    window.pianoLearner.audio.state().then(
      (next) => {
        if (!cancelled) setState(next)
      },
      () => {
        if (!cancelled) setState(didNotAnswer)
      }
    )
    return () => {
      cancelled = true
    }
  }, [])

  // While sound is still opening or the piano sound is still loading (each can take a
  // while), keep asking.
  useEffect(() => {
    if (state.phase !== 'starting' && state.piano !== 'loading' && !state.pausedInBackground) return
    let cancelled = false
    const timer = setTimeout(() => {
      window.pianoLearner.audio.state().then(
        (next) => {
          if (!cancelled) setState(next)
        },
        () => {
          if (!cancelled) setState(didNotAnswer)
        }
      )
    }, 500)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [state])

  const startSound = () => {
    if (busy.current) return
    busy.current = true
    setBeep('')
    setState((now) => ({ phase: 'starting', piano: now.piano, pianoError: now.pianoError }))
    window.pianoLearner.audio
      .start()
      .then(setState, () => setState(didNotAnswer))
      .finally(() => {
        busy.current = false
      })
  }

  const playBeep = () => {
    if (state.phase !== 'on') return
    window.pianoLearner.audio.testTone().then(
      (reply) =>
        setBeep(
          reply.ok
            ? 'Playing a short beep. If you hear nothing, check your volume and cables.'
            : reply.error
        ),
      () => setBeep('The test sound could not play.')
    )
  }

  const canPlay = state.phase === 'on'
  const pianoSound = state.piano
  const result = state.result
  const connected = piano?.ok === true && piano.status.connected
  const pianoBadge = piano === undefined ? 'Checking' : connected ? 'Connected' : 'Not found'
  const pianoGlyph = piano === undefined ? '…' : connected ? '✓' : '○'
  const problem = pianoProblem(piano)
  const localLine = localControlLine(piano)
  const help = pianoHelp(piano)

  const badgeClass = (extra = ''): string => `${page.badge} ${extra}`

  return (
    <main className={`${page.page} ${page.narrow}`}>
      <ScreenTitle id="sound-title">Sound &amp; Delay</ScreenTitle>

      <section className={page.section} aria-labelledby="status-title">
        <h2 className={page.sectionTitle} id="status-title">
          Sound status
        </h2>
        <div className={page.group}>
          <div className={page.row}>
            <p className={`${page.big} ${page.rowText}`} role="status">
              {statusLine(state)}
            </p>
            <p className={badgeClass(state.phase === 'on' ? page.badgeOn : state.phase === 'failed' ? page.badgeFailed : '')}>
              <span aria-hidden="true" className={page.glyph}>
                {badge[state.phase].glyph}
              </span>
              {badge[state.phase].label}
            </p>
          </div>

          {state.phase === 'on' && result?.fallbackReason ? (
            <div className={`${page.row} ${page.stack}`}>
              <p className={page.note}>{fallbackLine(result.backend)}</p>
              <p className={page.reason}>
                <strong>Reason:</strong> {result.fallbackReason}
              </p>
              <button type="button" className="button" onClick={startSound}>
                Try again
              </button>
            </div>
          ) : null}

          {state.phase === 'failed' ? (
            <div className={`${page.row} ${page.stack}`}>
              <p className={page.reason}>
                <strong>Reason:</strong> {state.error ?? 'No reason was given.'}
              </p>
              <p className={page.note}>Check that your headphones or speakers are plugged in and not used by another app.</p>
              <button type="button" className="button" onClick={startSound}>
                Try again
              </button>
            </div>
          ) : null}

          {state.phase === 'off' ? (
            <div className={`${page.row} ${page.stack}`}>
              <button type="button" className="button" onClick={startSound}>
                Start sound
              </button>
            </div>
          ) : null}
        </div>
      </section>

      <SoundSettings settingsNote={state.settingsNote} onState={setState} />

      <UpdatesBox />

      <section className={page.section} aria-labelledby="piano-title">
        <h2 className={page.sectionTitle} id="piano-title">
          Piano
        </h2>
        <div className={page.group}>
          <div className={page.row}>
            <p className={`${page.big} ${page.rowText}`} role="status">
              {pianoLine(piano, true)}
            </p>
            <p className={badgeClass(connected ? page.badgeOn : '')}>
              <span aria-hidden="true" className={page.glyph}>
                {pianoGlyph}
              </span>
              {pianoBadge}
            </p>
          </div>
          <div className={`${page.row} ${page.stack}`}>
            {help ? <p className={page.note}>{help}</p> : null}
            {localLine ? (
              <>
                <p className={page.note}>{localLine}</p>
                <p className={page.note}>{LOCAL_CONTROL_TIP}</p>
              </>
            ) : null}
            {problem ? <p className={page.reason}>Piano problem: {problem}</p> : null}
            <p className={page.note}>{lastKeyLine(lastKey)}</p>
            <button type="button" className={`button button-secondary ${page.soft}`} onClick={reconnectPiano}>
              Reconnect piano
            </button>
          </div>
        </div>
      </section>

      <section className={page.section} aria-labelledby="piano-sound-title">
        <h2 className={page.sectionTitle} id="piano-sound-title">
          Piano sound
        </h2>
        <div className={page.group}>
          <div className={page.row}>
            <p className={`${page.big} ${page.rowText}`} role="status">
              {pianoSoundLine(pianoSound, state.phase === 'on')}
            </p>
            <p className={badgeClass(pianoSound === 'ready' ? page.badgeOn : pianoSound === 'failed' ? page.badgeFailed : '')}>
              <span aria-hidden="true" className={page.glyph}>
                {pianoSoundBadge[pianoSound].glyph}
              </span>
              {pianoSoundBadge[pianoSound].label}
            </p>
          </div>
          <div className={`${page.row} ${page.stack}`}>
            {pianoSound === 'failed' ? (
              <p className={page.reason}>
                <strong>Reason:</strong> {state.pianoError ?? 'No reason was given.'}
              </p>
            ) : null}
            <p className={page.note}>{PIANO_SOUND_CREDIT}</p>
          </div>
        </div>
      </section>

      <section className={page.section} aria-labelledby="test-title">
        <h2 className={page.sectionTitle} id="test-title">
          Test your sound
        </h2>
        <div className={page.group}>
          <div className={`${page.row} ${page.stack}`}>
            <p className={page.note}>
              Put on your headphones and turn the volume down a little, then press the button. You
              should hear a short beep.
            </p>
            <button
              type="button"
              className="button"
              aria-disabled={canPlay ? undefined : 'true'}
              aria-describedby={canPlay ? undefined : 'test-hint'}
              onClick={playBeep}
            >
              Play test sound
            </button>
            {canPlay ? null : (
              <p className={page.note} id="test-hint">
                Turn sound on first. Use Try again or Start sound above.
              </p>
            )}
            <p className={page.note} role="status">
              {beep}
            </p>
          </div>
        </div>
      </section>

      <section className={page.section} aria-labelledby="delay-title">
        <h2 className={page.sectionTitle} id="delay-title">
          Delay
        </h2>
        <div className={page.group}>
          <div className={page.row}>
            <p className={`${page.note} ${page.rowText}`}>See how long a key takes to sound on this PC.</p>
            <a href="#/latency" className={`button button-secondary ${page.soft}`}>
              Test the delay
            </a>
          </div>
        </div>
      </section>

      <section className={page.section} aria-labelledby="appearance-title">
        <h2 className={page.sectionTitle} id="appearance-title">
          Appearance
        </h2>
        <div className={page.group}>
          <div className={page.row}>
            <p className={`${page.note} ${page.rowText}`}>Auto follows your Windows setting.</p>
            <AppearanceControl />
          </div>
        </div>
      </section>
    </main>
  )
}
