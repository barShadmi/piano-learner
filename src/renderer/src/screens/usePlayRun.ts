import { useCallback, useEffect, useRef, useState } from 'react'
import type { MidiEvent } from '../../../shared/audio'
import { appStorage } from '../appStorage'
import { useLatest } from '../useLatest'
import { engineHands, type HandChoice, type HandsSetting } from '../../../shared/hands'
import { clampLoop, inSection, loopSpan, type LoopSetting } from '../../../shared/loop'
import { CLEAN_ROUNDS_TO_STEP_UP, nearestTempo, roundWasClean, speedOf, type RunSummary } from '../../../shared/tempo'
import type { Song } from '../../../shared/song'
import { SongClock } from '../falling/clock'
import { correction } from '../falling/follow'
import { DEFAULT_VELOCITY, songEventsPlan } from '../falling/songEvents'
import { keysPressed, leadInEnd, playView, soundIsRunning, SOUND_OFF, type Activity } from './playState'
import { engineStart, learnRestartOffsetS, nextTempoAfterRun, type Mode, type StepNote } from '../../../shared/practice'
import { isBetter, loadBest, meetsBestBar, saveBest, scoreRun, type RunResult, type ScoreMode } from '../../../shared/score'
import { slipBars, type SlipBars } from '../../../shared/slips'
import { useMatching } from './useMatching'
import { useWaitForKey } from './useWaitForKey'
import type { PlaySettings } from './usePlaySettings'

// One run of the song on the Play screen: the clock, the engine song, the matcher and the waiter, the three ways
// to start (Listen, Play along, Learn), the loop rounds, the end of the song and what Bar changes while it goes.
// It reads Bar's choices from `settings` (usePlaySettings) and has its own handlers for changing them mid-run.
export function usePlayRun({
  song,
  settings,
  keysDown,
  pianoConnected
}: {
  song: Song
  settings: PlaySettings
  keysDown: ReadonlySet<number>
  pianoConnected: boolean
}) {
  const {
    timed, tempo, speed, speedRef, windowS, hands, loop, playedHands, endS, barCount, measureStarts, looping, endLimit,
    engineTimed, plan, matchNotes, otherNotes, waitSteps, beginFor, practiceStart, listenStartFor, listenStart,
    keepTempo, keepHands, keepLoop
  } = settings
  const songEvents = plan.events
  const [clock] = useState(() => {
    const c = new SongClock()
    c.seek(practiceStart)
    return c
  })
  // True when Bar changed the tempo during this run: the run then never steps the tempo up.
  const changedByHand = useRef(false)
  // Clean rounds in a row for this song (in memory only). Two in a row step the tempo up; a tempo change by hand, a
  // restart, a hands or loop change, or a round that was not clean starts the count again.
  const cleanStreak = useRef(0)
  // What the end of a run or round decided about the tempo: "Nice run. Next time: 70% speed." after a step-up, or the
  // once-more note. One typed value, made here only; it stays until the next run or tempo change.
  const [stepNote, setStepNote] = useState<StepNote | undefined>(undefined)
  // The score of the Watch or Learn run that just reached the end of the song, and the best line that goes with it.
  const [result, setResult] = useState<RunResult | undefined>(undefined)
  const scoreChecked = useRef(false)
  const [started, setStarted] = useState(false)
  // Learn or Play along was pressed with no piano connected: nothing started, and the status says why.
  const [blocked, setBlocked] = useState<'watch' | 'learn' | undefined>(undefined)
  const [round, setRound] = useState(1)

  // What the song is doing. `listening` is true while the engine is meant to be playing the song.
  // `session` changes whenever Listen starts or stops, so a late answer from an older press is ignored.
  // `leadInTimer` starts the engine song when the lead-in (before time 0) ends.
  const [activity, setActivity] = useState<Activity>('idle')
  const listening = activity === 'listen'
  // The mode that ran last, so a paused song keeps its button looking on.
  const [mode, setMode] = useState<Mode | undefined>(undefined)
  // Plain reason when the engine could not play the song. The notes keep falling.
  const [heard, setHeard] = useState<string | undefined>(undefined)
  const session = useRef(0)
  // The newest values, read by timers and by the waiter, which can run before the next render. `roundEnder` is the
  // end-of-round step (set below, once everything it needs exists).
  const latestRef = useLatest({ activity, mode, tempo, looping, endLimit, practiceStart, listenStart, waitSteps, songEvents })
  const roundEnder = useRef<() => void>(() => undefined)
  // A new run begins: the tempo-change flag, the note and (unless `keepStreak`) the count of clean rounds start again. The
  // round number is set by the caller, because some starts keep it (resuming a paused song).
  const startFresh = useCallback(({ keepStreak = false }: { keepStreak?: boolean } = {}): void => {
    changedByHand.current = false
    if (!keepStreak) cleanStreak.current = 0
    setStepNote(undefined)
  }, [])
  // Watch and Learn: compare the keys Bar plays with the song. It listens to the same key events; it makes no sound.
  const subscribeMidi = useCallback(
    (callback: (events: readonly MidiEvent[]) => void) => window.pianoLearner.midi.onEvents(callback),
    []
  )
  const matching = useMatching({ notes: matchNotes, others: otherNotes, clock, subscribe: subscribeMidi, active: activity === 'watch' || activity === 'learn',
    // Learn does not match raw key presses: the waiter decides which keys are right (see useWaitForKey).
    raw: activity !== 'learn',
    windowS
  })
  const { restart: restartMatching, finish: finishMatching, readSummary, readSlipTimes } = matching
  // Learn: the song stops at each note or chord until its keys are pressed. The held keys come from `keysDown`.
  const waitForKey = useWaitForKey({
    steps: waitSteps,
    clock,
    subscribe: subscribeMidi,
    keysDown,
    active: activity === 'learn',
    windowS,
    onStepDone: (pitches, atS) => {
      matching.credit(pitches, atS)
      // A Learn round ends when the last step of the section is done.
      const now = latestRef.current
      const lastStep = now.waitSteps[now.waitSteps.length - 1]
      if (now.looping && now.activity === 'learn' && lastStep !== undefined && atS >= lastStep.startS - 1e-6) roundEnder.current()
    },
    onKey: (pitch, ok, atS, counts) => {
      // A key of the step that is too early to count (more than 0.3 s) is neither right nor wrong: no mark.
      if (!ok) matching.wrong(pitch, atS)
      else if (counts) matching.rightKey(pitch)
    }
  })
  const { restart: restartWaiter, isDone: waiterDone } = waitForKey
  const waiterDoneRef = useLatest(waiterDone)
  const leadInTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  // Stops the engine song and any start that is still waiting. Silent when nothing plays.
  const stopListening = useCallback(() => {
    session.current++
    clearTimeout(leadInTimer.current)
    leadInTimer.current = undefined
    setHeard(undefined)
    window.pianoLearner.song.stop().then(
      () => undefined,
      () => undefined
    )
  }, [])

  // Leaving the screen stops the engine song.
  useEffect(() => {
    return () => stopListening()
  }, [stopListening])

  // Starts the engine song at the clock position, at tempo `spd` (a fraction). Also used to restart it after a tempo change.
  const startListening = useCallback((spd: number, events: typeof songEvents) => {
    const mine = ++session.current
    clearTimeout(leadInTimer.current)
    leadInTimer.current = undefined
    setHeard(undefined)
    setMode('listen')
    // Until the engine answers, Listen is pressed and the status says the sound is starting.
    setActivity('starting')

    const fromS = clock.nowSeconds()
    // Listen does not match: wipe any marks Watch left.
    restartMatching(fromS)
    restartWaiter(fromS)

    // The clock is started whatever the engine says: the notes keep falling without sound.
    const answer = (reply: { ok: true } | { ok: false; error: string }): void => {
      if (mine !== session.current) return
      if (reply.ok) {
        setHeard(undefined)
      } else {
        setActivity('watch')
        setMode('watch')
        setHeard(reply.error)
      }
      clock.play(spd)
    }
    const send = (fromMs: number): void => {
      window.pianoLearner.song.play(events, fromMs).then(answer, () =>
        answer({ ok: false, error: 'The song could not start.' })
      )
    }
    const begin = (): void => {
      const start = engineStart(fromS, spd)
      if (start.kind === 'wait') {
        // In the lead-in the clock starts now, and the engine starts when the clock reaches 0.
        clock.play(spd)
        leadInTimer.current = setTimeout(() => {
          leadInTimer.current = undefined
          if (mine !== session.current) return
          const first = leadInEnd()
          clock.seek(first.seekS)
          send(first.fromMs)
        }, start.waitMs)
      } else {
        send(start.fromMs)
      }
    }

    // Ask the engine first. When the sound is off, go straight to the reason: no "Playing with sound." flash.
    window.pianoLearner.audio.state().then(
      (state) => {
        if (mine !== session.current) return
        if (!soundIsRunning(state)) {
          setActivity('watch')
          setMode('watch')
          setHeard(SOUND_OFF)
          clock.play(spd)
          return
        }
        setActivity('listen')
        begin()
      },
      () => {
        if (mine !== session.current) return
        answer({ ok: false, error: 'The song could not start.' })
      }
    )
  }, [clock, restartMatching, restartWaiter])

  // Listen again from the clock (or from `seekToS`): the clock waits until the engine answers, then both go on.
  // One place for what a tempo change, a hands change, a loop change and the end of a Listen round all do.
  const restartListen = useCallback(
    (spd: number, events: typeof songEvents, seekToS?: number) => {
      clock.pause()
      stopListening()
      if (seekToS !== undefined) clock.seek(seekToS)
      startListening(spd, events)
    },
    [clock, stopListening, startListening]
  )

  const listen = useCallback(() => {
    // Already listening: nothing to do.
    if (activity === 'listen') return
    setStarted(true)
    setBlocked(undefined)
    startFresh()
    if (!(activity === 'paused' && mode === 'listen')) setRound(1)
    // Listen plays the other hand too, so it starts from the beginning of the song (or the section), not the practice start.
    // After the end it begins again.
    if (activity === 'idle' || clock.nowSeconds() >= endLimit) clock.seek(listenStart)
    startListening(speed, songEvents)
  }, [activity, mode, clock, listenStart, endLimit, speed, songEvents, startListening, startFresh])

  const watch = useCallback(() => {
    if (activity === 'watch' && heard === undefined) return
    // Play along needs the piano to hear the keys. Without it nothing starts.
    if (!pianoConnected) {
      setBlocked('watch')
      return
    }
    setBlocked(undefined)
    setStarted(true)
    // Watch only: this always silences a Listen that is on or waiting to begin. The notes keep moving.
    stopListening()
    setActivity('watch')
    setMode('watch')
    // After the end, Watch begins again from the lead-in.
    if (clock.nowSeconds() >= endLimit || clock.nowSeconds() < practiceStart) clock.seek(practiceStart)
    // A new Watch starts the counting again. Resuming a paused Watch carries on.
    if (!(activity === 'paused' && mode === 'watch')) {
      restartMatching(clock.nowSeconds())
      // Playing the same mode again straight after a finished run keeps the count of clean rounds.
      startFresh({ keepStreak: activity === 'finished' && mode === 'watch' })
      setRound(1)
    }
    restartWaiter(clock.nowSeconds())
    clock.play(speed)
  }, [activity, heard, mode, clock, speed, practiceStart, endLimit, stopListening, restartMatching, restartWaiter, pianoConnected, startFresh])
  const learn = useCallback(() => {
    if (activity === 'learn') return
    // Learn waits for the keys, so it needs the piano. Without it nothing starts.
    if (!pianoConnected) {
      setBlocked('learn')
      return
    }
    setBlocked(undefined)
    setStarted(true)
    // Like Watch: no engine song. The song moves, and stops at each note until its keys are pressed.
    stopListening()
    setActivity('learn')
    setMode('learn')
    if (clock.nowSeconds() >= endLimit || clock.nowSeconds() < practiceStart) clock.seek(practiceStart)
    // A new Learn starts again. Resuming a paused Learn waits at the same step.
    const resuming = activity === 'paused' && mode === 'learn'
    if (!resuming) {
      // The matcher and the waiter keep different amounts of past notes; the offset makes both start from the same
      // note: none shows Missed.
      restartMatching(clock.nowSeconds() + learnRestartOffsetS(windowS))
      restartWaiter(clock.nowSeconds())
      // Playing the same mode again straight after a finished run keeps the count of clean rounds.
      startFresh({ keepStreak: activity === 'finished' && mode === 'learn' })
      setRound(1)
    }
    // Resuming at a step that is still waiting: the clock stays stopped until the step is done.
    if (resuming && waitForKey.holding) clock.setSpeed(speed)
    else clock.play(speed)
  }, [activity, mode, clock, speed, practiceStart, endLimit, windowS, stopListening, restartMatching, restartWaiter, waitForKey.holding, pianoConnected, startFresh])
  const view = playView({ activity, reason: heard, mode })
  const pause = useCallback(() => {
    if (view.pauseDisabled) return
    clock.pause()
    stopListening()
    setActivity('paused')
  }, [view.pauseDisabled, clock, stopListening])
  const backToStart = useCallback(() => {
    clock.pause()
    stopListening()
    clock.seek(practiceStart)
    restartMatching(practiceStart)
    restartWaiter(practiceStart)
    startFresh()
    setRound(1)
    setActivity('idle')
  }, [clock, practiceStart, stopListening, restartMatching, restartWaiter, startFresh])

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

  // The end of one round of the loop: the next round starts at once, from the start of the section. A good Watch or
  // Learn round steps the tempo up first (not when Bar changed it during the round). Listen starts the engine song again.
  const endRound = useCallback(() => {
    const now = latestRef.current
    if (!now.looping) return
    if (now.activity !== 'watch' && now.activity !== 'learn' && now.activity !== 'listen') return
    setRound((n) => n + 1)
    if (now.activity === 'listen') {
      // The same restart as a tempo change: the clock waits at the start until the engine answers.
      restartListen(speedRef.current, now.songEvents, now.listenStart)
      return
    }
    // Every note nobody played is now missed, and the counts are read at once (not after the next render).
    finishMatching()
    const summary = readSummary()
    const streak = nextStreak(now.mode, summary)
    const next = nextTempoAfterRun({
      percent: now.tempo.percent,
      auto: now.tempo.auto,
      changedByHand: changedByHand.current,
      mode: now.mode,
      summary,
      streak
    })
    let spd = speedRef.current
    if (next === undefined) {
      setStepNote(onceMoreNote(now.tempo, now.mode, summary, streak, 'round'))
    } else {
      applyStepUp(next, now.tempo.auto, 'round')
      spd = speedOf(next)
    }
    changedByHand.current = false
    // Every jump of the clock is followed by the matcher and the waiter starting again from the new place.
    // Learn's clock may be stopped at the last step: play() starts it again at the new speed.
    clock.seek(now.practiceStart)
    restartMatching(now.activity === 'learn' ? now.practiceStart + learnRestartOffsetS(windowS) : now.practiceStart)
    restartWaiter(now.practiceStart)
    clock.play(spd)
  }, [clock, restartListen, finishMatching, readSummary, applyStepUp, restartMatching, restartWaiter, latestRef, speedRef, windowS, nextStreak, onceMoreNote])
  useEffect(() => {
    roundEnder.current = endRound
  }, [endRound])

  // The clock is playing and has reached the end of the section. Safe to call from every place that sees the end
  // (the 25 ms timer, the frame loop, the sheet's timer): the first call jumps back, and then the clock is no longer
  // past the end, so the others do nothing. A Learn round with steps left ends on its last step, not on the clock.
  const endRoundIfReached = useCallback(() => {
    const now = latestRef.current
    if (!now.looping || !clock.isPlaying) return
    // The waiter cannot let the clock pass a step that is not done, so only when no step is left does the clock decide.
    if (now.activity === 'learn' && now.waitSteps.length > 0 && !waiterDoneRef.current()) return
    if (clock.nowSeconds() < now.endLimit) return
    endRound()
  }, [clock, endRound, latestRef, waiterDoneRef])

  // A Watch or Learn run reached the end of the song. Once per run: every note nobody played is now missed, the run
  // is scored from the matcher's counts and compared with the best of this song, mode and hands (the better is kept),
  // and a good run makes the next one a step faster. The summary is read once, for both.
  const finishRun = useCallback(() => {
    if (activity !== 'watch' && activity !== 'learn') return
    finishMatching()
    if (scoreChecked.current) return
    scoreChecked.current = true
    const summary = readSummary()
    const now = latestRef.current
    const streak = nextStreak(now.mode, summary)
    // What the end of the run decided about the tempo: stepped up, or "once more", or nothing. Made once, here.
    const next = nextTempoAfterRun({
      percent: now.tempo.percent,
      auto: now.tempo.auto,
      changedByHand: changedByHand.current,
      mode: now.mode,
      summary,
      streak
    })
    const note = next === undefined ? onceMoreNote(now.tempo, now.mode, summary, streak, 'run') : applyStepUp(next, now.tempo.auto, 'run')
    // A run where no key was pressed is not scored: it is not saved as a 0% best.
    const score = keysPressed(summary) ? scoreRun(summary, activity, now.tempo.percent) : undefined
    if (score === undefined) {
      setResult(undefined)
    } else {
      // Only a run with at least 80% right notes can take the best slot; a weaker run is shown but never stored.
      const old = loadBest(appStorage(), song.id, activity, hands.choice)
      const isNew = meetsBestBar(score) && (old === undefined || isBetter(score, old))
      if (isNew) saveBest(appStorage(), song.id, score, hands.choice)
      // Name the bars with the most slips only when a note was missed or a key was wrong.
      const slips = summary.missed > 0 || summary.wrong > 0 ? slipBars(readSlipTimes(), measureStarts) : undefined
      // The other hand's best in this mode: when it is done, the next step after a full-speed run is both hands together.
      const otherChoice: HandChoice | undefined = hands.choice === 'right' ? 'left' : hands.choice === 'left' ? 'right' : undefined
      const otherBest = otherChoice === undefined ? undefined : loadBest(appStorage(), song.id, activity, otherChoice)
      const otherHandDone = otherBest !== undefined && otherBest.tempoPercent === 100 && meetsBestBar(otherBest)
      setResult({ score, best: isNew ? score : old, isNew, hands: hands.choice, stepNote: note, otherHandDone, auto: now.tempo.auto, slips })
    }
    if (next === undefined) setStepNote(note)
  }, [activity, song.id, hands.choice, finishMatching, readSummary, readSlipTimes, measureStarts, applyStepUp, latestRef, nextStreak, onceMoreNote])

  const onEnd = useCallback(() => {
    if (latestRef.current.looping) {
      endRoundIfReached()
      return
    }
    clock.pause()
    stopListening()
    finishRun()
    restartWaiter(practiceStart)
    setActivity('finished')
  }, [clock, practiceStart, stopListening, finishRun, restartWaiter, endRoundIfReached, latestRef])

  // A new run may be scored again.
  useEffect(() => {
    if (activity !== 'finished') scoreChecked.current = false
  }, [activity])

  // While the loop is on and the song moves, look for the end of the section 40 times a second.
  const loopWatching = looping && (activity === 'watch' || activity === 'learn' || activity === 'listen')
  useEffect(() => {
    if (!loopWatching) return
    const timer = setInterval(endRoundIfReached, 25)
    return () => clearInterval(timer)
  }, [loopWatching, endRoundIfReached])

  // Bar picks a tempo. A song that moves changes speed at once; Listen starts the engine song again from here.
  const changeTempo = useCallback(
    (percent: number) => {
      if (percent === tempo.percent) return
      const spd = speedOf(percent)
      // A finished run's result and advice belong to the old tempo: go back to the start, so nothing is stale.
      if (activity === 'finished') {
        setResult(undefined)
        backToStart()
      }
      startFresh()
      // After startFresh: the run in progress never steps the tempo up.
      changedByHand.current = true
      keepTempo({ percent, auto: tempo.auto })
      if (activity === 'listen' || activity === 'starting') {
        // Hold the clock where it is until the engine answers, then both go on at the new speed.
        restartListen(spd, songEventsPlan(engineTimed, DEFAULT_VELOCITY, spd, playedHands).events)
      } else {
        // Also when paused (a Learn step that waits for a key): the next play() uses the new speed.
        clock.setSpeed(spd)
      }
    },
    [tempo, activity, clock, engineTimed, playedHands, keepTempo, restartListen, backToStart, startFresh]
  )

  // Bar picks the hand to practise, or whether the other hand is heard in Listen. Remembered for this song.
  // A new hand starts the run again, like Restart song. In Listen the engine song starts again from the same place.
  const changeHands = useCallback(
    (next: HandsSetting) => {
      if (next.choice === hands.choice && next.other === hands.other) return
      keepHands(next)
      const listenAgain = (): void =>
        restartListen(speedRef.current, songEventsPlan(engineTimed, DEFAULT_VELOCITY, speedRef.current, engineHands(next.choice, next.other)).events)
      const listenRuns = activity === 'listen' || activity === 'starting'
      if (next.choice === hands.choice) {
        // Only the other hand's sound changed: it matters in Listen alone.
        if (listenRuns) listenAgain()
        return
      }
      startFresh()
      if (listenRuns) {
        listenAgain()
      } else {
        clock.pause()
        stopListening()
        clock.seek(beginFor(next.choice, loop))
        setRound(1)
        setActivity('idle')
      }
    },
    [hands, activity, clock, keepHands, engineTimed, beginFor, loop, stopListening, restartListen, speedRef, startFresh]
  )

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
        restartListen(speedRef.current, songEventsPlan(sectionTimed, DEFAULT_VELOCITY, speedRef.current, playedHands).events, listenStartFor(section))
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
    [barCount, loop, keepLoop, activity, clock, beginFor, hands.choice, measureStarts, endS, listenStartFor, timed, playedHands, stopListening, restartListen, speedRef, startFresh]
  )

  // "Loop these bars" on a finished run: the loop is set to the bars with the most slips, then the mode that ran starts
  // again. The start waits for the render after changeLoop, so Play along and Learn see the new section and a fresh state.
  const startAgain = useRef<ScoreMode | undefined>(undefined)
  const loopTheseBars = useCallback(
    (bars: SlipBars) => {
      if (activity !== 'finished' || result === undefined) return
      const next = clampLoop({ on: true, fromBar: bars.fromBar, toBar: bars.toBar }, barCount)
      // Nothing would change (so the song would not go idle and nothing would start): do nothing.
      if (next.on === loop.on && next.fromBar === loop.fromBar && next.toBar === loop.toBar) return
      startAgain.current = result.score.mode
      changeLoop(next)
    },
    [activity, result, barCount, loop, changeLoop]
  )
  useEffect(() => {
    if (activity !== 'idle' || startAgain.current === undefined) return
    const again = startAgain.current
    startAgain.current = undefined
    if (again === 'learn') learn()
    else watch()
  }, [activity, learn, watch])

  // The practised notes changed: the matcher and the waiter start again from the clock, with the new notes.
  // This runs after the render, so both hooks already hold the new notes. Marks and counts are wiped.
  const lastNotes = useRef(matchNotes)
  useEffect(() => {
    if (lastNotes.current === matchNotes) return
    lastNotes.current = matchNotes
    restartMatching(clock.nowSeconds())
    restartWaiter(clock.nowSeconds())
  }, [matchNotes, clock, restartMatching, restartWaiter])

  // While Listen plays, check the engine's position every second and move the clock if it drifted.
  useEffect(() => {
    if (!listening) return
    const timer = setInterval(() => {
      const mine = session.current
      const clockAtAsk = clock.nowSeconds()
      window.pianoLearner.song.position().then(
        (reply) => {
          if (!reply.ok || mine !== session.current || !clock.isPlaying) return
          const next = correction(clockAtAsk, reply.positionMs, undefined, speedRef.current)
          if (next !== undefined) clock.seek(next)
        },
        () => undefined
      )
    }, 1000)
    return () => clearInterval(timer)
  }, [listening, clock, speedRef])

  // The counts belong to Watch and Learn.
  const showMatch = (mode === 'watch' || mode === 'learn') && activity !== 'idle' && activity !== 'starting' && activity !== 'listen'
  // The score shows only at the end of a whole run (not a loop round), for the mode that ran.
  const shownResult = activity === 'finished' && !looping && result !== undefined && result.score.mode === mode ? result : undefined
  // In a loop the line starts with the round number. Listen counts no notes, so it shows the round number alone.
  const listenRound = looping && mode === 'listen' && activity !== 'idle' && activity !== 'paused' ? `Round ${round}` : ''
  // The song is stopped at a note and names the keys it waits for. This line then replaces "Playing: it waits for you."
  const learnWaiting = waitForKey.holding && activity === 'learn'

  return {
    clock, activity, view, matching, waitForKey, stepNote, started, blocked, round, shownResult, showMatch, listenRound,
    learnWaiting, listen, watch, learn, pause, backToStart, onEnd, changeTempo, changeHands, changeLoop, loopTheseBars
  }
}
