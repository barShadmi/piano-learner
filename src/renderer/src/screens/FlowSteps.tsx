import a11y from '../styles/a11y.module.css'
import styles from './flow.module.css'

type Step = { id: string; word: string }

// The steps of the two ways a song gets into the library. Every one of them ends at the review screen.
const FLOWS = {
  scan: [
    { id: 'pages', word: 'Pages' },
    { id: 'clean', word: 'Clean up' },
    { id: 'lines', word: 'Lines' },
    { id: 'read', word: 'Read' },
    { id: 'review', word: 'Check' }
  ],
  video: [
    { id: 'video', word: 'Video' },
    { id: 'mark', word: 'Keys' },
    { id: 'read', word: 'Read' },
    { id: 'review', word: 'Check' }
  ]
} as const satisfies Record<string, readonly Step[]>

export type Flow = keyof typeof FLOWS

interface Props {
  flow: Flow
  /** The id of the step the screen is: 'pages', 'clean', 'lines', 'read' or 'review' (scan); 'video', 'mark', 'read' or 'review' (video). */
  current: string
  /** True hides the chips in a short window, for the screen that needs every pixel of height. */
  hideShort?: boolean
}

// Where Bar is in the way in, as chips with words: a number, or a tick once the step is done, and the step's name.
// The current one is ink and bold and says so to a screen reader; the done ones carry a tick and the word "done".
export default function FlowSteps({ flow, current, hideShort }: Props) {
  const steps: readonly Step[] = FLOWS[flow]
  const at = steps.findIndex((step) => step.id === current)
  return (
    <ol className={hideShort ? `${styles.steps} ${styles.hideShort}` : styles.steps} aria-label="Steps">
      {steps.map((step, index) => {
        const done = index < at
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
  )
}
