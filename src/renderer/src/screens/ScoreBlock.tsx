import { bestText, nextStepText, scoreParts, type RunScore } from '../../../shared/score'
import type { HandChoice } from '../../../shared/hands'
import styles from './Play.module.css'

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

// The reward after a finished run in the Falling notes layout: a card over the empty lanes (pointer-events none, takes
// no room). It is a picture of the result only (aria-hidden): the one status message of the finish is the hidden
// status in Play, so nothing is read twice. "New best" has a star as well as words, so colour is not the only sign.
export function ResultCard({ result }: { result: Result }) {
  const parts = scoreParts(result.score)
  return (
    <div aria-hidden="true" className={styles.resultCard} data-result-card="">
      <p className={styles.scorePercent} data-score-percent="">
        {parts.percent}
      </p>
      <div className={styles.scoreCol}>
        <p className={styles.scoreMain}>{parts.counts}</p>
        <p className={styles.scoreLine}>{parts.timing}</p>
        <p className={styles.scoreMain}>
          {result.isNew ? '★ ' : ''}
          {bestText(result.best, result.isNew, result.hands)}
        </p>
        <p className={styles.scoreNext}>{nextStepText(result.score, result.hands)}</p>
      </div>
    </div>
  )
}

// The same result in two small lines in the status row, for the Sheet and Notes + sheet layouts. Also aria-hidden.
export function ResultRow({ result }: { result: Result }) {
  const parts = scoreParts(result.score)
  return (
    <div aria-hidden="true" className={styles.resultRow} data-result-row="">
      <p className={styles.resultRowPercent} data-score-percent="">
        {parts.percent}
      </p>
      <div className={styles.resultRowText}>
        <p>
          {parts.counts} <b>{nextStepText(result.score, result.hands)}</b>
        </p>
        <p>
          {result.isNew ? '★ ' : ''}
          {bestText(result.best, result.isNew, result.hands)}
          {/* Learn's "timing is not scored" note is left out here (it is in the status message): the row is narrow. */}
          {result.score.mode === 'watch' ? <span className={styles.scoreLine}> {parts.timing}</span> : null}
        </p>
      </div>
    </div>
  )
}
