// "Song settings" of a song read from a video: speed, bar length, pickup and key. The app guessed them from the notes;
// Bar can change them, and the notes are made again from what the video showed.
import { useEffect, useRef } from 'react'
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
  /** A change is waiting for Bar to say yes, because it would drop notes Bar edited. */
  pending: boolean
  onChange: (change: VideoSettings) => void
  onKeepTempo: () => void
  onReset: () => void
  onConfirm: () => void
  onCancel: () => void
}

export default function SongSettings({
  bpm,
  tempoUnsure,
  beatsPerBar,
  pickup,
  keyFifths,
  usingGuess,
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
  const keepButton = useRef<HTMLButtonElement>(null)

  // The question comes up where Bar is working, so focus goes to the safe answer.
  useEffect(() => {
    if (pending) keepButton.current?.focus()
  }, [pending])

  return (
    <section className={styles.songSettings} aria-labelledby="song-settings-title">
      <h2 className={styles.heading} id="song-settings-title">
        Song settings
      </h2>
      <p className={styles.note}>
        The app worked these out from the video. Change them if the notes look wrong. The song sounds the same.
      </p>

      {tempoUnsure ? (
        <div className={styles.askBox} role="group" aria-label="Is the speed right?">
          <p className={styles.askText}>
            {advice === 'slow'
              ? 'This looks slow. Double speed?'
              : advice === 'fast'
                ? 'This looks fast. Half speed?'
                : 'The speed is only a guess. If the notes look too long or too short, try Half speed or Double speed.'}
          </p>
          <div className={styles.controls}>
            {advice === 'slow' && double !== undefined ? (
              <button type="button" className="button" onClick={() => onChange({ bpm: double })}>
                Double it
              </button>
            ) : null}
            {advice === 'fast' && half !== undefined ? (
              <button type="button" className="button" onClick={() => onChange({ bpm: half })}>
                Halve it
              </button>
            ) : null}
            <button type="button" className="button button-secondary" onClick={onKeepTempo}>
              Keep it
            </button>
          </div>
        </div>
      ) : null}

      <div className={styles.editRow} role="group" aria-label="Speed">
        <span className={styles.rowLabel} aria-hidden="true">
          Speed
        </span>
        <p className={styles.speedText}>
          {bpm} beats a minute{tempoUnsure ? ' (not sure)' : ''}
        </p>
        <div className={styles.controls}>
          <button
            type="button"
            className="button button-secondary"
            aria-disabled={half === undefined}
            onClick={() => half !== undefined && onChange({ bpm: half })}
          >
            Half speed
          </button>
          <button
            type="button"
            className="button button-secondary"
            aria-disabled={double === undefined}
            onClick={() => double !== undefined && onChange({ bpm: double })}
          >
            Double speed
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
              {`${beats}/4`}
            </button>
          ))}
        </div>
      </div>

      <div className={styles.editRow}>
        <label className={styles.nameField}>
          <span className={styles.fieldLabel}>Pickup</span>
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

      {pending ? (
        <div className={styles.warning} role="group" aria-label="Change the song settings?">
          <p className={styles.askText} role="alert">
            You changed some notes by hand. This change makes the notes again from the video, and your changes are dropped. Undo brings
            them back.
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
    </section>
  )
}
