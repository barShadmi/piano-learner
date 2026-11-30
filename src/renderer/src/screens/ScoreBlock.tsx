import { bestText, scoreText, type RunScore } from '../../../shared/score'
import type { HandChoice } from '../../../shared/hands'
import styles from './Play.module.css'

// With a score on the screen the status keeps to these few words, so the score lines have the room.
const SONG_FINISHED = 'Song finished.'

// One status message: the finish sentence, the score and the best are read out together, once. The running counts
// are inside it too, but aria-live off keeps them from being read out every half second.
// `line` is the running counts (or the Listen round) shown when there is no score.
export default function ScoreBlock({
  result,
  line,
  liveOff
}: {
  result: { score: RunScore; best: RunScore; isNew: boolean; hands: HandChoice } | undefined
  line: string
  liveOff: boolean
}) {
  return (
    <div role="status" className={result !== undefined ? `${styles.matchBlock} ${styles.scoreBlock}` : styles.matchBlock}>
      {result !== undefined ? <span className={styles.visuallyHidden}>{SONG_FINISHED}</span> : null}
      <p
        className={result !== undefined ? styles.scoreLine : styles.matchLine}
        aria-live={liveOff && result === undefined ? 'off' : undefined}
      >
        {result !== undefined ? scoreText(result.score) : line}
      </p>
      {result !== undefined ? <p className={styles.scoreLine}>{bestText(result.best, result.isNew, result.hands)}</p> : null}
    </div>
  )
}
