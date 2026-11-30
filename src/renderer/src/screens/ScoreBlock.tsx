import { bestText, nextStepText, scoreParts, type RunScore } from '../../../shared/score'
import type { HandChoice } from '../../../shared/hands'
import styles from './Play.module.css'

const SONG_FINISHED = 'Song finished.'

type Result = { score: RunScore; best: RunScore; isNew: boolean; hands: HandChoice }

// The running counts (or the Listen round) in the status row. After a finished run the row stays empty: the result
// is the card over the falling lanes (ResultCard). aria-live off keeps the counts from being read out every half second.
export default function ScoreBlock({ line, liveOff, hidden }: { line: string; liveOff: boolean; hidden: boolean }) {
  if (hidden) return null
  return (
    <div role="status" className={styles.matchBlock}>
      <p className={styles.matchLine} aria-live={liveOff ? 'off' : undefined}>
        {line}
      </p>
    </div>
  )
}

// The reward after a finished run, as a card over the empty lanes (pointer-events none, takes no room). It is the one
// status message of the finish: the finish sentence, the score, the best and the next step are read out together, once.
// "New best" has a star as well as words, so colour is not the only sign.
export function ResultCard({ result, where }: { result: Result; where: 'lanes' | 'top' }) {
  const parts = scoreParts(result.score)
  return (
    <div role="status" className={where === 'lanes' ? styles.resultCard : `${styles.resultCard} ${styles.resultTop}`}>
      <span className={styles.visuallyHidden}>{SONG_FINISHED}</span>
      <p className={styles.scorePercent} data-score-percent="">
        {parts.percent}
      </p>
      <div className={styles.scoreCol}>
        <p className={styles.scoreMain}>{parts.counts}</p>
        <p className={styles.scoreLine}>{parts.timing}</p>
        <p className={styles.scoreMain}>
          {result.isNew ? (
            <span aria-hidden="true" className={styles.scoreStar}>
              ★{' '}
            </span>
          ) : null}
          {bestText(result.best, result.isNew, result.hands)}
        </p>
        <p className={styles.scoreNext}>{nextStepText(result.score, result.hands)}</p>
      </div>
    </div>
  )
}
