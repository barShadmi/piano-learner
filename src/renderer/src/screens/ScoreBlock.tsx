import { bestText, cleanLine, compactCounts, nextStepText, scoreParts, type RunScore } from '../../../shared/score'
import { slipText, type SlipBars } from '../../../shared/slips'
import type { HandChoice } from '../../../shared/hands'
import styles from './Play.module.css'

type Result = {
  score: RunScore
  best: RunScore | undefined
  isNew: boolean
  hands: HandChoice
  streak: number
  otherHandDone: boolean
  slips: SlipBars | undefined
}

// The running counts (or the Listen round) in the status row. After a finished run the row stays empty: the result
// is the card over the falling lanes (ResultCard) in the Falling notes layout, or the short ResultRow in the sheet layouts. The counts are plain text outside every live region, so they are never read out every half second; the finish status says the result once.
export default function ScoreBlock({ line, hidden }: { line: string; hidden: boolean }) {
  if (hidden) return null
  return (
    <div className={styles.matchBlock}>
      <p className={styles.matchLine} data-match-line="">
        {line}
      </p>
    </div>
  )
}

// The reward after a finished run in the Falling notes layout: a card over the empty lanes (pointer-events none, takes
// no room). It is a picture of the result only (aria-hidden): the one status message of the finish is the hidden
// status in Play, so nothing is read twice. "New best" has a star as well as words, so colour is not the only sign.
export function ResultCard({ result, onLoopBars }: { result: Result; onLoopBars?: () => void }) {
  const parts = scoreParts(result.score)
  const next = nextStepText(result.score, result.hands, result.streak, result.otherHandDone)
  const clean = cleanLine(result.score, next)
  return (
    <div className={styles.resultOverlay}>
      <div aria-hidden="true" className={styles.resultCard} data-result-card="">
        <p className={styles.scorePercent} data-score-percent="">
          {parts.percent}
        </p>
        <div className={styles.scoreCol}>
          {parts.label !== '' ? <p className={styles.scoreLine}>{parts.label}</p> : null}
          <p className={styles.scoreMain}>{parts.counts}</p>
          {clean !== '' || result.slips !== undefined ? (
            <p className={styles.scoreMain}>{[clean, result.slips === undefined ? '' : slipText(result.slips)].filter((bit) => bit !== '').join(' ')}</p>
          ) : null}
          <p className={styles.scoreLine}>{parts.timing}</p>
          <p className={styles.scoreMain}>
            {result.isNew ? '★ ' : ''}
            {bestText(result.best, result.isNew, result.hands)}
          </p>
          <p className={styles.scoreNext}>{next}</p>
        </div>
      </div>
      {onLoopBars ? (
        <button type="button" className={`button button-secondary ${styles.loopBars}`} onClick={onLoopBars}>
          Loop these bars
        </button>
      ) : null}
    </div>
  )
}

// The same result in two short lines in the status row, for the Sheet and Notes + sheet layouts. The text is aria-hidden.
// Line 1 holds the counts (with the timing for Play along) and the star for a new best; line 2 says Clean run, the bars
// with the most slips and the next step. Each line stays on one row (cut with an ellipsis when long); the full text is in
// the status message. The button is outside the hidden part so the keyboard and screen readers reach it.
export function ResultRow({ result, onLoopBars }: { result: Result; onLoopBars?: () => void }) {
  const parts = scoreParts(result.score)
  const next = nextStepText(result.score, result.hands, result.streak, result.otherHandDone)
  const clean = cleanLine(result.score, next)
  return (
    <div className={styles.resultRow}>
      <div aria-hidden="true" className={styles.resultRowBody} data-result-row="">
        <p className={styles.resultRowPercent} data-score-percent="">
          {parts.percent}
        </p>
        <div className={styles.resultRowText}>
          <p>
            {parts.label !== '' ? `${parts.label}. ` : ''}
            {compactCounts(result.score, result.isNew)}
          </p>
          <p>
            {clean !== '' ? `${clean} ` : ''}
            {result.slips !== undefined ? `${slipText(result.slips)} ` : ''}
            <b>{next}</b>
          </p>
        </div>
      </div>
      {onLoopBars ? (
        <button type="button" className={`button button-secondary ${styles.loopBars}`} onClick={onLoopBars}>
          Loop these bars
        </button>
      ) : null}
    </div>
  )
}
