import { useId } from 'react'
import styles from './Shell.module.css'
import type { ThemePreference } from './theme'
import { usePreference } from './useAppearance'

const OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' }
]

// The window's appearance as a segmented control of three real radio buttons. Each control has its own radio name,
// so two of them on one page (the sidebar and Sound & Delay) do not share a choice.
export default function AppearanceControl() {
  const name = useId()
  const [preference, set] = usePreference()

  return (
    <div role="radiogroup" aria-label="Appearance" className={styles.appearanceGroup}>
      {OPTIONS.map((option) => {
        const chosen = option.value === preference
        return (
          <label key={option.value} className={chosen ? `${styles.segment} ${styles.segmentChosen}` : styles.segment}>
            <input
              type="radio"
              className={styles.segmentInput}
              name={name}
              value={option.value}
              checked={chosen}
              onChange={() => set(option.value)}
            />
            {option.label}
          </label>
        )
      })}
    </div>
  )
}
