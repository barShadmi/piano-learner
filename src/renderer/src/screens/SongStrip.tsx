import { useRef, useState, type RefObject } from 'react'
import { Icon } from '../icons'
import type { PlayView } from './playState'
import styles from './Play.module.css'

const PLAY_ALONG_MEANING = 'Play along: the song keeps going and you keep up.'
const NOTHING_PLAYING = 'Nothing is playing'

// The song buttons in the middle of the toolbar: the three modes as one segmented control (a radio group: the
// mode that runs is the checked one), then Pause and Restart song as icon buttons with names.
// The arrow keys only move the focus between the modes; Space or Enter starts the one that has it, because a mode starts a run.
export default function SongStrip({
  view,
  onListen,
  onWatch,
  onLearn,
  onPause,
  onRestart,
  learnButtonRef,
  playAlongButtonRef
}: {
  view: PlayView
  onListen: () => void
  onWatch: () => void
  onLearn: () => void
  onPause: () => void
  onRestart: () => void
  /** The two mode buttons, so a next-step button can move the focus to the one it started. */
  learnButtonRef?: RefObject<HTMLButtonElement | null>
  playAlongButtonRef?: RefObject<HTMLButtonElement | null>
}) {
  const group = useRef<HTMLDivElement>(null)
  // The mode that last had the focus: the one Tab stop of the group (arrow keys move the focus, Tab leaves the group).
  const [focused, setFocused] = useState<string | undefined>(undefined)
  const modes = [
    { label: 'Listen', checked: view.listenPressed, describedBy: 'play-hint-listen', onClick: onListen, ref: undefined, title: undefined },
    { label: 'Play along', checked: view.watchPressed, describedBy: 'play-hint-play-along', onClick: onWatch, ref: playAlongButtonRef, title: PLAY_ALONG_MEANING },
    { label: 'Learn', checked: view.learnPressed, describedBy: 'play-hint-learn', onClick: onLearn, ref: learnButtonRef, title: undefined }
  ]
  const tabStop = focused ?? modes.find((mode) => mode.checked)?.label ?? modes[0].label
  const moveFocus = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (step === 0) return
    const radios = [...(group.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]') ?? [])]
    const at = radios.indexOf(document.activeElement as HTMLButtonElement)
    if (at < 0) return
    e.preventDefault()
    radios[(at + step + radios.length) % radios.length]?.focus()
  }
  return (
    <div className={styles.songStrip}>
      <div role="radiogroup" aria-label="Mode" className={styles.segmented} ref={group} onKeyDown={moveFocus}>
        {modes.map((mode) => (
          <button
            key={mode.label}
            ref={mode.ref}
            type="button"
            role="radio"
            aria-checked={mode.checked}
            aria-describedby={mode.describedBy}
            tabIndex={mode.label === tabStop ? 0 : -1}
            onFocus={() => setFocused(mode.label)}
            title={mode.title}
            className={mode.checked ? `${styles.segment} ${styles.segmentOn}` : styles.segment}
            onClick={mode.onClick}
          >
            {mode.label}
          </button>
        ))}
      </div>
      <button
        type="button"
        aria-label="Pause"
        className={styles.iconButton}
        aria-disabled={view.pauseDisabled}
        title={view.pauseDisabled ? NOTHING_PLAYING : 'Pause'}
        aria-description={view.pauseDisabled ? NOTHING_PLAYING : undefined}
        onClick={onPause}
      >
        <Icon name="pause" size={20} />
      </button>
      <button type="button" aria-label="Restart song" title="Restart song" className={styles.iconButton} onClick={onRestart}>
        <Icon name="restart" size={20} />
      </button>
    </div>
  )
}
