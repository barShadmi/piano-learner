import { bestText, cleanLine, compactCounts, nextStep, scoreParts, type RunResult, type StepAction } from '../../../shared/score'
import { loopBarsLabel, slipText } from '../../../shared/slips'
import styles from './Play.module.css'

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

// What the card and the row both show, worked out once per render: the score parts, the next-step sentence, the button
// that applies it (only when the screen can apply it) and the "Clean run." line (empty when the sentence says it).
function resultView(result: RunResult, onStep: ((action: StepAction) => void) | undefined) {
  const step = nextStep(result)
  return { parts: scoreParts(result.score), next: step.text, action: onStep === undefined ? undefined : step.action, clean: cleanLine(result, step) }
}

// The reward after a finished run in the Falling notes layout: a card over the empty lanes (pointer-events none, takes
// no room). It is a picture of the result only (aria-hidden): the one status message of the finish is the hidden
// status in Play, so nothing is read twice. "New best" has a star as well as words, so colour is not the only sign.
export function ResultCard({ result, onLoopBars, onStep }: { result: RunResult; onLoopBars?: () => void; onStep?: (action: StepAction) => void }) {
  // A next step that can be applied is also a button beside "Loop these bars"; its sentence stays visible above it.
  // The buttons sit inside the card under the text; the overlay fades card and buttons in together.
  const { parts, next, action, clean } = resultView(result, onStep)
  return (
    <div className={styles.resultOverlay} data-result-overlay="">
      <div className={styles.resultCard} data-result-box="">
        <div aria-hidden="true" className={styles.resultBody} data-result-card="">
          <div className={styles.figures}>
            {parts.figures.map((figure, i) => (
              <p key={figure.caption} className={styles.figure} data-figure="">
                <span className={styles.figureValue} data-score-percent={i === 0 ? '' : undefined}>
                  {figure.value}
                </span>
                <span className={styles.figureCaption}>{figure.caption}</span>
              </p>
            ))}
          </div>
          <div className={styles.scoreCol}>
            <p className={styles.scoreMain}>{parts.counts}</p>
            {clean !== '' || result.slips !== undefined ? (
              <p className={styles.scoreMain}>{[clean, result.slips === undefined ? '' : slipText(result.slips)].filter((bit) => bit !== '').join(' ')}</p>
            ) : null}
            <p className={styles.scoreLine}>{parts.timing}</p>
            <p className={styles.scoreMain}>
              {result.isNew ? '★ ' : ''}
              {bestText(result.best, result.isNew, result.hands, result.score.mode)}
            </p>
            <p className={styles.scoreNext}>{next}</p>
          </div>
        </div>
        <ResultButtons result={result} action={action} onLoopBars={onLoopBars} onStep={onStep} />
      </div>
    </div>
  )
}

// The same result in two short lines in the status row, for the Sheet and Notes + sheet layouts. The text is aria-hidden.
// Line 1 holds the counts (with the timing for Play along) and the star for a new best; line 2 says Clean run, the bars
// with the most slips and the next step. Each line stays on one row (cut with an ellipsis when long); the full text is in
// the status message. The button is outside the hidden part so the keyboard and screen readers reach it.
export function ResultRow({ result, onLoopBars, onStep }: { result: RunResult; onLoopBars?: () => void; onStep?: (action: StepAction) => void }) {
  const { parts, next, action, clean } = resultView(result, onStep)
  return (
    <div className={styles.resultRow}>
      <div aria-hidden="true" className={styles.resultRowBody} data-result-row="">
        <p className={styles.resultRowFigure} data-figure="">
          <span className={styles.resultRowPercent} data-score-percent="">
            {parts.percent}
          </span>
          {parts.label !== '' ? <span className={styles.resultRowCaption}>{parts.label}</span> : null}
        </p>
        <div className={styles.resultRowText}>
          <p>
            {compactCounts(result.score, result.isNew)}
          </p>
          <p>
            {clean !== '' ? `${clean} ` : ''}
            {result.slips !== undefined ? `${slipText(result.slips, true)} ` : ''}
            <b>{next}</b>
          </p>
        </div>
      </div>
      <ResultButtons result={result} action={action} onLoopBars={onLoopBars} onStep={onStep} />
    </div>
  )
}

// The buttons after a finished run: "Loop these bars" and the next step. Outside the aria-hidden picture, so the keyboard reaches them.
function ResultButtons({ result, action, onLoopBars, onStep }: { result: RunResult; action: StepAction | undefined; onLoopBars?: () => void; onStep?: (action: StepAction) => void }) {
  if (!onLoopBars && action === undefined) return null
  return (
    <div className={styles.resultButtons}>
      {onLoopBars ? (
        <button type="button" className={`button button-secondary ${styles.loopBars}`} onClick={onLoopBars}>
          {result.slips === undefined ? 'Loop these bars' : loopBarsLabel(result.slips)}
        </button>
      ) : null}
      {action !== undefined && onStep ? (
        <button type="button" className={`button button-secondary ${styles.loopBars}`} data-next-step="" onClick={() => onStep(action)}>
          {action.label}
        </button>
      ) : null}
    </div>
  )
}
