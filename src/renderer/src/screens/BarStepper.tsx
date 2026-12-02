import styles from './Play.module.css'
import { isStepperKey, stepperKeyTarget } from './stepperKeys'

// A bar stepper: minus, "Bar 5" and plus. The buttons are 44 px and keyboard operable: the arrow keys step, Home and End jump
// to the first and last bar. At an end a button does nothing and says so with aria-disabled (it stays focusable).
// Used by the Loop panel (From bar, To bar) and the Fingers panel (the bar chooser).
export default function BarStepper({
  value,
  last,
  onSet,
  previousLabel,
  nextLabel
}: {
  value: number
  last: number
  onSet: (bar: number) => void
  /** The spoken names of the two buttons. */
  previousLabel: string
  nextLabel: string
}) {
  const canBack = value > 1
  const canForward = value < last
  return (
    <div
      className={styles.loopStepper}
      onKeyDown={(e) => {
        const target = stepperKeyTarget(e.key, value, last)
        if (isStepperKey(e.key)) e.preventDefault()
        if (target !== undefined) onSet(target)
      }}
    >
      <button
        type="button"
        className={`button button-secondary ${styles.loopStep}`}
        aria-label={previousLabel}
        aria-disabled={!canBack}
        onClick={() => canBack && onSet(value - 1)}
      >
        −
      </button>
      <span className={styles.loopValue}>Bar {value}</span>
      <button
        type="button"
        className={`button button-secondary ${styles.loopStep}`}
        aria-label={nextLabel}
        aria-disabled={!canForward}
        onClick={() => canForward && onSet(value + 1)}
      >
        +
      </button>
    </div>
  )
}
