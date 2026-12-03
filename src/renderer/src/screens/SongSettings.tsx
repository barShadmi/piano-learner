// "Song settings" of a song read from a video: note lengths, bar length, pickup and key. The app guessed them from the
// notes; Bar can change them, and the notes are made again from what the video showed. The sound does not change.
import { useEffect, useRef, useState } from 'react'
import { KEY_CHOICES, keyWords, pickupWords, scaleTempo, tempoAdvice } from '../../../shared/videoDraft'
import type { VideoSettings } from '../../../shared/video'
import styles from './Review.module.css'

interface Props {
  bpm: number
  /** The app is not sure about the speed. */
  tempoUnsure: boolean
  beatsPerBar: 3 | 4
  /** Sixteenth notes before the first full bar. */
  pickup: number
  keyFifths: number
  /** True while no choice was made, so the app's own guess is in use. */
  usingGuess: boolean
  /** Bar said "keep them" before, so the question is not asked again. */
  tempoKept: boolean
  /** What was said after the last change (empty when nothing). */
  said: string
  /** A change is waiting for Bar to say yes, because it would drop notes Bar edited. */
  pending: boolean
  onChange: (change: VideoSettings) => void
  onKeepTempo: () => void
  onReset: () => void
  onConfirm: () => void
  onCancel: () => void
}

const ASK = {
  slow: 'The notes look very short (many eighths and sixteenths). Make them twice as long?',
  fast: 'The notes look very long. Make them half as long?',
  guess: 'The note lengths are a guess. If they look too long or too short, use the buttons below.'
}

export default function SongSettings({
  bpm,
  tempoUnsure,
  beatsPerBar,
  pickup,
  keyFifths,
  usingGuess,
  tempoKept,
  said,
  pending,
  onChange,
  onKeepTempo,
  onReset,
  onConfirm,
  onCancel
}: Props) {
  const half = scaleTempo(bpm, 'half')
  const double = scaleTempo(bpm, 'double')
  const advice = tempoAdvice(bpm)
  const asks = (tempoUnsure || advice !== 'guess') && !tempoKept
  const attention = asks || pending
  const [open, setOpen] = useState(attention)
  // "Keep them" hides the question for this number of beats a minute.
  const [keptAt, setKeptAt] = useState<number | undefined>(undefined)
  const keepButton = useRef<HTMLButtonElement>(null)
  const longerButton = useRef<HTMLButtonElement>(null)
  const summary = useRef<HTMLElement>(null)
  // The control Bar used last, so focus can go back to it once a question is answered.
  const starter = useRef<HTMLElement | null>(null)
  const wasPending = useRef(false)

  // The box opens by itself when it has something to ask.
  const [wasAttention, setWasAttention] = useState(attention)
  if (attention !== wasAttention) {
    setWasAttention(attention)
    if (attention) setOpen(true)
  }

  // The question comes up where Bar is working, so focus goes to the safe answer; after the answer it goes back.
  useEffect(() => {
    if (pending) keepButton.current?.focus()
    else if (wasPending.current) {
      const back = starter.current?.isConnected ? starter.current : summary.current
      back?.focus()
    }
    wasPending.current = pending
  }, [pending])

  const asking = asks && keptAt !== bpm
  const answered = (): void => longerButton.current?.focus()
  const pickupText = pickup === 0 ? 'no pickup' : `${pickupWords(pickup).toLowerCase()} pickup`

  return (
    <section className={styles.songSettings} aria-labelledby="song-settings-title">
      <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary className={styles.settingsSummary} id="song-settings-title" ref={summary}>
          {`Song settings: quarter note ${(Math.round((60 / bpm) * 10) / 10).toString()} s, ${beatsPerBar} beats a bar, ${pickupText}, ${keyWords(keyFifths)}`}
        </summary>
        <div className={styles.settingsBody}>
          <p className={styles.note}>
            The app worked these out from the video. Change them if the notes look wrong. This changes how the notes are written, not how
            the song sounds. To practise slower, use Speed on the Play screen.
          </p>

          <p className={styles.note} role="status">
            {said}
          </p>

          {asking ? (
            <div className={styles.askBox} role="group" aria-label="Are the notes too short or too long?">
              <p className={styles.askText}>{ASK[advice]}</p>
              <div className={styles.controls}>
                {advice === 'slow' && double !== undefined ? (
                  <button
                    type="button"
                    className="button"
                    onClick={() => {
                      setKeptAt(double)
                      onChange({ bpm: double })
                      answered()
                    }}
                  >
                    Make them longer
                  </button>
                ) : null}
                {advice === 'fast' && half !== undefined ? (
                  <button
                    type="button"
                    className="button"
                    onClick={() => {
                      setKeptAt(half)
                      onChange({ bpm: half })
                      answered()
                    }}
                  >
                    Make them shorter
                  </button>
                ) : null}
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => {
                    setKeptAt(bpm)
                    onKeepTempo()
                    answered()
                  }}
                >
                  Keep them
                </button>
              </div>
            </div>
          ) : null}

          <div
            className={styles.settingsRows}
            onFocus={(event) => {
              starter.current = event.target as HTMLElement
            }}
          >
            <div className={styles.editRow} role="group" aria-label="Note lengths">
              <span className={styles.rowLabel} aria-hidden="true">
                Note lengths
              </span>
              <p className={styles.speedText}>
                {`A quarter note is ${(Math.round((60 / bpm) * 10) / 10).toString()} s (${bpm} beats a minute${tempoUnsure ? ', not sure' : ''})`}
              </p>
              <div className={styles.controls}>
                <button
                  type="button"
                  className="button button-secondary"
                  aria-disabled={half === undefined}
                  onClick={() => {
                    if (half === undefined) return
                    // Bar's own choice is an answer: the question does not come back for it.
                    setKeptAt(half)
                    onChange({ bpm: half })
                  }}
                >
                  Make notes half as long
                </button>
                <button
                  type="button"
                  className="button button-secondary"
                  ref={longerButton}
                  aria-disabled={double === undefined}
                  onClick={() => {
                    if (double === undefined) return
                    setKeptAt(double)
                    onChange({ bpm: double })
                  }}
                >
                  Make notes twice as long
                </button>
              </div>
            </div>

            <div className={styles.editRow} role="group" aria-label="Time signature">
              <span className={styles.rowLabel} aria-hidden="true">
                Bar length
              </span>
              <div className={styles.controls}>
                {([3, 4] as const).map((beats) => (
                  <button
                    key={beats}
                    type="button"
                    className={`button button-secondary ${styles.handButton}`}
                    aria-pressed={beatsPerBar === beats}
                    onClick={() => beatsPerBar !== beats && onChange({ beatsPerBar: beats })}
                  >
                    {beatsPerBar === beats ? <span aria-hidden="true" className={styles.tick}>
                        ✓
                      </span> : null}
                    {`${beats} beats (${beats}/4)`}
                  </button>
                ))}
              </div>
            </div>

            <div className={styles.editRow}>
              <label className={styles.nameField}>
                <span className={styles.fieldLabel}>Notes before bar 1 (pickup)</span>
                <select className={styles.input} value={pickup} onChange={(event) => onChange({ pickup: Number(event.target.value) })}>
                  {Array.from({ length: beatsPerBar * 4 }, (_, n) => (
                    <option key={n} value={n}>
                      {pickupWords(n)}
                    </option>
                  ))}
                </select>
              </label>
              <label className={styles.nameField}>
                <span className={styles.fieldLabel}>Key</span>
                <select className={styles.input} value={keyFifths} onChange={(event) => onChange({ keyFifths: Number(event.target.value) })}>
                  {KEY_CHOICES.map((fifths) => (
                    <option key={fifths} value={fifths}>
                      {keyWords(fifths)}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="button button-secondary"
                aria-disabled={usingGuess}
                onClick={() => !usingGuess && onReset()}
              >
                Use the app&apos;s guess
              </button>
            </div>
          </div>

          {pending ? (
            <div className={styles.warning} role="group" aria-label="Change the song settings?">
              <p className={styles.askText} role="alert">
                You changed some notes by hand. This change reads the notes again from the video, so those changes are lost. Undo brings them
                back.
              </p>
              <div className={styles.controls}>
                <button type="button" className="button button-secondary" ref={keepButton} onClick={onCancel}>
                  Keep my changes
                </button>
                <button type="button" className="button" onClick={onConfirm}>
                  Change and drop my changes
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </details>
    </section>
  )
}
