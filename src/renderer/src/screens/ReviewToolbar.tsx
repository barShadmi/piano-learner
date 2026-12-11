// The top of the review: the line buttons, Listen and Stop, the notes to check, Undo and Redo.
import { canRedo, canUndo, type Draft, type History } from '../../../shared/review'
import styles from './Review.module.css'
import type { Scope } from './reviewHelpers'

interface Props {
  history: History<Draft>
  lineIndex: number
  /** How many notes to check in a line. */
  badge: (lineIndex: number) => number
  problems: number
  listening: string | undefined
  onLine: (index: number) => void
  onListen: (scope: Scope) => void
  onStop: () => void
  onJump: (direction: 1 | -1) => void
  onUndo: () => void
  onRedo: () => void
}

export default function ReviewToolbar({ history, lineIndex, badge, problems, listening, onLine, onListen, onStop, onJump, onUndo, onRedo }: Props) {
  return (
    <div className={styles.toolbar}>
      <nav className={styles.strip} aria-label="Lines">
        {history.present.lines.map((_, i) => {
          const count = badge(i)
          return (
            <button
              key={i}
              type="button"
              className={`button button-secondary ${styles.lineButton}`}
              aria-current={i === lineIndex ? 'true' : undefined}
              onClick={() => onLine(i)}
            >
              {`Line ${i + 1}`}
              {count > 0 ? (
                <>
                  {' · '}
                  <span className={styles.badge}>{`${count} to check`}</span>
                </>
              ) : null}
            </button>
          )
        })}
      </nav>
      <div className={styles.controls}>
        <div className={styles.controlGroup} role="group" aria-label="Listen">
          <button type="button" className="button button-secondary" aria-pressed={listening === 'line'} onClick={() => onListen('line')}>
            Listen to this line
          </button>
          <button type="button" className="button button-secondary" aria-pressed={listening === 'song'} onClick={() => onListen('song')}>
            Listen to the whole song
          </button>
          <button type="button" className="button button-secondary" aria-disabled={!listening} onClick={onStop}>
            Stop
          </button>
        </div>
        <div className={styles.controlGroup} role="group" aria-label="Check the notes">
          <p className={styles.progress}>Notes to check: {problems}</p>
          <button type="button" className="button button-secondary" aria-disabled={problems === 0} onClick={() => onJump(-1)}>
            Previous note to check
          </button>
          <button type="button" className="button button-secondary" aria-disabled={problems === 0} onClick={() => onJump(1)}>
            Next note to check
          </button>
        </div>
        <div className={styles.controlGroup} role="group" aria-label="Undo">
          <button type="button" className="button button-secondary" aria-disabled={!canUndo(history)} onClick={onUndo}>
            Undo
          </button>
          <button type="button" className="button button-secondary" aria-disabled={!canRedo(history)} onClick={onRedo}>
            Redo
          </button>
        </div>
      </div>
    </div>
  )
}
