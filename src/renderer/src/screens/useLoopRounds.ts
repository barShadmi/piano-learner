import { useCallback, useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react'
import type { SongLoop } from '../../../shared/audio'
import { clampLoop, inSection, loopSpan, type LoopSetting } from '../../../shared/loop'
import { CLEAN_ROUNDS_TO_STEP_UP, nearestTempo, roundWasClean, speedOf, type RunSummary, type TempoSetting } from '../../../shared/tempo'
import { learnRestartOffsetS, nextTempoAfterRun, type Mode, type StepNote } from '../../../shared/practice'
import { SongClock } from '../falling/clock'
import { DEFAULT_VELOCITY, songEventsPlan } from '../falling/songEvents'
import type { Activity } from './playState'
import { listenLoop, loopStartS } from './useListenEngine'
import type { PlaySettings } from './usePlaySettings'

/** The newest values of the run, read by timers and by the waiter, which can run before the next render. */
export interface RunNow {
  activity: Activity
  mode: Mode | undefined
  tempo: TempoSetting
  looping: boolean
  endLimit: number
  practiceStart: number
  listenStart: number
  waitSteps: PlaySettings['waitSteps']
  songEvents: PlaySettings['plan']['events']
}

// The end of a round or a run, and the loop: the count of clean rounds, the tempo step-up it leads to, the jump back at
// the end of a loop section, and what Bar changes in the loop while the song goes. The run itself (usePlayRun) owns the
// state; this hook gets the refs and setters it needs.
export function useLoopRounds({
  settings,
  clock,
  latestRef,
  activity,
  restart,
  waiterDone,
  restartListen,
  stopListening,
  stopClicks,
  setActivity,
  setRound
}: {
  settings: PlaySettings
  clock: SongClock
  latestRef: MutableRefObject<RunNow>
  activity: Activity
  /** The matcher and the waiter, which start again whenever the clock jumps. */
  restart: {
    matching: (fromS: number) => void
    waiter: (fromS: number) => void
    finishMatching: () => void
    readSummary: () => RunSummary
  }
  /** True when no Learn step is left to wait for. */
  waiterDone: MutableRefObject<() => boolean>
  restartListen: (spd: number, events: PlaySettings['plan']['events'], seekToS?: number, loop?: SongLoop) => void
  stopListening: () => void
  /** Stops the count-in and metronome clicks. */
  stopClicks: () => void
  setActivity: Dispatch<SetStateAction<Activity>>
  setRound: Dispatch<SetStateAction<number>>
}) {
  const { timed, speedRef, windowS, hands, loop, playedHands, endS, barCount, measureStarts, looping, beginFor, listenStartFor, keepTempo, keepLoop } = settings
  // True when Bar changed the tempo during this run: the run then never steps the tempo up.
  const changedByHand = useRef(false)
  // Clean rounds in a row for this song (in memory only). Two in a row step the tempo up; a tempo change by hand, a
  // restart, a hands or loop change, or a round that was not clean starts the count again.
  const cleanStreak = useRef(0)
  // What the end of a run or round decided about the tempo: "Two clean runs. Speed is now 70%." after a step-up, or the
  // once-more note. One typed value, made here only; it stays until the next run or tempo change.
  const [stepNote, setStepNote] = useState<StepNote | undefined>(undefined)
  // A new run begins: the tempo-change flag, the note and (unless `keepStreak`) the count of clean rounds start again. The
  // round number is set by the caller, because some starts keep it (resuming a paused song).
  const startFresh = useCallback(({ keepStreak = false }: { keepStreak?: boolean } = {}): void => {
    changedByHand.current = false
    if (!keepStreak) cleanStreak.current = 0
    setStepNote(undefined)
  }, [])
  // Bar changed the tempo: the run in progress never steps up, and the count starts again.
  const tempoChangedByHand = useCallback((): void => {
    startFresh()
    changedByHand.current = true
  }, [startFresh])
  const { matching: restartMatching, waiter: restartWaiter, finishMatching, readSummary } = restart

  // The clean-round count after a round that just ended: one more when it was clean, else back to 0. Only Play along and
  // Learn count. A tempo change by hand during the round also starts the count again.
  const nextStreak = useCallback((m: Mode | undefined, summary: RunSummary): number => {
    if ((m !== 'watch' && m !== 'learn') || changedByHand.current) cleanStreak.current = 0
    else cleanStreak.current = roundWasClean(summary, m) ? cleanStreak.current + 1 : 0
    return cleanStreak.current
  }, [])
  // After the first of two clean rounds (and a step-up is possible) the status says to repeat once more.
  const onceMoreNote = useCallback((tempoNow: { percent: number; auto: boolean }, m: Mode | undefined, summary: RunSummary, streak: number, unit: 'run' | 'round'): StepNote | undefined => {
    if (streak !== 1) return undefined
    const wouldStep = nextTempoAfterRun({ percent: tempoNow.percent, auto: tempoNow.auto, changedByHand: false, mode: m, summary, streak: CLEAN_ROUNDS_TO_STEP_UP })
    return wouldStep === undefined ? undefined : { kind: 'once-more', percent: nearestTempo(tempoNow.percent), unit }
  }, [])

  // The one place a tempo step-up is applied (a finished run or a loop round): the count of clean rounds starts again, the
  // new tempo is kept and the note says so. Returns the note, so a result can carry it.
  const applyStepUp = useCallback(
    (next: number, auto: boolean, unit: 'run' | 'round'): StepNote => {
      const note: StepNote = { kind: 'stepped-up', percent: next, unit }
      cleanStreak.current = 0
      keepTempo({ percent: next, auto })
      setStepNote(note)
      return note
    },
    [keepTempo]
  )

  // What the end of a run or round decided about the tempo, made in one place: the clean-round count goes on, then the
  // tempo steps up (and is kept) or the once-more note is set. Returns the step-up (if any) and the note, so the caller can
  // use the new speed and a result can carry the note.
  const settleTempo = useCallback(
    (summary: RunSummary, unit: 'run' | 'round'): { next: number | undefined; note: StepNote | undefined } => {
      const now = latestRef.current
      const streak = nextStreak(now.mode, summary)
      const next = nextTempoAfterRun({
        percent: now.tempo.percent,
        auto: now.tempo.auto,
        changedByHand: changedByHand.current,
        mode: now.mode,
        summary,
        streak
      })
      const note = next === undefined ? onceMoreNote(now.tempo, now.mode, summary, streak, unit) : applyStepUp(next, now.tempo.auto, unit)
      if (next === undefined) setStepNote(note)
      return { next, note }
    },
    [latestRef, changedByHand, nextStreak, onceMoreNote, applyStepUp, setStepNote]
  )

  // The end of one round of the loop: the next round starts at once, from the start of the section. A good Watch or
  // Learn round steps the tempo up first (not when Bar changed it during the round). Listen leaves the engine alone: it
  // repeats the section by itself, and only the clock jumps back.
  const endRound = useCallback(() => {
    const now = latestRef.current
    if (!now.looping) return
    if (now.activity !== 'watch' && now.activity !== 'learn' && now.activity !== 'listen') return
    setRound((n) => n + 1)
    if (now.activity === 'listen') {
      // The engine has already wrapped on its own, to the round start (see listenLoop). The clock goes back to the same place,
      // plus the time it ran past the end before this was noticed (the timer looks every 25 ms): the engine wrapped at the
      // true end, so it is that far into the new round. Without it the clock would sit up to 25 ms behind the engine.
      const length = now.endLimit - loopStartS(now.listenStart)
      const late = Math.min(Math.max(clock.nowSeconds() - now.endLimit, 0), length > 0 ? length : 0)
      clock.seek(loopStartS(now.listenStart) + late)
      // The clock keeps playing through the seek. The matcher and the waiter do nothing in Listen.
      return
    }
    // Every note nobody played is now missed, and the counts are read at once (not after the next render).
    finishMatching()
    const { next } = settleTempo(readSummary(), 'round')
    const spd = next === undefined ? speedRef.current : speedOf(next)
    changedByHand.current = false
    // Every jump of the clock is followed by the matcher and the waiter starting again from the new place.
    // Learn's clock may be stopped at the last step: play() starts it again at the new speed.
    clock.seek(now.practiceStart)
    restartMatching(now.activity === 'learn' ? now.practiceStart + learnRestartOffsetS(windowS) : now.practiceStart)
    restartWaiter(now.practiceStart)
    clock.play(spd)
  }, [clock, finishMatching, readSummary, settleTempo, restartMatching, restartWaiter, latestRef, speedRef, windowS, setRound, changedByHand])

  // The clock is playing and has reached the end of the section. Safe to call from every place that sees the end
  // (the 25 ms timer, the frame loop, the sheet's timer): the first call jumps back, and then the clock is no longer
  // past the end, so the others do nothing. A Learn round with steps left ends on its last step, not on the clock.
  const endRoundIfReached = useCallback(() => {
    const now = latestRef.current
    if (!now.looping || !clock.isPlaying) return
    // The waiter cannot let the clock pass a step that is not done, so only when no step is left does the clock decide.
    if (now.activity === 'learn' && now.waitSteps.length > 0 && !waiterDone.current()) return
    if (clock.nowSeconds() < now.endLimit) return
    endRound()
  }, [clock, endRound, latestRef, waiterDone])

  // While the loop is on and the song moves, look for the end of the section 40 times a second.
  const loopWatching = looping && (activity === 'watch' || activity === 'learn' || activity === 'listen')
  useEffect(() => {
    if (!loopWatching) return
    const timer = setInterval(endRoundIfReached, 25)
    return () => clearInterval(timer)
  }, [loopWatching, endRoundIfReached])

  // Bar picks the loop: on or off, or the bars. Remembered for this song. A new loop or range starts the section
  // again (a running song begins its round 1 at the section start, an idle one stays idle). Turning the loop off lets a
  // running song go on from where it is.
  const changeLoop = useCallback(
    (raw: LoopSetting) => {
      const next = clampLoop(raw, barCount)
      if (next.on === loop.on && next.fromBar === loop.fromBar && next.toBar === loop.toBar) return
      keepLoop(next)
      // A loop change restarts the count of clean rounds, and the run that follows is a new one.
      startFresh()
      // A count-in in progress never clicks over a changed section.
      stopClicks()
      const running = activity === 'listen' || activity === 'starting' || activity === 'watch' || activity === 'learn'
      if (!next.on) {
        if (activity === 'idle') clock.seek(beginFor(hands.choice, next))
        if (activity === 'listen' || activity === 'starting') {
          // The engine song holds only the section: start it again from here with the whole song.
          restartListen(speedRef.current, songEventsPlan(timed, DEFAULT_VELOCITY, speedRef.current, playedHands).events)
        }
        return
      }
      const section = loopSpan(next, measureStarts, endS)
      setRound(1)
      if (activity === 'listen' || activity === 'starting') {
        const sectionTimed = { ...timed, notes: inSection(timed.notes, section) }
        const roundStart = listenStartFor(section)
        restartListen(speedRef.current, songEventsPlan(sectionTimed, DEFAULT_VELOCITY, speedRef.current, playedHands).events, roundStart, listenLoop(roundStart, section.endS, speedRef.current))
      } else if (running) {
        // Watch or Learn: the matcher and the waiter start again with the new notes in the effect below, after the render.
        // Learn's clock may be stopped at a step: play() starts it again.
        clock.seek(beginFor(hands.choice, next))
        clock.play(speedRef.current)
      } else {
        clock.pause()
        stopListening()
        clock.seek(beginFor(hands.choice, next))
        setActivity('idle')
      }
    },
    [barCount, loop, keepLoop, activity, clock, beginFor, hands.choice, measureStarts, endS, listenStartFor, timed, playedHands, stopListening, restartListen, speedRef, startFresh, setRound, setActivity, stopClicks]
  )


  return { stepNote, startFresh, tempoChangedByHand, settleTempo, endRound, endRoundIfReached, changeLoop }
}
