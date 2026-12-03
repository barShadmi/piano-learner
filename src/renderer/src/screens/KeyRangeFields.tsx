// The size of the keyboard (the usual sizes, or the lowest and highest key typed in) and its check text.
import { useState } from 'react'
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

const CLOSED_BOX =
  'Most videos show all 88 keys. If the keyboard is cut off, type the lowest and highest key you can see, like C2 and C7.'
const CHECK =
  'Check: each C label should sit on the white key just left of a pair of black keys, and the thin lines should match the key edges. If they drift apart, choose another number of keys or move the box.'

export default function KeyRangeFields({ firstText, lastText, first, last, rangeOk, onFirst, onLast, onPreset }: Props) {
  // The typed fields stay closed for a usual size, and open by themselves for any other range.
  const usual = KEY_PRESETS.some((preset) => first === preset.first && last === preset.last)
  const [open, setOpen] = useState(!usual)
  if (!usual && !open) setOpen(true)
  const labels = first !== undefined && last !== undefined && rangeOk ? cLabels({ left: 0, right: 1, top: 0, bottom: 1 }, first, last) : []
  const cRange =
    labels.length === 0 ? 'none' : labels.length === 1 ? labels[0].text : `${labels[0].text} to ${labels[labels.length - 1].text}`
  const describedBy = rangeOk ? undefined : PROBLEM_ID
  return (
    <>
      <fieldset className={styles.group}>
        <legend className={styles.legend}>How many keys does the video show?</legend>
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
        <details className={styles.details} open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
          <summary className={styles.summary}>{CLOSED_BOX}</summary>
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
        </details>
        {rangeOk ? null : (
          <p className={styles.problem} id={PROBLEM_ID}>
            {BAD_RANGE}
          </p>
        )}
      </fieldset>
      <p className={styles.hint}>{CHECK}</p>
      <p className={styles.hint}>
        C names ({cRange}) are on the C keys.
        {first !== undefined && last !== undefined && rangeOk ? ` That is ${last - first + 1} keys.` : ''}
      </p>
    </>
  )
}
