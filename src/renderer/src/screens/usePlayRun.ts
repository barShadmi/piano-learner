import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { MidiEvent } from '../../../shared/audio'
import type { RunDetail, RunInput } from '../../../shared/history'
import { appStorage } from '../appStorage'
import { useLatest } from '../useLatest'
import { engineHands, type HandChoice, type HandsSetting } from '../../../shared/hands'
import { clampLoop } from '../../../shared/loop'
import { speedOf } from '../../../shared/tempo'
import type { Song } from '../../../shared/song'
import { SongClock } from '../falling/clock'
import { DEFAULT_VELOCITY, songEventsPlan } from '../falling/songEvents'
import { keysPressed, playView, type Activity } from './playState'
import { isLeadInKey, learnRestartOffsetS, type Mode } from '../../../shared/practice'
import { belowSixty, isBetter, loadBest, meetsBestBar, saveBest, scoreRun, type RunResult, type ScoreMode, type StepAction } from '../../../shared/score'
import { slipBars, type SlipBars } from '../../../shared/slips'
import { listenLoop, useListenEngine } from './useListenEngine'
import { useBackingHand } from './useBackingHand'
import { useClicks } from './useClicks'
import { useLoopRounds } from './useLoopRounds'
import { useMatching } from './useMatching'
import { useWaitForKey } from './useWaitForKey'
import type { PlaySettings } from './usePlaySettings'

// The history (the database) keeps every scored run. The screen never waits for it: a missing API, a refused row or an error
// is ignored, and the run is still shown as before. Gives the id of the saved run, else undefined.
async function recordRun(run: RunInput): Promise<number | undefined> {
  try {
    return await window.pianoLearner?.history?.addRun(run)
  } catch {
    // Ignored on purpose: the history is a record, not part of the run.
    return undefined
  }
}

/** Which control a next-step button changes, in the order focus should go: hands, else speed, else the mode. Nothing when it changes nothing. */
export type StepChange = 'hands' | 'tempo' | 'mode'
export function stepChange(action: StepAction, now: { hands: HandChoice; percent: number; mode: ScoreMode }): StepChange | undefined {
  if (action.hands !== undefined && action.hands !== now.hands) return 'hands'
  if (action.tempoPercent !== undefined && action.tempoPercent !== now.percent) return 'tempo'
  if (action.mode !== undefined && action.mode !== now.mode) return 'mode'
  return undefined
}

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
    tempo, speed, speedRef, windowS, hands, loop, playedHands, barCount, measureStarts, looping, endLimit,
    engineTimed, plan, span, matchNotes, otherNotes, waitSteps, beginFor, practiceStart, listenStart,
    keepTempo, keepHands, allMatchNotes
  } = settings
  const songEvents = plan.events
  const [clock] = useState(() => {
    const c = new SongClock()
    c.seek(practiceStart)
    return c
  })
  // The score of the Watch or Learn run that just reached the end of the song, and the best line that goes with it.
  const [result, setResult] = useState<RunResult | undefined>(undefined)
  // The saved run that belongs to `result` (known a moment after the run ends), for the "Replay this run" link.
  const [savedRun, setSavedRun] = useState<{ result: RunResult; id: number } | undefined>(undefined)
  const scoreChecked = useRef(false)
  // False once the screen is gone, so a late answer from the history sets nothing.
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  // The run that just finished had no key pressed: it has no score, and the finish line says so. Set by every finish, so it is never stale while 'finished'.
  const [noKeys, setNoKeys] = useState(false)
  const [started, setStarted] = useState(false)
  // Learn or Play along was pressed with no piano connected: nothing started, and the status says why.
  const [blocked, setBlocked] = useState<'watch' | 'learn' | undefined>(undefined)
  const [round, setRound] = useState(1)
  // Restart song stopped a run part-way: it is not saved. Cleared as soon as anything starts again.
  const [abandoned, setAbandoned] = useState(false)

  // What the song is doing. `listening` is true while the engine is meant to be playing the song.
  const [activity, setActivity] = useState<Activity>('idle')
  const listening = activity === 'listen'
  // The mode that ran last, so a paused song keeps its button looking on.
  const [mode, setMode] = useState<Mode | undefined>(undefined)
  // The newest values, read by timers and by the waiter, which can run before the next render. `roundEnder` is the
  // end-of-round step (set below, once everything it needs exists).
  const latestRef = useLatest({ activity, mode, tempo, looping, endLimit, practiceStart, listenStart, waitSteps, songEvents })
  const roundEnder = useRef<() => void>(() => undefined)
  // Learn: a right key was pressed before its note reached the keys. The status line says so once per run:
  // 'showing' until the step is done, then 'said' (never again) until Learn stops.
  const [early, setEarly] = useState<'none' | 'showing' | 'said'>('none')
  const [earlyActivity, setEarlyActivity] = useState(activity)
  if (earlyActivity !== activity) {
    setEarlyActivity(activity)
    if (activity !== 'learn') setEarly('none')
  }
  const earlyHint = early === 'showing'
  if (abandoned && activity !== 'idle') setAbandoned(false)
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
  const { restart: restartMatching, finish: finishMatching, readSummary, readSlipTimes, readDetail } = matching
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
      setEarly((prev) => (prev === 'showing' ? 'said' : prev))
      // A Learn round ends when the last step of the section is done.
      const now = latestRef.current
      const lastStep = now.waitSteps[now.waitSteps.length - 1]
      if (now.looping && now.activity === 'learn' && lastStep !== undefined && atS >= lastStep.startS - 1e-6) roundEnder.current()
    },
    onKey: (pitch, ok, atS, counts) => {
      // A key of the step that is too early to count (more than 0.3 s) is neither right nor wrong: no mark.
      // A wrong key in the lead-in (before the first waited note of this hand) asks nothing of Bar yet: not counted.
      if (!ok) {
        if (!isLeadInKey(latestRef.current.waitSteps, atS, windowS)) matching.wrong(pitch, atS)
      }
      else if (counts) matching.rightKey(pitch)
      else setEarly((prev) => (prev === 'none' ? 'showing' : prev))
    }
  })
  const { restart: restartWaiter, isDone: waiterDone } = waitForKey
  const waiterDoneRef = useLatest(waiterDone)
  // The engine song of Listen (useListenEngine): start, stop, restart, and the position check.
  const { heard, silentLast, stopListening, startListening, restartListen } = useListenEngine({
    clock, listening, speedRef, restartMatching, restartWaiter, setActivity, setMode
  })

  // The other hand as a backing track while Bar practises one hand and hears the other (Learn and Play along). It uses the
  // engine's one song, so it never runs together with Listen: it stops when Listen starts (see `listen`).
  const otherHand: HandChoice | undefined = hands.choice === 'right' ? 'left' : hands.choice === 'left' ? 'right' : undefined
  const backingEvents = useMemo(
    () => (otherHand === undefined ? [] : songEventsPlan(engineTimed, DEFAULT_VELOCITY, speed, otherHand).events),
    [engineTimed, speed, otherHand]
  )
  // Play along with a loop: the engine repeats the section by itself, from where the clock starts each round. A round that
  // starts in the lead-in (before 0) cannot be repeated by the engine, so the backing starts again at each round instead.
  const backingLoop = useMemo(
    () => (activity === 'watch' && looping && practiceStart >= 0 ? listenLoop(practiceStart, span.endS, speed) : undefined),
    [activity, looping, practiceStart, span, speed]
  )
  // Learn plays the backing one step at a time: the start of each step Bar waits for.
  const stepStarts = useMemo(() => waitSteps.map((step) => step.startS), [waitSteps])
  // Bumped by watch() and learn(), which stop the engine song: the backing then starts again.
  const [backingRestart, setBackingRestart] = useState(0)
  const backingOn = otherHand !== undefined && hands.other === 'hear'
  const { stopBacking, unavailable: backingUnavailable } = useBackingHand({
    clock, activity, enabled: backingOn, holding: waitForKey.holding, speed,
    events: backingEvents, loop: backingLoop, round, stepStarts, restartKey: backingRestart
  })

  // The count-in and the metronome clicks (the native engine plays them; they never touch the engine song).
  const { clickSettings, setCountIn, setMetronome, startWithCountIn, stopClicks, inCountIn } = useClicks({ clock, settings, song, activity, round })

  // The end of a round, the loop and the clean-round count (useLoopRounds).
  const { stepNote, startFresh, tempoChangedByHand, settleTempo, endRound, endRoundIfReached, changeLoop } = useLoopRounds({
    settings, clock, latestRef, activity, waiterDone: waiterDoneRef, restartListen, stopListening, stopClicks, setActivity, setRound,
    restart: { matching: restartMatching, waiter: restartWaiter, finishMatching, readSummary }
  })
  // The waiter ends a Learn round on its last step through this.
  useEffect(() => {
    roundEnder.current = endRound
  }, [endRound])

  const listen = useCallback(() => {
    // Already listening: nothing to do.
    if (activity === 'listen') return
    setStarted(true)
    setBlocked(undefined)
    startFresh()
    // Listen plays both hands itself: the backing goes first, so its stop never reaches the engine after Listen's song.
    stopBacking()
    stopClicks()
    if (!(activity === 'paused' && mode === 'listen')) setRound(1)
    // Listen plays the other hand too, so it starts from the beginning of the song (or the section), not the practice start.
    // After the end it begins again.
    if (activity === 'idle' || clock.nowSeconds() >= endLimit) clock.seek(listenStart)
    // With the loop on the engine repeats the section by itself (the events are the section's notes).
    startListening(speed, songEvents, looping ? listenLoop(listenStart, span.endS, speed) : undefined)
  }, [activity, mode, clock, listenStart, endLimit, speed, songEvents, looping, span, startListening, startFresh, stopBacking, stopClicks])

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
    setBackingRestart((n) => n + 1)
    setActivity('watch')
    setMode('watch')
    // A paused Watch carries on, unless it was paused anywhere inside the count-in: that is a fresh start.
    const resuming = activity === 'paused' && mode === 'watch' && clock.nowSeconds() >= practiceStart - 1e-6 && !inCountIn()
    if (activity === 'paused' && mode === 'watch' && !resuming) clock.seek(practiceStart)
    // After the end, Watch begins again from the lead-in.
    if (clock.nowSeconds() >= endLimit || clock.nowSeconds() < practiceStart) clock.seek(practiceStart)
    // A new Watch starts the counting again. Resuming a paused Watch carries on.
    if (!resuming) {
      // With the count-in on the clock starts a bar of clicks early; the matcher and the waiter start from there.
      // Only a true fresh start counts in: switching from Listen (or any mid-song place) carries on from the clock.
      const countInS = clock.nowSeconds() <= practiceStart + 1e-6 ? startWithCountIn(true) : undefined
      if (countInS !== undefined) clock.seek(countInS)
      restartMatching(clock.nowSeconds())
      // Playing the same mode again straight after a finished run keeps the count of clean rounds.
      startFresh({ keepStreak: activity === 'finished' && mode === 'watch' })
      setRound(1)
    }
    restartWaiter(clock.nowSeconds())
    clock.play(speed)
  }, [activity, heard, mode, clock, speed, practiceStart, endLimit, stopListening, restartMatching, restartWaiter, pianoConnected, startFresh, startWithCountIn, inCountIn])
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
    setBackingRestart((n) => n + 1)
    setActivity('learn')
    setMode('learn')
    // A paused Learn waits at the same step, unless it was paused anywhere inside the count-in: that is a fresh start.
    const resuming = activity === 'paused' && mode === 'learn' && clock.nowSeconds() >= practiceStart - 1e-6 && !inCountIn()
    if (activity === 'paused' && mode === 'learn' && !resuming) clock.seek(practiceStart)
    if (clock.nowSeconds() >= endLimit || clock.nowSeconds() < practiceStart) clock.seek(practiceStart)
    // A new Learn starts again.
    if (!resuming) {
      // With the count-in on the clock starts a bar of clicks early (Learn has no metronome). Only a true fresh start counts in.
      const countInS = clock.nowSeconds() <= practiceStart + 1e-6 ? startWithCountIn() : undefined
      if (countInS !== undefined) clock.seek(countInS)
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
  }, [activity, mode, clock, speed, practiceStart, endLimit, windowS, stopListening, restartMatching, restartWaiter, waitForKey.holding, pianoConnected, startFresh, startWithCountIn, inCountIn])
  const view = playView({ activity, reason: heard, mode, silentEnd: silentLast, otherHandPlays: backingOn && backingEvents.length > 0 && !backingUnavailable })
  const pause = useCallback(() => {
    if (view.pauseDisabled) return
    clock.pause()
    stopListening()
    stopClicks(true)
    setActivity('paused')
  }, [view.pauseDisabled, clock, stopListening, stopClicks])
  const backToStart = useCallback(() => {
    clock.pause()
    stopListening()
    stopClicks()
    clock.seek(practiceStart)
    restartMatching(practiceStart)
    restartWaiter(practiceStart)
    startFresh()
    setRound(1)
    setActivity('idle')
  }, [clock, practiceStart, stopListening, stopClicks, restartMatching, restartWaiter, startFresh])
  // The Restart song button. A Play along or Learn run that is part-way (running or paused) is dropped and never saved, and the
  // status line says so until the next run starts. A loop round is not a whole run, and Listen has no score, so neither says it.
  const restart = useCallback(() => {
    const now = latestRef.current
    const partWay = (now.activity === 'watch' || now.activity === 'learn' || (now.activity === 'paused' && (now.mode === 'watch' || now.mode === 'learn'))) && !now.looping
    backToStart()
    setAbandoned(partWay)
  }, [latestRef, backToStart])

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
    // What the end of the run decided about the tempo: stepped up, or "once more", or nothing. Made once, here.
    const { note } = settleTempo(summary, 'run')
    // A run where no key was pressed is not scored: it is not saved as a 0% best.
    const score = keysPressed(summary) ? scoreRun(summary, activity, now.tempo.percent) : undefined
    setNoKeys(!keysPressed(summary))
    if (score === undefined) {
      setResult(undefined)
    } else {
      // The replay's detail is read at once; a failure here never stops the run being shown.
      let detail: RunDetail | undefined
      try {
        detail = readDetail(activity !== 'learn')
      } catch {
        detail = undefined
      }
      const saving = recordRun({ songId: song.id, mode: score.mode, hands: hands.choice, tempoPercent: score.tempoPercent, score, detail })
      // Only a run with at least 80% right notes can take the best slot; a weaker run is shown but never stored.
      const old = loadBest(appStorage(), song.id, activity, hands.choice)
      const isNew = meetsBestBar(score) && (old === undefined || isBetter(score, old))
      if (isNew) saveBest(appStorage(), song.id, score, hands.choice)
      // Name the bars with the most slips only when a note was missed or a key was wrong.
      // A run with under 60% of the notes right names none: the one-hand step is the advice then.
      const found = (summary.missed > 0 || summary.wrong > 0) && !belowSixty(score) ? slipBars(readSlipTimes(), measureStarts) : undefined
      const beatsPerBar = found === undefined ? undefined : song.measures[found.fromBar - 1]?.timeSignature.beats
      const slips = found === undefined || beatsPerBar === undefined ? found : { ...found, beatsPerBar }
      // The other hand's best in this mode: when it is done, the next step after a full-speed run is both hands together.
      const otherChoice: HandChoice | undefined = hands.choice === 'right' ? 'left' : hands.choice === 'left' ? 'right' : undefined
      const otherBest = otherChoice === undefined ? undefined : loadBest(appStorage(), song.id, activity, otherChoice)
      const otherHandDone = otherBest !== undefined && otherBest.tempoPercent === 100 && meetsBestBar(otherBest)
      const handNotes = {
        right: allMatchNotes.filter((n) => n.hand === 'right').length,
        left: allMatchNotes.filter((n) => n.hand === 'left').length
      }
      const made: RunResult = { score, best: isNew ? score : old, isNew, hands: hands.choice, stepNote: note, otherHandDone, auto: now.tempo.auto, slips, handNotes }
      setResult(made)
      void saving.then((id) => {
        if (id !== undefined && mounted.current) setSavedRun({ result: made, id })
      })
    }
  }, [activity, song.id, song.measures, hands.choice, finishMatching, readSummary, readSlipTimes, readDetail, measureStarts, latestRef, settleTempo, allMatchNotes])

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
      tempoChangedByHand()
      // A count-in still clicking at the old speed would be out of step: stop it. The run itself goes on.
      stopClicks()
      keepTempo({ percent, auto: tempo.auto })
      if (activity === 'listen' || activity === 'starting') {
        // Hold the clock where it is until the engine answers, then both go on at the new speed.
        restartListen(spd, songEventsPlan(engineTimed, DEFAULT_VELOCITY, spd, playedHands).events, undefined, looping ? listenLoop(listenStart, span.endS, spd) : undefined)
      } else {
        // Also when paused (a Learn step that waits for a key): the next play() uses the new speed.
        clock.setSpeed(spd)
      }
    },
    [tempo, activity, clock, engineTimed, playedHands, looping, listenStart, span, keepTempo, restartListen, backToStart, tempoChangedByHand, stopClicks]
  )

  // Bar picks the hand to practise, or whether the other hand is heard in Listen. Remembered for this song.
  // A new hand starts the run again, like Restart song. In Listen the engine song starts again from the same place.
  const changeHands = useCallback(
    (next: HandsSetting) => {
      if (next.choice === hands.choice && next.other === hands.other) return
      keepHands(next)
      const listenAgain = (): void =>
        restartListen(speedRef.current, songEventsPlan(engineTimed, DEFAULT_VELOCITY, speedRef.current, engineHands(next.choice, next.other)).events, undefined, looping ? listenLoop(listenStart, span.endS, speedRef.current) : undefined)
      const listenRuns = activity === 'listen' || activity === 'starting'
      if (next.choice === hands.choice) {
        // Only the other hand's sound changed: it matters in Listen alone.
        if (listenRuns) listenAgain()
        return
      }
      startFresh()
      // A count-in in progress never clicks over the new hand's run.
      stopClicks()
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
    [hands, activity, clock, keepHands, engineTimed, beginFor, loop, looping, listenStart, span, stopListening, restartListen, speedRef, startFresh, stopClicks]
  )

  // The result card's loop button on a finished run: the loop is set to the bars with the most slips, then the mode that ran starts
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
  // The next-step button on a finished run: hands, tempo and mode are set together and that mode starts again. The tempo
  // and hands handlers start the count of clean rounds again; the start waits for the render, like the result card's loop button.
  const applyStep = useCallback(
    (action: StepAction): StepChange | undefined => {
      if (activity !== 'finished' || result === undefined) return undefined
      const changed = stepChange(action, { hands: hands.choice, percent: tempo.percent, mode: result.score.mode })
      if (changed === undefined) return undefined
      const nextHands = action.hands ?? hands.choice
      const nextPercent = action.tempoPercent ?? tempo.percent
      const nextMode = action.mode ?? result.score.mode
      startAgain.current = nextMode
      // The tempo first: on a finished run it goes back to the start of the OLD hand. The hands change comes last, so its
      // seek to the first note of the NEW hand is the one that stays.
      if (nextPercent !== tempo.percent) changeTempo(nextPercent)
      if (nextHands !== hands.choice) changeHands({ choice: nextHands, other: hands.other })
      // Only the mode changes: nothing above leaves the finished run, so go back to the start and the effect below starts it.
      else if (nextPercent === tempo.percent) backToStart()
      return changed
    },
    [activity, result, hands, tempo.percent, changeHands, changeTempo, backToStart]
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

  // The counts belong to Watch and Learn.
  const showMatch = (mode === 'watch' || mode === 'learn') && activity !== 'idle' && activity !== 'starting' && activity !== 'listen'
  // The score shows only at the end of a whole run (not a loop round), for the mode that ran.
  const shownResult = activity === 'finished' && !looping && result !== undefined && result.score.mode === mode ? result : undefined
  const replayRunId = shownResult !== undefined && savedRun?.result === shownResult ? savedRun.id : undefined
  // In a loop the line starts with the round number. Listen counts no notes, so it shows the round number alone.
  const listenRound = looping && mode === 'listen' && activity !== 'idle' && activity !== 'paused' ? `Round ${round}` : ''
  // The song is stopped at a note and names the keys it waits for. This line then replaces "Playing: it waits for you."
  const learnWaiting = waitForKey.holding && activity === 'learn'
  // The finish of a Play along or Learn run in which no key was pressed.
  const noKeysPlayed = activity === 'finished' && noKeys && (mode === 'watch' || mode === 'learn')

  return {
    clock, activity, view, matching, waitForKey, stepNote, started, blocked, round, shownResult, replayRunId, showMatch, listenRound,
    earlyHint, learnWaiting, noKeysPlayed, abandoned, clickSettings, setCountIn, setMetronome, listen, watch, learn, pause, backToStart, restart, onEnd, changeTempo, changeHands, changeLoop, loopTheseBars, applyStep
  }
}
