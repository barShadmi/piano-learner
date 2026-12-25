import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ClickEvent, MidiEvent, MidiStatusReply } from '../../../shared/audio'
import { countInClicks, toEngineClicks } from '../../../shared/clicks'
import { matchNotesFor } from '../../../shared/matching'
import { afterLine, LEVELS, loadSightReading, makeLine, saveSightReading, scoreReading, type SightScore } from '../../../shared/sightReading'
import { beatToSeconds, measureStartSeconds, songNotesInSeconds } from '../../../shared/songTime'
import { localDay } from '../../../shared/dailyPlan'
import { markPracticeDay } from '../../../shared/practiceLog'
import { appStorage } from '../appStorage'
import { SongClock } from '../falling/clock'
import SheetView from '../sheet/SheetView'
import { ScreenTitle } from '../ShellSlots'
import page from '../styles/page.module.css'
import { useLatest } from '../useLatest'
import styles from './SightReading.module.css'
import { useMatching } from './useMatching'

// A line is four bars of four beats.
const LINE_BEATS = 16
// The run ends this long after the last note ends, so a last note played a little late still counts.
const END_GRACE_S = 0.5
const CHECK_MS = 100
const PIANO_CHECK_MS = 2000

type Phase = 'ready' | 'running' | 'result'

interface Outcome {
  score: SightScore
  /** The sentence under the numbers. */
  words: string
}

// The engine plays the clicks. A missing API (old engine, tests) or a refused call is ignored: clicks are a help, never a reason to stop.
function sendClicks(events: ClickEvent[]): void {
  try {
    void window.pianoLearner?.clicks?.play(events)?.catch(() => undefined)
  } catch {
    // Ignored on purpose.
  }
}
function stopClicks(): void {
  try {
    void window.pianoLearner?.clicks?.stop()?.catch(() => undefined)
  } catch {
    // Ignored on purpose.
  }
}

const subscribeMidi = (callback: (events: readonly MidiEvent[]) => void): (() => void) => window.pianoLearner.midi.onEvents(callback)

const newSeed = (): number => Math.floor(Math.random() * 4294967296)

// The words under a result. A line not passed says where New line will go: the saved level can be higher than the one just played (after a pass, then Try again).
function wordsFor(score: SightScore, levelAfter: number, playedLevel: number): string {
  if (!score.passed) {
    return levelAfter > playedLevel
      ? `Try this line again, or take a new one at level ${levelAfter}.`
      : 'Same level again with a fresh line.'
  }
  return playedLevel >= LEVELS.length ? "You've reached the top level." : `Nice. Level ${levelAfter} is next.`
}

// Sight-reading: a fresh line of four bars, one try after one bar of clicks, and a score for the notes and for the beat.
// The keyboard, the falling notes and any hint of the next note are left out on purpose: the point is to read.
export default function SightReading() {
  const [progress, setProgress] = useState(() => loadSightReading(appStorage()))
  // The line on the page: its level (kept while Try again repeats it) and its seed.
  const [line, setLine] = useState(() => ({ level: progress.level, seed: newSeed() }))
  const [phase, setPhase] = useState<Phase>('ready')
  const [outcome, setOutcome] = useState<Outcome | undefined>(undefined)
  const [piano, setPiano] = useState<MidiStatusReply | undefined>(undefined)
  const pianoConnected = piano?.ok === true && piano.status.connected
  const [clock] = useState(() => new SongClock())

  const song = useMemo(() => makeLine(line.level, line.seed), [line])
  const timed = useMemo(() => songNotesInSeconds(song), [song])
  const matchNotes = useMemo(() => matchNotesFor(song, timed), [song, timed])
  const measureStarts = useMemo(() => measureStartSeconds(song), [song])
  const endS = useMemo(() => beatToSeconds(song.tempos, LINE_BEATS), [song])
  const matching = useMatching({ notes: matchNotes, clock, subscribe: subscribeMidi, active: phase === 'running' })
  const { restart, finish, readSummary } = matching

  const latest = useLatest({ progress, line, endS, finish, readSummary })

  const complete = useCallback((): void => {
    const now = latest.current
    clock.pause()
    stopClicks()
    now.finish()
    const score = scoreReading(now.readSummary())
    const next = afterLine(now.progress, now.line.level, score)
    saveSightReading(appStorage(), next)
    markPracticeDay(appStorage(), localDay(new Date()), 'sight')
    setProgress(next)
    setOutcome({ score, words: wordsFor(score, next.level, now.line.level) })
    setPhase('result')
  }, [clock, latest])

  // While the run goes: look for the end of the line.
  useEffect(() => {
    if (phase !== 'running') return
    const timer = setInterval(() => {
      if (clock.nowSeconds() >= latest.current.endS + END_GRACE_S) complete()
    }, CHECK_MS)
    return () => clearInterval(timer)
  }, [phase, clock, latest, complete])

  // Leaving the screen: the clock stops and so do the clicks.
  useEffect(
    () => () => {
      clock.pause()
      stopClicks()
    },
    [clock]
  )

  const start = (): void => {
    if (!pianoConnected) return
    const beatsPerBar = song.measures.map((m) => m.timeSignature.beats)
    // One bar of clicks before the first bar; the clock starts at the first click, so the cursor starts after the count-in.
    const clicks = countInClicks({ anchorBar: 0, measureStartsS: measureStarts, beatsPerBar, endS })
    const from = clicks.length > 0 ? clicks[0].atS : 0
    restart(from)
    if (clicks.length > 0) sendClicks(toEngineClicks(clicks, from, 1))
    clock.seek(from)
    clock.play(1)
    setOutcome(undefined)
    setPhase('running')
  }

  const stop = useCallback((): void => {
    clock.pause()
    clock.seek(0)
    stopClicks()
    setPhase('ready')
  }, [clock])

  // The piano is checked now and every 2 seconds. If it is not there during a run, the run stops at once: nothing is saved,
  // the clicks stop, and the screen asks for the piano as when none is found.
  const runNow = useLatest({ phase, stop })
  useEffect(() => {
    const seen = (reply: MidiStatusReply): void => {
      setPiano(reply)
      const connected = reply.ok === true && reply.status.connected
      if (!connected && runNow.current.phase === 'running') runNow.current.stop()
    }
    const ask = (): void => {
      window.pianoLearner.midi.status().then(seen, () => seen({ ok: false, error: 'The piano did not answer.' }))
    }
    ask()
    const timer = setInterval(ask, PIANO_CHECK_MS)
    return () => clearInterval(timer)
  }, [runNow])

  // Try again plays the same line; New line makes another at the level reached.
  const back = (next: { level: number; seed: number }): void => {
    clock.pause()
    clock.seek(0)
    setLine(next)
    setOutcome(undefined)
    setPhase('ready')
  }

  // Focus follows the screen's change: Stop while the run goes, the result when it comes.
  const stopButton = useRef<HTMLButtonElement>(null)
  const resultBox = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (phase === 'running') stopButton.current?.focus()
    if (phase === 'result') resultBox.current?.focus()
  }, [phase])

  const level = LEVELS[line.level - 1]
  const message =
    phase === 'running'
      ? 'Listen to the count-in, then play the line once.'
      : phase === 'result'
        ? ''
        : pianoConnected
          ? 'Press Start. You will hear one bar of clicks, then play the line once.'
          : piano === undefined
            ? 'Looking for your piano.'
            : 'Connect your piano'

  return (
    <main className={`${page.page} ${styles.main}`}>
      <ScreenTitle>Sight-reading</ScreenTitle>
      <p className={styles.level}>
        Level {level.number} of {LEVELS.length}: {level.name}
      </p>
      <p className={styles.description}>{level.description}</p>
      <div className={styles.sheet}>
        <SheetView song={song} clock={clock} />
      </div>
      <p className={page.status} role="status">
        {message}
      </p>
      {phase === 'result' && outcome ? (
        <div className={`${page.group} ${styles.result}`} ref={resultBox} tabIndex={-1}>
          <div className={page.row}>
            <p className={page.rowTitle}>
              Notes right <span className={styles.figure}>{Math.round(outcome.score.pitchPct)}%</span>
            </p>
            <p className={page.rowTitle}>
              On the beat <span className={styles.figure}>{Math.round(outcome.score.timingPct)}%</span>
            </p>
          </div>
          <div className={`${page.row} ${page.stack}`}>
            <p className={page.rowNote}>
              Level {level.number} of {LEVELS.length}: {level.name}
            </p>
            <p className={page.big}>{outcome.words}</p>
          </div>
        </div>
      ) : null}
      <div className={page.actions}>
        {phase === 'running' ? (
          <button type="button" className="button button-secondary" ref={stopButton} onClick={stop}>
            Stop
          </button>
        ) : phase === 'result' ? (
          <>
            <button type="button" className="button" onClick={() => back({ level: progress.level, seed: newSeed() })}>
              New line
            </button>
            <button type="button" className={`button button-secondary ${page.soft}`} onClick={() => back(line)}>
              Try again
            </button>
          </>
        ) : (
          <>
            <button type="button" className="button" aria-disabled={pianoConnected ? undefined : 'true'} onClick={start}>
              Start
            </button>
            <button type="button" className={`button button-secondary ${page.soft}`} onClick={() => back({ level: progress.level, seed: newSeed() })}>
              New line
            </button>
          </>
        )}
      </div>
    </main>
  )
}
