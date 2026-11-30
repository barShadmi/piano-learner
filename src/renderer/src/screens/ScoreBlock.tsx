import { bestText, compactCounts, nextStepText, scoreParts, type RunScore } from '../../../shared/score'
import type { HandChoice } from '../../../shared/hands'
import styles from './Play.module.css'

type Result = { score: RunScore; best: RunScore | undefined; isNew: boolean; hands: HandChoice; streak: number }

// The running counts (or the Listen round) in the status row. After a finished run the row stays empty: the result
// is the card over the falling lanes (ResultCard) in the Falling notes layout, or the short ResultRow in the sheet layouts. aria-live off keeps the counts from being read out every half second.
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
        <p className={styles.scoreNext}>{nextStepText(result.score, result.hands, result.streak)}</p>
      </div>
    </div>
  )
}

// The same result in two short lines in the status row, for the Sheet and Notes + sheet layouts. Also aria-hidden.
// Line 1 holds the counts (with the timing for Play along) and the star for a new best; line 2 the next step. Both are
// short enough for the row at 1024 px, so nothing is clipped; the full best line is in the status message.
export function ResultRow({ result }: { result: Result }) {
  const parts = scoreParts(result.score)
  return (
    <div aria-hidden="true" className={styles.resultRow} data-result-row="">
      <p className={styles.resultRowPercent} data-score-percent="">
        {parts.percent}
      </p>
      <div className={styles.resultRowText}>
        <p>{compactCounts(result.score, result.isNew)}</p>
        <p>
          <b>{nextStepText(result.score, result.hands, result.streak)}</b>
        </p>
      </div>
    </div>
  )
}
