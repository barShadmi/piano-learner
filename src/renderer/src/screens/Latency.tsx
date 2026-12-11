import { useCallback, useEffect, useState } from 'react'
import type { MidiStatusReply } from '../../../shared/audio'
import {
  KEYS_NEEDED,
  PLAY_A_KEY_FIRST,
  SOUND_OFF_LINE,
  hasTimedKey,
  progressAnnouncement,
  resultLine,
  setupRows,
  soundCardLine,
  soundIsOff,
  timingRows,
  verdict,
  verdictWords,
  type LatencyReply,
  type LatencySummary
} from '../../../shared/latency'
import { ScreenTitle, ScreenTools } from '../ShellSlots'
import page from '../styles/page.module.css'
import styles from './Latency.module.css'

// The Delay test. The main process times the keys and the sound card; this screen only
// reads the numbers through the bridge. It never plays or times sound itself.
export default function Latency() {
  const [summary, setSummary] = useState<LatencySummary | undefined>(undefined)
  const [problem, setProblem] = useState<string | undefined>(undefined)
  // undefined until the first answer about the piano.
  const [piano, setPiano] = useState<MidiStatusReply | undefined>(undefined)
  const [saved, setSaved] = useState(false)
  const [message, setMessage] = useState('')

  const askSummary = useCallback(() => {
    window.pianoLearner.latency.summary().then(
      (reply: LatencyReply) => {
        if (reply.ok) {
          setSummary(reply.summary)
          setProblem(undefined)
        } else {
          setProblem(reply.error)
        }
      },
      () => setProblem('The delay numbers did not answer.')
    )
  }, [])

  const askPiano = useCallback(() => {
    window.pianoLearner.midi.status().then(
      (reply) => setPiano(reply),
      () => setPiano({ ok: false, error: 'The piano did not answer.' })
    )
  }, [])

  // Forget any old timings when the screen opens, then keep reading the numbers.
  // Each read also collects the keys played since the last one.
  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setInterval> | undefined
    const begin = (): void => {
      if (cancelled) return
      askSummary()
      timer = setInterval(askSummary, 500)
    }
    window.pianoLearner.latency.clear().then(begin, begin)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [askSummary])

  // Check the piano now, and again every 2 seconds so a plugged-in piano shows up by itself.
  useEffect(() => {
    askPiano()
    const timer = setInterval(askPiano, 2000)
    return () => clearInterval(timer)
  }, [askPiano])

  // Start over and Save report do nothing until a key is timed (they are also aria-disabled then).
  const keyTimed = hasTimedKey(summary)

  const startOver = (): void => {
    if (!keyTimed) return
    setSaved(false)
    setMessage('')
    window.pianoLearner.latency.clear().then(
      (reply) => {
        if (reply.ok) askSummary()
        else setProblem(reply.error)
      },
      () => setProblem('The delay numbers could not be cleared.')
    )
  }

  const reconnectPiano = (): void => {
    window.pianoLearner.midi.reconnect().then(askPiano, askPiano)
  }

  const saveReport = (): void => {
    if (!keyTimed) return
    window.pianoLearner.latency.save().then(
      (reply) => {
        if (reply.ok) {
          setSaved(true)
          setMessage('Report saved.')
        } else {
          setMessage(reply.error)
        }
      },
      () => setMessage('The report could not be saved.')
    )
  }

  const showFile = (): void => {
    window.pianoLearner.latency.showFile().then(
      (reply) => {
        if (!reply.ok) setMessage(reply.error)
      },
      () => setMessage('The folder could not be opened.')
    )
  }

  const count = summary?.count ?? 0
  const shown = Math.min(count, KEYS_NEEDED)
  const connected = piano?.ok === true && piano.status.connected
  const full = summary !== undefined && count >= KEYS_NEEDED
  // The piano is there but no sound output runs, so no key can be timed.
  const soundOff = connected && summary !== undefined && soundIsOff(summary)
  const words = full ? verdictWords(verdict(summary), summary.medianMs) : undefined

  return (
    <main className={`${page.page} ${page.narrow}`}>
      <ScreenTitle id="latency-title">Delay test</ScreenTitle>
      <ScreenTools>
        <a href="#/sound" className={`button button-secondary ${page.soft}`}>
          Back to Sound & Delay
        </a>
      </ScreenTools>

      <section className={page.section} aria-labelledby="latency-title">
        <div className={page.group}>
          <div className={`${page.row} ${page.stack}`}>
            <p className={page.note}>
              Play any key on the piano {KEYS_NEEDED} times, at any speed. The app measures how long each
              key takes to sound.
            </p>

            {piano !== undefined && !connected ? (
              <>
                <p className={page.note}>Connect the piano to run the test.</p>
                <button type="button" className={`button button-secondary ${page.soft}`} onClick={reconnectPiano}>
                  Reconnect piano
                </button>
              </>
            ) : null}

            {soundOff ? (
              <p className={page.reason}>{SOUND_OFF_LINE}</p>
            ) : (
              <>
                <p className={page.big} id="progress-label">
                  {`${shown} of ${KEYS_NEEDED} keys`}
                </p>
                {/* Only every 5 keys and at the end are read out, not every key. */}
                <p className={styles.visuallyHidden} aria-live="polite">
                  {progressAnnouncement(shown)}
                </p>
                <div
                  className={styles.track}
                  role="progressbar"
                  aria-labelledby="progress-label"
                  aria-valuemin={0}
                  aria-valuemax={KEYS_NEEDED}
                  aria-valuenow={shown}
                >
                  <div className={styles.fill} style={{ transform: `scaleX(${shown / KEYS_NEEDED})` }} />
                </div>
              </>
            )}

            {problem ? <p className={page.reason}>{problem}</p> : null}

            {/* Always there, empty until 20 keys, so the result is read out once when it appears. */}
            <p className={styles.visuallyHidden} role="status">
              {summary && words ? `${resultLine(summary.medianMs)} ${words.text}` : ''}
            </p>
          </div>

          {summary && words ? (
            <div className={`${page.row} ${page.stack}`}>
              <p className={styles.result}>{resultLine(summary.medianMs)}</p>
              <p className={`${styles.verdict} ${styles[verdict(summary)]}`}>
                <span aria-hidden="true" className={styles.glyph}>
                  {words.glyph}
                </span>
                {words.text}
              </p>
              {words.tips.length > 0 ? (
                <>
                  <p className={page.note}>What to try:</p>
                  <ul className={styles.tips}>
                    {words.tips.map((tip) => (
                      <li key={tip}>{tip}</li>
                    ))}
                  </ul>
                </>
              ) : null}
              <p className={page.note}>{soundCardLine(summary.backend)}</p>
            </div>
          ) : null}

          <div className={page.row}>
            {keyTimed ? null : (
              <p className={page.rowNote} id="play-first-hint">
                {PLAY_A_KEY_FIRST}
              </p>
            )}
            <div className={page.actions}>
              <button
                type="button"
                className={`button button-secondary ${page.soft}`}
                aria-disabled={keyTimed ? undefined : 'true'}
                aria-describedby={keyTimed ? undefined : 'play-first-hint'}
                onClick={startOver}
              >
                Start over
              </button>
              <button
                type="button"
                className="button"
                aria-disabled={keyTimed ? undefined : 'true'}
                aria-describedby={keyTimed ? undefined : 'play-first-hint'}
                onClick={saved ? showFile : saveReport}
              >
                {saved ? 'Show report' : 'Save report'}
              </button>
            </div>
          </div>
        </div>
        <p className={page.footer} role="status">
          {message}
        </p>
      </section>

      {summary && words ? (
        <section className={page.section} aria-labelledby="details-title">
          <h2 className={page.sectionTitle} id="details-title">
            Details
          </h2>
          <div className={page.group}>
            <table className={styles.table} aria-labelledby="details-title">
              <tbody>
                {[...timingRows(summary), ...setupRows(summary)].map((row) => (
                  <tr key={row.label}>
                    <th scope="row">{row.label}</th>
                    <td>{row.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </main>
  )
}
