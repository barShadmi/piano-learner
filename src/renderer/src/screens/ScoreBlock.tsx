import { bestText, cleanLine, firstTryOf, nextStep, rowLine, scoreParts, starsFor, type RunResult, type RunScore, type ScoreMode, type StepAction } from '../../../shared/score'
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
  const clean = cleanLine(result, step)
  return { parts: scoreParts(result.score), next: step.text, short: step.short, action: onStep === undefined ? undefined : step.action, clean, isClean: clean !== '' || step.saysClean }
}

/** The counts of a run as label and value pairs, in the order the card shows them (the same numbers as scoreParts().counts and .timing). */
function statPairs(score: RunScore): Array<[string, string]> {
  const firstTry = firstTryOf(score)
  if (score.mode === 'learn') return [['First-try notes', `${firstTry} of ${score.total}`], ['Wrong keys', String(score.wrong)]]
  return [
    ['Notes right', `${score.hit} of ${score.total}`],
    ['On time', score.hit === 0 ? 'none played' : `${score.onTime} of ${score.hit} (${score.timingPercent ?? 0}%)`],
    ...(score.hit === 0 ? [] : ([['Early or late', `${score.early} early, ${score.late} late`]] as Array<[string, string]>)),
    ['Wrong keys', String(score.wrong)]
  ]
}

// A five-point star outline (the same shape as the star in the New best badge). Filled when earned, outlined for the rest.
const STAR_PATH = 'M12 3.5l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.8 6.8 19.5l1-5.8-4.2-4.1 5.8-.8z'

/**
 * The stars of a finished run: three star shapes, filled for the ones earned and outlined for the rest, and the words
 * "2 of 3 stars" beside them. The shapes are hidden from screen readers; the words are real text. Zero stars shows nothing.
 * In the compact status row only the shapes are drawn: the words stay real text but are visually hidden, so the line keeps its room.
 */
export function Stars({ count, compact = false }: { count: 0 | 1 | 2 | 3; compact?: boolean }) {
  if (count === 0) return null
  return (
    <p className={styles.stars} data-stars="">
      <span aria-hidden="true" className={styles.starGlyphs} data-star-glyphs="">
        {[1, 2, 3].map((n) => {
          const earned = n <= count
          return (
            <svg key={n} className={styles.star} data-star={earned ? 'filled' : 'outline'} viewBox="0 0 24 24" focusable="false">
              <path d={STAR_PATH} fill={earned ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
            </svg>
          )
        })}
      </span>
      <span data-stars-words="" className={compact ? styles.visuallyHidden : undefined}>
        {`${count} of 3 stars`}
      </span>
    </p>
  )
}

/** The percent in a figure's value ("88%") as 0..100. */
function ringPercent(value: string): number {
  return Math.max(0, Math.min(100, parseInt(value, 10) || 0))
}

// The reward after a finished run in the Falling notes layout: a rounded card over the empty lanes (pointer-events none, takes
// no room). From the top: a "New best" badge (a star and words), the title, the song line, then a ring with the percent beside
// the counts, a hint strip with the next step, and the buttons. The figures and the text are aria-hidden pictures; the buttons
// are real controls. The one status message of the finish is in Play, so nothing is read twice.
export function ResultCard({
  result,
  songTitle,
  onLoopBars,
  onStep,
  onPlayAgain,
  replayId
}: {
  result: RunResult
  songTitle: string
  onLoopBars?: () => void
  onStep?: (action: StepAction) => void
  onPlayAgain?: (mode: ScoreMode) => void
  replayId?: number
}) {
  // A next step that can be applied is also a button beside the loop button; its sentence stays visible above it.
  // The buttons sit inside the card in the text column, under the next-step text, so their left edge is the text's; the overlay fades card and buttons in together.
  const { parts, next, action, clean, isClean } = resultView(result, onStep)
  const { score } = result
  const sub = [songTitle, score.mode === 'learn' ? 'Learn' : 'Play along', `${score.tempoPercent}% speed`, result.hands === 'both' ? '' : `${result.hands} hand only`]
    .filter((bit) => bit !== '')
    .join(' · ')
  return (
    <div className={styles.resultOverlay} data-result-overlay="">
      <div className={styles.resultCard} data-result-box="">
        <div className={styles.resultBody} data-result-card="">
          <div className={styles.resultHead}>
            {result.isNew ? (
              <p aria-hidden="true" className={styles.badge} data-badge="">
                ★ New best
              </p>
            ) : null}
            {/* The title and the stars share one line, so the stars add no height to the card. */}
            <div className={styles.titleRow}>
              <p aria-hidden="true" className={styles.resultTitle} data-result-title="">
                {isClean ? 'Clean run' : 'Run finished'}
              </p>
              <Stars count={starsFor(score)} />
            </div>
            <p aria-hidden="true" className={styles.resultSub} data-result-sub="">
              {sub}
            </p>
          </div>
          <div className={styles.figureCol} data-figure-col="">
            <div aria-hidden="true" className={styles.figures}>
              {parts.figures.map((figure, i) => (
                <p key={figure.caption} className={styles.figure} data-figure="">
                  <span className={styles.ring}>
                    <svg className={styles.ringSvg} viewBox="0 0 36 36" focusable="false">
                      <circle className={styles.ringTrack} cx="18" cy="18" r="15" pathLength="100" />
                      {/* Nothing at 0%: a round line end would draw a dot. */}
                      {ringPercent(figure.value) > 0 ? (
                        <circle className={styles.ringArc} data-ring-arc="" cx="18" cy="18" r="15" pathLength="100" strokeDasharray={`${ringPercent(figure.value)} 100`} />
                      ) : null}
                    </svg>
                    <span className={styles.figureValue} data-score-percent={i === 0 ? '' : undefined}>
                      {figure.value}
                    </span>
                  </span>
                  <span className={styles.figureCaption}>{figure.caption}</span>
                </p>
              ))}
            </div>
          </div>
          <div className={styles.resultCol}>
            <div aria-hidden="true" className={styles.scoreCol} data-score-col="">
              <div className={styles.stats} data-stats="">
                <dl className={styles.pairs}>
                  {statPairs(score).map(([label, value]) => (
                    <div key={label} className={styles.pair}>
                      <dt>{label}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
                {clean !== '' || result.slips !== undefined ? (
                  <p className={styles.scoreMain}>{[clean, result.slips === undefined ? '' : slipText(result.slips)].filter((bit) => bit !== '').join(' ')}</p>
                ) : null}
              </div>
              {/* The timing note (Learn does not score timing) stays on one line; the best run may wrap. */}
              <div className={styles.captions}>
                {score.mode === 'learn' ? (
                  <p className={styles.scoreLine} data-caption="">
                    {parts.timing}
                  </p>
                ) : null}
                <p className={styles.scoreLine}>{bestText(result.best, result.isNew, result.hands, result.score.mode)}</p>
              </div>
              <p className={styles.scoreNext} data-hint-strip="">
                {next}
              </p>
            </div>
            <ResultButtons result={result} action={action} onLoopBars={onLoopBars} onStep={onStep} onPlayAgain={onPlayAgain} replayId={replayId} />
          </div>
        </div>
      </div>
    </div>
  )
}

// The same result in two short lines in the status row, for the Sheet and Notes + sheet layouts. The text is aria-hidden.
// Line 1 holds the percent and the counts (Play along: right and on time; Learn: right first time and wrong keys) and the star for a new best; line 2 is the SHORT
// next step (nextStep().short), which always fits. The whole sentence, the slips and the clean line are in the title of the
// row, the card and the status message. A line that is still too long is cut with an ellipsis; the buttons never are.
// The buttons are outside the hidden part so the keyboard and screen readers reach them.
export function ResultRow({ result, onLoopBars, onStep, replayId }: { result: RunResult; onLoopBars?: () => void; onStep?: (action: StepAction) => void; replayId?: number }) {
  const { next, short, action, clean } = resultView(result, onStep)
  const line = rowLine(result.score, result.isNew)
  // The row shows only short lines that fit; the whole text is in the title, the card and the status message.
  const whole = [
    clean,
    result.slips === undefined ? '' : slipText(result.slips),
    result.isNew ? 'New best.' : '',
    next
  ]
    .filter((bit) => bit !== '')
    .join(' ')
  return (
    <div className={styles.resultRow}>
      <Stars count={starsFor(result.score)} compact />
      <div aria-hidden="true" className={styles.resultRowBody} data-result-row="" title={whole}>
        <div className={styles.resultRowText}>
          <p data-row-line="">
            {line.star}
            <b className={styles.resultRowPercentInline} data-score-percent="">
              {line.percent}
            </b>
            {line.text}
          </p>
          <p data-row-line="">{short}</p>
        </div>
      </div>
      <ResultButtons result={result} action={action} onLoopBars={onLoopBars} onStep={onStep} replayId={replayId} />
    </div>
  )
}

// The buttons after a finished run: Replay this run, Play again (the card only), the loop button and the next step.
// Outside the aria-hidden picture, so the keyboard reaches them. The last one that is there is the filled one.
function ResultButtons({
  result,
  action,
  onLoopBars,
  onStep,
  onPlayAgain,
  replayId
}: {
  result: RunResult
  action: StepAction | undefined
  onLoopBars?: () => void
  onStep?: (action: StepAction) => void
  onPlayAgain?: (mode: ScoreMode) => void
  replayId?: number
}) {
  const hasStep = action !== undefined && onStep !== undefined
  if (!onLoopBars && !hasStep && replayId === undefined && onPlayAgain === undefined) return null
  const secondary = `button button-secondary ${styles.loopBars}`
  return (
    <div className={styles.resultButtons}>
      {replayId !== undefined ? (
        <a href={`#/replay/${replayId}`} className={secondary}>
          Replay this run
        </a>
      ) : null}
      {onPlayAgain ? (
        <button type="button" className={onLoopBars || hasStep ? secondary : `button ${styles.loopBars}`} data-play-again="" onClick={() => onPlayAgain(result.score.mode)}>
          Play again
        </button>
      ) : null}
      {onLoopBars ? (
        <button type="button" className={hasStep ? secondary : `button ${styles.loopBars}`} onClick={onLoopBars}>
          {result.slips === undefined ? 'Loop these bars' : loopBarsLabel(result.slips)}
        </button>
      ) : null}
      {hasStep ? (
        <button type="button" className={`button ${styles.loopBars}`} data-next-step="" onClick={() => onStep(action)}>
          {action.label}
        </button>
      ) : null}
    </div>
  )
}
