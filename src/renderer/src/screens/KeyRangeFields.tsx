// The size of the keyboard (the usual sizes, or the lowest and highest key typed in) and its check text.
import page from '../styles/page.module.css'
import styles from './VideoCalibrate.module.css'
import { KEY_PRESETS } from './videoCalibration'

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

const HELP =
  'Most videos show all 88 keys. If the keyboard is cut off, type the lowest and highest key you can see, like C2 and C7.'

export default function KeyRangeFields({ firstText, lastText, first, last, rangeOk, onFirst, onLast, onPreset }: Props) {
  const describedBy = rangeOk ? undefined : PROBLEM_ID
  return (
    <>
      <fieldset className={styles.group}>
        <legend className={styles.legend}>How many keys does the video show?</legend>
        <div className={`${page.segmented} ${styles.presets}`}>
          {KEY_PRESETS.map((preset) => {
            const chosen = first === preset.first && last === preset.last
            return (
              <label key={preset.keys} className={`${page.segment} ${chosen ? page.segmentOn : ''} ${styles.choice}`} htmlFor={`keys-${preset.keys}`}>
                <input
                  id={`keys-${preset.keys}`}
                  type="radio"
                  name="keys"
                  checked={chosen}
                  onChange={() => onPreset(preset.first, preset.last)}
                />
                {preset.keys} keys
              </label>
            )
          })}
        </div>
        {rangeOk ? null : (
          <p className={styles.problem} id={PROBLEM_ID}>
            {BAD_RANGE}
          </p>
        )}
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
          <details className={styles.details}>
            <summary className={styles.summary}>How to choose the keys</summary>
            <p className={styles.help}>{HELP}</p>
          </details>
        </div>
      </fieldset>
      <p className={styles.hint}>
        Check: each C label should sit on the white key just left of a pair of black keys, and the thin lines should match the key edges. If they drift apart, choose another number of keys or move the box.
      </p>
      {first !== undefined && last !== undefined && rangeOk ? <p className={styles.hint}>That is {last - first + 1} keys.</p> : null}
    </>
  )
}
