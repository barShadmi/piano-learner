// The edit panel of the selected note: pitch, length, hand and delete.
import { lengthWithBeats, nudgePitch, setHand, stepDuration, type Draft } from '../../../shared/review'
import type { Note } from '../../../shared/song'
import styles from './Review.module.css'
import { WAITING_HELP, handWord, type Namer } from './reviewHelpers'

interface Props {
  draft: Draft
  selected: Note | undefined
  name: Namer
  waiting: boolean
  noPiano: boolean
  onToggleWaiting: () => void
  onChange: (next: Draft) => void
  onSetName: (value: string) => void
  onRemove: () => void
}

export default function ReviewEditor({ draft, selected, name, waiting, noPiano, onToggleWaiting, onChange, onSetName, onRemove }: Props) {
  if (!selected) return <p className={styles.note}>Pick a note to change it. You can also use the arrow keys.</p>
  return (
    <section className={styles.editor} aria-label="Edit the selected note">
      <h2 className={styles.heading}>
        Selected note: {name(selected.pitch, selected.id)}, {lengthWithBeats(selected.duration)}, {handWord(selected.hand)}
      </h2>
      <div className={styles.editRow} role="group" aria-label="Pitch">
        <span className={styles.rowLabel} aria-hidden="true">
          Pitch
        </span>
        <div className={styles.controls}>
          <button
            type="button"
            className={`button button-secondary ${styles.playKey}`}
            aria-pressed={waiting}
            aria-disabled={noPiano && !waiting}
            aria-describedby={noPiano ? 'review-piano-note' : undefined}
            onClick={onToggleWaiting}
          >
            Play the correct key
          </button>
          <button type="button" className="button button-secondary" onClick={() => onChange(nudgePitch(draft, selected.id, 1))}>
            One key up
          </button>
          <button type="button" className="button button-secondary" onClick={() => onChange(nudgePitch(draft, selected.id, -1))}>
            One key down
          </button>
          <button type="button" className="button button-secondary" onClick={() => onChange(nudgePitch(draft, selected.id, 12))}>
            Octave up (8 white keys)
          </button>
          <button type="button" className="button button-secondary" onClick={() => onChange(nudgePitch(draft, selected.id, -12))}>
            Octave down (8 white keys)
          </button>
          <label className={styles.nameField}>
            <span className={styles.fieldLabel}>Type a note name, then press Enter</span>
            <input
              key={`${selected.id}:${selected.pitch}`}
              className={styles.input}
              defaultValue={name(selected.pitch, selected.id)}
              spellCheck={false}
              autoComplete="off"
              onKeyDown={(event) => {
                if (event.key === 'Enter') onSetName(event.currentTarget.value)
              }}
            />
          </label>
        </div>
      </div>
      {noPiano ? (
        <p className={styles.note} id="review-piano-note" data-piano-note="">
          Connect your piano and turn it on to use this.
        </p>
      ) : null}
      <p className={waiting ? styles.waiting : styles.waitingOff} role="status" aria-live="polite" data-waiting="">
        {waiting ? <span aria-hidden="true">● </span> : null}
        {waiting ? WAITING_HELP : ''}
      </p>
      <div className={styles.editRow} role="group" aria-label="Length">
        <span className={styles.rowLabel} aria-hidden="true">
          Length
        </span>
        <div className={styles.controls}>
          <button type="button" className="button button-secondary" onClick={() => onChange(stepDuration(draft, selected.id, -1))}>
            Shorter
          </button>
          <button type="button" className="button button-secondary" onClick={() => onChange(stepDuration(draft, selected.id, 1))}>
            Longer
          </button>
        </div>
      </div>
      <div className={styles.editRow} role="group" aria-label="Hand">
        <span className={styles.rowLabel} aria-hidden="true">
          Hand
        </span>
        <div className={styles.controls}>
          {(['right', 'left'] as const).map((hand) => (
            <button
              key={hand}
              type="button"
              className={`button button-secondary ${styles.handButton}`}
              aria-pressed={selected.hand === hand}
              onClick={() => {
                if (selected.hand !== hand) onChange(setHand(draft, selected.id, hand))
              }}
            >
              {hand === 'right' ? 'Right hand' : 'Left hand'}
            </button>
          ))}
        </div>
      </div>
      <div className={styles.editRow} role="group" aria-label="Delete">
        <button type="button" className={`button button-secondary ${styles.deleteButton}`} onClick={onRemove}>
          Delete note
        </button>
      </div>
    </section>
  )
}
