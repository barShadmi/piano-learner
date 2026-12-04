import type { ReactNode, RefObject } from 'react'
import type { PlayView } from './playState'
import styles from './Play.module.css'

// A dot at the left edge of the button that is on. It sits in the padding, so the word stays centred and the
// buttons never move. The pressed state is also in aria-pressed.
function Dot({ on }: { on: boolean }) {
  return on ? (
    <span aria-hidden="true" className={styles.dot}>
      ●
    </span>
  ) : null
}

const PLAY_ALONG_MEANING = 'Play along: you play the song yourself.'
const NOTHING_PLAYING = 'Nothing is playing'

// The row of song buttons: the three modes, Pause and Restart song.
export default function SongStrip({
  view,
  onListen,
  onWatch,
  onLearn,
  onPause,
  onRestart,
  learnButtonRef,
  playAlongButtonRef,
  children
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
  /** Shown after the buttons, at the right end of the row (the Hands switch). */
  children?: ReactNode
}) {
  return (
    <div className={styles.songStrip}>
      <button
        type="button"
        className={view.listenClass}
        aria-pressed={view.listenPressed}
        aria-describedby="play-hint-listen"
        onClick={onListen}
      >
        <Dot on={view.listenPressed} />
        Listen
      </button>
      <button
        ref={playAlongButtonRef}
        type="button"
        className={view.watchClass}
        aria-pressed={view.watchPressed}
        aria-describedby="play-hint-play-along"
        title={PLAY_ALONG_MEANING}
        onClick={onWatch}
      >
        <Dot on={view.watchPressed} />
        Play along
      </button>
      <button
        ref={learnButtonRef}
        type="button"
        className={view.learnClass}
        aria-pressed={view.learnPressed}
        aria-describedby="play-hint-learn"
        onClick={onLearn}
      >
        <Dot on={view.learnPressed} />
        Learn
      </button>
      <button
        type="button"
        className="button button-secondary"
        aria-disabled={view.pauseDisabled}
        title={view.pauseDisabled ? NOTHING_PLAYING : undefined}
        aria-description={view.pauseDisabled ? NOTHING_PLAYING : undefined}
        onClick={onPause}
      >
        Pause
      </button>
      <button type="button" className="button button-secondary" onClick={onRestart}>
        Restart song
      </button>
      {children}
    </div>
  )
}
