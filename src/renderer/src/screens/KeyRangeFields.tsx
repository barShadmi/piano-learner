// The size of the keyboard (the usual sizes, or the lowest and highest key typed in) and its check text.
import styles from './VideoCalibrate.module.css'
import { KEY_PRESETS, cLabels } from './videoCalibration'

export const BAD_RANGE = 'Type the lowest and highest key like A0 and C8. Both must be between A0 and C8, and the lowest must be lower.'
const PROBLEM_ID = 'key-range-problem'

interface Props {
  firstText: string
  lastText: string
  first: number | undefined
  last: number | undefined
  rangeOk: boolean
  onFirst: (text: string) => void
  onLast: (text: string) => void
  onPreset: (first: number, last: number) => void
}

export default function KeyRangeFields({ firstText, lastText, first, last, rangeOk, onFirst, onLast, onPreset }: Props) {
  const labels = first !== undefined && last !== undefined && rangeOk ? cLabels({ left: 0, right: 1, top: 0, bottom: 1 }, first, last) : []
  const cRange =
    labels.length === 0 ? 'none' : labels.length === 1 ? labels[0].text : `${labels[0].text} to ${labels[labels.length - 1].text}`
  const describedBy = rangeOk ? undefined : PROBLEM_ID
  return (
    <>
      <fieldset className={styles.group}>
        <legend className={styles.legend}>How many keys does the keyboard show?</legend>
        <details className={styles.details}>
          <summary className={styles.summary}>How to check the keys</summary>
          <p className={styles.hint}>
            Count the keys in the picture: a full piano has 88. Then check that the lowest and highest key below are the first
            and last key you see.
          </p>
        </details>
        <div className={styles.presets}>
          {KEY_PRESETS.map((preset) => (
            <label key={preset.keys} className={styles.choice} htmlFor={`keys-${preset.keys}`}>
              <input
                id={`keys-${preset.keys}`}
                type="radio"
                name="keys"
                checked={first === preset.first && last === preset.last}
                onChange={() => onPreset(preset.first, preset.last)}
              />
              {preset.keys} keys
            </label>
          ))}
        </div>
        <div className={styles.names}>
          {(
            [
              ['first-note', 'Lowest key', firstText, onFirst],
              ['last-note', 'Highest key', lastText, onLast]
            ] as const
          ).map(([id, label, value, onChange]) => (
            <div key={id} className={styles.nameField}>
              <label htmlFor={id}>{label}</label>
              <input
                id={id}
                className={styles.field}
                type="text"
                value={value}
                spellCheck={false}
                autoComplete="off"
                aria-invalid={!rangeOk}
                aria-describedby={describedBy}
                onChange={(event) => onChange(event.target.value)}
              />
            </div>
          ))}
        </div>
        {rangeOk ? null : (
          <p className={styles.problem} id={PROBLEM_ID} role="alert">
            {BAD_RANGE}
          </p>
        )}
      </fieldset>
      <p className={styles.hint}>
        Thin lines on the keys, C names ({cRange}) on the C keys.
        {first !== undefined && last !== undefined && rangeOk ? ` That is ${last - first + 1} keys.` : ''}
      </p>
    </>
  )
}
