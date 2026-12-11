import a11y from '../styles/a11y.module.css'
import styles from './flow.module.css'
import { FLOWS, type Flow, type Step } from './flowStepList'

export type { Flow }
/** The id of a step of one flow, so a screen cannot name a step its flow does not have. */
export type StepId<F extends Flow> = (typeof FLOWS)[F][number]['id']

type Props = {
  [F in Flow]: {
    flow: F
    /** The step the screen is. */
    current: StepId<F>
    /** True for an empty or error screen: nothing before this step was done, so no earlier step gets a tick. */
    empty?: boolean
    /** True hides the chips in a short window and shows "Step 2 of 4: Mark the keys" in one line instead, for the screen that needs every pixel of height. */
    hideShort?: boolean
  }
}[Flow]

// Where Bar is in the way in, as chips with words: a number, or a tick once the step is done, and the step's name.
// The current one is ink and bold and says so to a screen reader; the done ones carry a tick and the word "done".
export default function FlowSteps({ flow, current, empty, hideShort }: Props) {
  const steps: readonly Step[] = FLOWS[flow]
  const at = steps.findIndex((step) => step.id === current)
  return (
    <>
      <ol className={hideShort ? `${styles.steps} ${styles.hideShort}` : styles.steps} aria-label="Steps">
        {steps.map((step, index) => {
          const done = !empty && index < at
          return (
            <li key={step.id} className={styles.step} aria-current={index === at ? 'step' : undefined}>
              {done ? (
                <span className={styles.stepMark} aria-hidden="true">
                  ✓
                </span>
              ) : (
                <span className={styles.stepMark}>{index + 1}</span>
              )}
              <span>{step.word}</span>
              {done ? <span className={a11y.visuallyHidden}>, done</span> : null}
            </li>
          )
        })}
      </ol>
      {hideShort ? (
        <p className={styles.stepLine} data-step-line="">
          Step {at + 1} of {steps.length}: {steps[at].word}
        </p>
      ) : null}
    </>
  )
}
