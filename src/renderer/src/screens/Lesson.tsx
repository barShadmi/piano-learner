import { Fragment, useEffect, useRef, useState } from 'react'
import { STEADY_MESSAGES, sharpWords, steadyReason, lessonById, matchPlay, nextLessonId, wrongKeyHint, type LessonStep, type SteadyReason } from '../../../shared/lessons'
import { localDay } from '../../../shared/dailyPlan'
import { markPracticeDay } from '../../../shared/practiceLog'
import { appStorage } from '../appStorage'
import Keyboard from '../keyboard/Keyboard'
import { noteName } from '../keyboard/layout'
import { spokenNoteName } from '../../../shared/noteName'
import type { Finger } from '../../../shared/song'
import { mergeLit } from '../keyboard/lit'
import { rangeAround } from '../keyboard/range'
import MiniStaff from '../lessons/MiniStaff'
import { markDone } from '../lessons/progress'
import { useKeysPlayed } from '../lessons/useKeysPlayed'
import a11yStyles from '../styles/a11y.module.css'
import ScreenBar from './ScreenBar'
import styles from './Lesson.module.css'
import page from '../styles/page.module.css'

// Said once per lesson, where the first key names appear.
const OCTAVE_NOTE =
  'The number after a letter says which part of the piano the key is in. C4 is middle C, C3 is the C below it, and D3 is the D just above C3.'

const FINGER_NAMES: Record<number, string> = {
  1: 'Thumb',
  2: 'Index finger',
  3: 'Middle finger',
  4: 'Ring finger',
  5: 'Little finger'
}

// A line of text as the eye sees it (with ♯) and as a screen reader says it ("sharp"). Equal copies are one plain text.
interface NoteWords {
  shown: string
  spoken: string
}

// Shows the eye's copy, and puts the spoken copy in a visually hidden span beside it. The eye's copy is hidden from a screen reader.
function SpokenText({ shown, spoken }: NoteWords) {
  if (shown === spoken) return <>{shown}</>
  return (
    <>
      <span aria-hidden="true">{shown}</span>
      <span className={a11yStyles.visuallyHidden}>{spoken}</span>
    </>
  )
}

// A line of words with any sharps: the eye sees ♯, a screen reader hears "sharp".
function sharpSaid(text: string): NoteWords {
  return { shown: text, spoken: sharpWords(text) }
}

// "C4 (middle C)", or "F♯4" with "F sharp 4" for a screen reader.
function keyName(note: number): NoteWords {
  if (note === 60) return { shown: 'C4 (middle C)', spoken: 'C4 (middle C)' }
  return { shown: noteName(note), spoken: spokenNoteName(note) }
}

// "Thumb (1) on C", one line per key, in key order.
function fingerLines(show: NonNullable<LessonStep['show']>): NoteWords[] {
  const fingers = show.fingers ?? {}
  return Object.keys(fingers)
    .map(Number)
    .sort((a, b) => a - b)
    .map((note) => {
      const who = `${FINGER_NAMES[fingers[note]]} (${fingers[note]}) on`
      return {
        shown: `${who} ${noteName(note).replace(/-?\d+$/, '')}`,
        spoken: `${who} ${spokenNoteName(note).replace(/\s*-?\d+$/, '')}`
      }
    })
}

// Why the presses are not steady, or 'steady' when they are (or the step is not finished yet). The step is finished at the
// first press that completes it; the presses that did it are the last ones up to there.
function steadyRun(play: NonNullable<LessonStep['play']>, played: number[], times: readonly number[]): SteadyReason {
  for (let n = 1; n <= played.length; n++) {
    if (matchPlay(play, played.slice(0, n)).done) return steadyReason(times.slice(Math.max(0, n - play.notes.length), n))
  }
  return 'steady'
}

const BACK = { href: '#/lessons', label: 'Back to lessons' }

export default function Lesson({ lessonId }: { lessonId: string }) {
  const lesson = lessonById(lessonId)
  const [stepIndex, setStepIndex] = useState(0)
  const [finished, setFinished] = useState(false)
  const { down, played, times, reset, piano } = useKeysPlayed()
  const [unsteady, setUnsteady] = useState<Exclude<SteadyReason, 'steady'> | undefined>(undefined)
  const heading = useRef<HTMLHeadingElement>(null)
  const firstDraw = useRef(true)

  // A new step (or the end) puts focus on its heading, so a screen reader reads it. Not on the first draw:
  // the app already puts focus on the screen's h1 then.
  useEffect(() => {
    if (firstDraw.current) {
      firstDraw.current = false
      return
    }
    heading.current?.focus({ preventScroll: true })
  }, [stepIndex, finished])

  // A steady-beat step also needs the four presses to be evenly spaced. If not, Bar starts again.
  const playRule = lesson?.steps[stepIndex].play
  const run = playRule?.steady === true ? steadyRun(playRule, played as number[], times) : 'steady'
  const steadyFailed = run !== 'steady'
  // Set during the draw (not in an effect), so the step never shows as done for a moment.
  if (run !== 'steady') {
    setUnsteady(run)
    reset()
  } else if (unsteady && played.length > 0) {
    setUnsteady(undefined)
  }

  if (!lesson) {
    return (
      <main className={styles.screen}>
        <ScreenBar back={BACK} title="Lesson" />
        <div className={styles.content}>
          <div className={styles.panel}>
            <p className={styles.note}>This lesson could not be found.</p>
            <div className={styles.actions}>
              <a href="#/lessons" className="button">
                All lessons
              </a>
            </div>
          </div>
        </div>
      </main>
    )
  }

  const step = lesson.steps[stepIndex]
  const isLast = stepIndex === lesson.steps.length - 1
  const match = step.play ? matchPlay(step.play, played as number[]) : undefined
  const hint = wrongKeyHint(step, played as number[]) ?? (unsteady ? STEADY_MESSAGES[unsteady] : undefined)
  const canGoOn = step.play === undefined || (match?.done === true && !steadyFailed)

  const goTo = (index: number): void => {
    reset()
    setUnsteady(undefined)
    setStepIndex(index)
  }
  const finish = (): void => {
    markDone(lesson.id)
    markPracticeDay(appStorage(), localDay(new Date()), 'lesson')
    setFinished(true)
  }
  const goOn = (): void => (isLast ? finish() : goTo(stepIndex + 1))

  const next = nextLessonId(lesson.id)

  if (finished) {
    return (
      <main className={styles.screen} data-lesson={lesson.id}>
        <ScreenBar back={BACK} title={lesson.title} />
        <div className={styles.content}>
          <div className={styles.panel}>
            <div className={styles.doneBody}>
              <h2 className={styles.stepTitle} tabIndex={-1} ref={heading}>
                <span aria-hidden="true" className={styles.check}>
                  ✓
                </span>
                Lesson done
              </h2>
              <p className={styles.text}>You finished “{lesson.title}”.</p>
            </div>
            <div className={styles.actions}>
              {next || lesson.practice ? (
                <>
                  <a href="#/lessons" className={`button button-secondary ${page.soft}`}>
                    All lessons
                  </a>
                  <div className={styles.actionsMain} data-main-actions="">
                    {next ? (
                      <a href={`#/lessons/${next}`} className="button">
                        Next lesson
                      </a>
                    ) : lesson.practice ? (
                      <a href={lesson.practice.href} className="button">
                        {lesson.practice.label}
                      </a>
                    ) : null}
                  </div>
                </>
              ) : (
                <div className={styles.actionsMain} data-main-actions="">
                  <a href="#/lessons" className="button">
                    All lessons
                  </a>
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
    )
  }

  const hand = step.show?.hand ?? 'right'
  // A step with nothing to play and no finger only points at its keys: no hand letter or colour on them.
  const lookOnly = step.play === undefined && step.show?.fingers === undefined
  const songLit = new Map<number, 'right' | 'left' | 'look'>((step.show?.notes ?? []).map((note) => [note, lookOnly ? 'look' : hand]))
  const lit = mergeLit(down, songLit)
  // A step with hideNames only points at its keys: the names are said on a later step.
  const shownNotes = step.show?.notes ?? []
  const litNames = step.hideNames || shownNotes.length === 0 ? undefined : shownNotes.map(keyName)
  const fingers = step.show?.fingers ? fingerLines(step.show) : []
  // The letters on the lit keys: R1 R2 R3, or L5 L4 ...
  const keyFingers = new Map<number, Finger>(
    Object.entries(step.show?.fingers ?? {}).map(([note, finger]) => [Number(note), finger as Finger])
  )
  // A step with no keys to show has no keyboard, and its words use the full width.
  const hasKeyboard = (step.show?.notes.length ?? 0) > 0
  const hasVisual = hasKeyboard || step.staff !== undefined
  // The octave note shows once, on the first step of the lesson that names keys (a hideNames step does not name them).
  const firstKeyStep = lesson.steps.findIndex((one) => one.show !== undefined && one.show.notes.length > 0 && !one.hideNames)

  return (
    <main className={styles.screen} data-lesson={lesson.id}>
      <ScreenBar back={BACK} title={lesson.title} subtitle={`Step ${stepIndex + 1} of ${lesson.steps.length}`} />
      <div className={styles.content}>
        <div className={styles.panel}>
          <div className={styles.body} data-whole={step.wholeKeyboard || !hasVisual ? 'true' : undefined}>
            <div className={styles.info}>
              <h2 className={styles.stepTitle} tabIndex={-1} ref={heading}>
                <SpokenText {...sharpSaid(step.title)} />
              </h2>
              {step.text.map((line) => (
                <p key={line} className={styles.text}>
                  <SpokenText {...sharpSaid(line)} />
                </p>
              ))}
              {litNames ? (
                <p className={styles.litKeys}>
                  {step.play ? 'Keys to play' : 'Keys shown'}:{' '}
                  {litNames.map((name, i) => (
                    <Fragment key={name.shown}>
                      {i > 0 ? ', ' : null}
                      <SpokenText {...name} />
                    </Fragment>
                  ))}
                </p>
              ) : null}
              {litNames && firstKeyStep === stepIndex ? <p className={styles.note}>{OCTAVE_NOTE}</p> : null}
              {fingers.length > 0 ? (
                <ul className={styles.fingers} aria-label={`Fingers, ${hand} hand`}>
                  {fingers.map((line) => (
                    <li key={line.shown}>
                      <SpokenText {...line} />
                    </li>
                  ))}
                </ul>
              ) : null}
              {step.play && match ? (
                <div className={styles.play}>
                  <p className={styles.playTitle}>Play it on your piano</p>
                  <p className={styles.progress} role="status">
                    {match.done ? (
                      <span aria-hidden="true" className={styles.check}>
                        ✓
                      </span>
                    ) : null}
                    {match.progress} of {match.total} played
                    {hint ? (
                      <span className={styles.hint}>
                        {' '}
                        <SpokenText {...sharpSaid(hint)} />
                      </span>
                    ) : null}
                  </p>
                  {piano === 'missing' ? (
                    <p className={styles.note}>Connect your piano to try this. You can skip the step.</p>
                  ) : null}
                </div>
              ) : null}
            </div>
            {hasVisual ? (
              <div className={styles.visual}>
                {step.staff ? <MiniStaff key={step.id} notes={step.staff.notes} letters={step.staff.letters} keyFifths={step.staff.keyFifths} /> : null}
                {hasKeyboard ? (
                  <Keyboard
                    lit={lit}
                    fingers={keyFingers}
                    range={step.wholeKeyboard ? undefined : rangeAround(step.show?.notes ?? [60])}
                    align="start"
                  />
                ) : null}
              </div>
            ) : null}
          </div>
          <div className={styles.actions}>
            <button
              type="button"
              className={`button button-secondary ${page.soft}`}
              disabled={stepIndex === 0}
              aria-disabled={stepIndex === 0}
              onClick={() => goTo(stepIndex - 1)}
            >
              Back
            </button>
            <div className={styles.actionsMain} data-main-actions="">
              {step.play && !canGoOn ? (
                <button type="button" className={`button button-secondary ${page.soft}`} onClick={goOn}>
                  Skip this step
                </button>
              ) : null}
              <button type="button" className="button" disabled={!canGoOn} aria-disabled={!canGoOn} onClick={goOn}>
                {isLast ? 'Finish lesson' : 'Next'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </main>
  )
}
