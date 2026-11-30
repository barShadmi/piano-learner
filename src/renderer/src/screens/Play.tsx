import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { MidiEvent, MidiStatusReply } from '../../../shared/audio'
import { loadLayout, saveLayout, type PlayLayout } from '../../../shared/layout'
import { engineHands, filterNotes, loadHands, practised, saveHands, type HandChoice, type HandsSetting } from '../../../shared/hands'
import { fingerSong } from '../../../shared/fingering'
import { clearFingers, loadFingers, saveFingers, setFinger, type FingerMap } from '../../../shared/fingers'
import { clampLoop, inSection, loadLoop, loopSpan, saveLoop, type LoopSetting } from '../../../shared/loop'
import { matchNotesFor } from '../../../shared/matching'
import { stepsFor } from '../../../shared/waitForKey'
import { faster, hasSavedTempo, loadTempo, saveTempo, slower, speedOf, TEMPO_STEPS, type TempoStorage } from '../../../shared/tempo'
import { validateSong, type Finger, type Hand, type Song } from '../../../shared/song'
import sampleJson from '../../../shared/song/samples/canon-opening.json'
import { SongClock } from '../falling/clock'
import FallingNotes from '../falling/FallingNotes'
import { correction } from '../falling/follow'
import { DEFAULT_VELOCITY, songEventsPlan } from '../falling/songEvents'
import { measureStartSeconds, songLengthSeconds, songNotesInSeconds } from '../falling/songTime'
import { mergeLit } from '../keyboard/lit'
import { applyEvents, keysDownLine, type KeysState } from '../keyboard/keysDown'
import Keyboard from '../keyboard/Keyboard'
import { handZones } from '../keyboard/zones'
import SheetView from '../sheet/SheetView'
import styles from './Play.module.css'
import { engineStart, FIRST_TIME_LINE, firstTimeShown, keysPressed, leadInEnd, loopLeadStartS, loopLegend, noPianoText, nextTempoAfterRun, playView, practiceStartS, soundIsRunning, SOUND_OFF, stepUpText, waitingText, type Activity, type Mode } from './playState'
import FingersMenu from './FingersMenu'
import HandsMenu from './HandsMenu'
import LoopMenu from './LoopMenu'
import { bestText, isBetter, loadBest, saveBest, scoreRun, scoreText, type RunScore } from '../../../shared/score'
import { pianoLine } from './soundText'
import { matchStatusText, useMatching } from './useMatching'
import { useWaitForKey } from './useWaitForKey'

// Nothing is down and the pedal is up. One object, so setting it again changes nothing.
const NOTHING_DOWN: KeysState = { down: new Set(), pedal: false }

// The song starts 2 seconds before its first note so the first notes can be seen falling in.
const LEAD_IN_S = 2
// With a score on the screen the status keeps to these few words, so the score lines have the room.
const SONG_FINISHED = 'Song finished.'
const NO_SONG_LIT: ReadonlyMap<number, Hand> = new Map()
const NO_SONG_FINGERS: ReadonlyMap<number, Finger> = new Map()

// The bundled sample song, checked once. Used when there is no song id in the route.
const sampleCheck = validateSong(sampleJson)
const SAMPLE: Song | undefined = sampleCheck.ok ? sampleCheck.song : undefined

// The browser's storage, or a stand-in that remembers nothing when it cannot be reached.
function tempoStorage(): TempoStorage {
  try {
    return window.localStorage
  } catch {
    return { getItem: () => null, setItem: () => undefined }
  }
}

// Whether Bar has saved a tempo or a hands choice for this song. Hands are stored under hands:<songId> (shared/hands.ts).
function hasSavedSetting(songId: string): boolean {
  if (hasSavedTempo(tempoStorage(), songId)) return true
  try {
    return tempoStorage().getItem(`hands:${songId}`) !== null
  } catch {
    return false
  }
}

type Loaded =
  | { kind: 'loading' }
  | { kind: 'ready'; song: Song }
  | { kind: 'missing'; message: string }

// The Play screen. With a song id it loads that song from the library; without one it plays the sample.
export default function Play({ songId }: { songId?: string }) {
  const [loaded, setLoaded] = useState<Loaded>(() => {
    if (songId !== undefined) return { kind: 'loading' }
    return SAMPLE ? { kind: 'ready', song: SAMPLE } : { kind: 'missing', message: 'The sample song could not be loaded.' }
  })

  useEffect(() => {
    if (songId === undefined) return
    let cancelled = false
    const show = (next: Loaded): void => {
      if (!cancelled) setLoaded(next)
    }
    window.pianoLearner.songs.get(songId).then(
      (reply) => show(reply.ok ? { kind: 'ready', song: reply.song } : { kind: 'missing', message: reply.error }),
      () => show({ kind: 'missing', message: 'This song could not be found.' })
    )
    return () => {
      cancelled = true
    }
  }, [songId])

  return (
    <main className={styles.screen}>
      {loaded.kind === 'ready' ? null : <Header title="Play" />}
      {loaded.kind === 'loading' ? (
        <p className={styles.statusLine} role="status">
          Loading the song…
        </p>
      ) : null}
      {loaded.kind === 'missing' ? (
        <p className={styles.statusLine} role="status">
          {loaded.message}
        </p>
      ) : null}
      {loaded.kind === 'ready' ? <PlaySong key={loaded.song.id} song={loaded.song} /> : null}
    </main>
  )
}

// The title, the song's own controls (the tempo, once the song is loaded) and the way back.
// The tempo sits here because this row is already 44 px high: it costs the falling notes nothing.
function Header({ title, loaded = false, children }: { title: string; loaded?: boolean; children?: ReactNode }) {
  return (
    <div className={styles.header}>
      <h1 className={styles.title} id="play-title" title={loaded ? title : undefined}>
        {title}
      </h1>
      {children}
      <a href="#/" className={`button button-secondary ${styles.back}`}>
        Back to your songs
      </a>
    </div>
  )
}

// A dot at the left edge of the button that is on. It sits in the padding, so the word stays centred and the
// buttons never move. The pressed state is also in aria-pressed.
function Dot({ on }: { on: boolean }) {
  return on ? (
    <span aria-hidden="true" className={styles.dot}>
      ●
    </span>
  ) : null
}

// One song on the Play screen: the piano status, the song controls, the falling notes and the keyboard.
// It is keyed by song id, so each song starts with its own clock.
function PlaySong({ song }: { song: Song }) {
  // Bar's own finger choices, remembered per song. They change only what is drawn (the fingers on the falling notes
  // and in the Fingers panel). Everything that decides a run (the clock, the matcher, the waiter, the engine song)
  // reads `timed`, which is built from the song alone and so keeps the same identity when a finger changes.
  const [overrides, setOverrides] = useState<FingerMap>(() => loadFingers(tempoStorage(), song.id))
  const fingered = useMemo(() => fingerSong(song, overrides), [song, overrides])
  const timed = useMemo(() => songNotesInSeconds(song), [song])
  const fingeredTimed = useMemo(() => songNotesInSeconds(fingered), [fingered])
  // The tempo (percent of the written speed) and the step-up box, remembered per song.
  const [tempo, setTempo] = useState(() => loadTempo(tempoStorage(), song.id))
  const speed = speedOf(tempo.percent)
  // The newest speed, for timers and answers that arrive after a tempo change but before the next render.
  const speedRef = useRef(speed)
  // True when Bar changed the tempo during this run: the run then never steps the tempo up.
  const changedByHand = useRef(false)
  // "Nice run. Next time: 70% speed." after a step-up, until the next run or tempo change.
  const [stepNote, setStepNote] = useState<string | undefined>(undefined)
  // The score of the Watch or Learn run that just reached the end of the song, and the best line that goes with it.
  const [result, setResult] = useState<{ score: RunScore; best: RunScore; isNew: boolean; hands: HandChoice } | undefined>(undefined)
  const scoreChecked = useRef(false)
  // Which hand Bar practises, and whether the other hand is heard in Listen. Remembered per song.
  const [hands, setHands] = useState<HandsSetting>(() => loadHands(tempoStorage(), song.id))
  // The first-time line: shown until the song has a saved setting or Bar has started a run (see firstTimeShown).
  const [savedSetting, setSavedSetting] = useState(() => hasSavedSetting(song.id))
  const [started, setStarted] = useState(false)
  // Learn or Play along was pressed with no piano connected: nothing started, and the status says why.
  const [blocked, setBlocked] = useState<'watch' | 'learn' | undefined>(undefined)
  const playedHands = engineHands(hands.choice, hands.other)
  const startS = timed.notes.length > 0 ? timed.notes[0].startS - LEAD_IN_S : 0
  const endS = useMemo(() => songLengthSeconds(song), [song])
  // The loop: a range of whole bars that plays again and again, remembered per song. `pass` counts the rounds.
  const barCount = song.measures.length
  const measureStarts = useMemo(() => measureStartSeconds(song), [song])
  const [loop, setLoop] = useState<LoopSetting>(() => loadLoop(tempoStorage(), song.id, barCount))
  const looping = loop.on
  const [pass, setPass] = useState(1)
  const { fromBar, toBar } = loop
  const span = useMemo(() => loopSpan({ on: true, fromBar, toBar }, measureStarts, endS), [fromBar, toBar, measureStarts, endS])
  // While the loop is on the clock never goes past the end of the section.
  const endLimit = looping ? span.endS : endS
  // Listen sends only the section to the engine while the loop is on, so the bar after it is never heard.
  const engineTimed = useMemo(() => (looping ? { ...timed, notes: inSection(timed.notes, span) } : timed), [timed, looping, span])
  // What the falling notes draw: the same notes and times as `engineTimed`, with the fingers.
  const shownTimed = useMemo(() => (looping ? { ...fingeredTimed, notes: inSection(fingeredTimed.notes, span) } : fingeredTimed), [fingeredTimed, looping, span])
  const plan = useMemo(() => songEventsPlan(engineTimed, DEFAULT_VELOCITY, speed, playedHands), [engineTimed, speed, playedHands])
  const songEvents = plan.events
  const allMatchNotes = useMemo(() => matchNotesFor(song, timed), [song, timed])
  // Watch and Learn ask only for the practised hand's notes (and, in a loop, only the section's). The other hand's notes still fall, faded.
  const handNotes = useMemo(() => filterNotes(allMatchNotes, hands.choice), [allMatchNotes, hands.choice])
  const matchNotes = useMemo(() => (looping ? inSection(handNotes, span) : handNotes), [handNotes, looping, span])
  const otherNotes = useMemo(() => allMatchNotes.filter((n) => !practised(n.hand, hands.choice)), [allMatchNotes, hands.choice])
  const fadedHand: Hand | undefined = hands.choice === 'right' ? 'left' : hands.choice === 'left' ? 'right' : undefined
  // The range each practised hand plays in the notes the falling notes show (the loop section when the loop is on).
  const zones = useMemo(() => handZones(shownTimed.notes, fadedHand), [shownTimed, fadedHand])
  const waitSteps = useMemo(() => stepsFor(matchNotes), [matchNotes])
  // Where Watch and Learn begin for a hand choice and a loop: the first note Bar must play (with both hands this is
  // startS), or one second before the section (the normal lead-in when the section starts with the song).
  const beginFor = useCallback(
    (choice: HandChoice, setting: LoopSetting): number => {
      const hand = filterNotes(allMatchNotes, choice)
      if (!setting.on) return practiceStartS(hand, LEAD_IN_S, startS)
      const section = loopSpan(setting, measureStarts, endS)
      return loopLeadStartS(section.startS, inSection(hand, section), LEAD_IN_S, startS)
    },
    [allMatchNotes, measureStarts, endS, startS]
  )
  const practiceStart = useMemo(() => beginFor(hands.choice, loop), [beginFor, hands.choice, loop])
  // Listen plays both hands, so it begins at the first note of either hand.
  const listenStartFor = useCallback(
    (section: { startS: number; endS: number }): number =>
      loopLeadStartS(section.startS, inSection(allMatchNotes, section), LEAD_IN_S, startS),
    [allMatchNotes, startS]
  )
  const listenStart = useMemo(() => (looping ? listenStartFor(span) : startS), [looping, listenStartFor, span, startS])

  // undefined until the first answer from the main process.
  const [piano, setPiano] = useState<MidiStatusReply | undefined>(undefined)
  const pianoConnected = piano?.ok === true && piano.status.connected
  const [keys, setKeys] = useState<KeysState>(NOTHING_DOWN)
  const [songLit, setSongLit] = useState<ReadonlyMap<number, Hand>>(NO_SONG_LIT)
  const [songFingers, setSongFingers] = useState<ReadonlyMap<number, Finger>>(NO_SONG_FINGERS)
  const onSounding = useCallback((byPitch: ReadonlyMap<number, Hand>, fingers: ReadonlyMap<number, Finger>): void => {
    setSongLit(byPitch)
    setSongFingers(fingers)
  }, [])
  // What fills the area above the keyboard: the falling notes (the default), the sheet, or both. Remembered per song.
  const [layout, setLayout] = useState<PlayLayout>(() => loadLayout(tempoStorage(), song.id))
  const fallingShown = layout !== 'sheet'
  const sheetShown = layout !== 'falling'
  const [clock] = useState(() => {
    const c = new SongClock()
    c.seek(practiceStart)
    return c
  })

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
  // The newest values, read by timers and by the waiter, which can run before the next render. `passEnder` is the
  // end-of-pass step (set below, once everything it needs exists).
  const latest = useRef({ activity, mode, tempo, looping, endLimit, practiceStart, listenStart, waitSteps, songEvents })
  useEffect(() => {
    latest.current = { activity, mode, tempo, looping, endLimit, practiceStart, listenStart, waitSteps, songEvents }
  })
  const passEnder = useRef<() => void>(() => undefined)
  // Watch and Learn: compare the keys Bar plays with the song. It listens to the same key events; it makes no sound.
  const subscribeMidi = useCallback(
    (callback: (events: readonly MidiEvent[]) => void) => window.pianoLearner.midi.onEvents(callback),
    []
  )
  const matching = useMatching({ notes: matchNotes, others: otherNotes, clock, subscribe: subscribeMidi, active: activity === 'watch' || activity === 'learn',
    // Learn does not match raw key presses: the waiter decides which keys are right (see useWaitForKey).
    raw: activity !== 'learn'
  })
  const { restart: restartMatching, finish: finishMatching, readSummary } = matching
  // Learn: the song stops at each note or chord until its keys are pressed. The held keys come from `keys.down`.
  const waitForKey = useWaitForKey({
    steps: waitSteps,
    clock,
    subscribe: subscribeMidi,
    keysDown: keys.down,
    active: activity === 'learn',
    onStepDone: (pitches, atS) => {
      matching.credit(pitches, atS)
      // A Learn pass ends when the last step of the section is done.
      const now = latest.current
      const lastStep = now.waitSteps[now.waitSteps.length - 1]
      if (now.looping && now.activity === 'learn' && lastStep !== undefined && atS >= lastStep.startS - 1e-6) passEnder.current()
    },
    onKey: (pitch, ok, atS, counts) => {
      // A key of the step that is too early to count (more than 0.3 s) is neither right nor wrong: no mark.
      if (!ok) matching.wrong(pitch, atS)
      else if (counts) matching.rightKey(pitch)
    }
  })
  const { restart: restartWaiter, isDone: waiterDone } = waitForKey
  const waiterDoneRef = useRef(waiterDone)
  useEffect(() => {
    waiterDoneRef.current = waiterDone
  }, [waiterDone])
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

  const listen = useCallback(() => {
    // Already listening: nothing to do.
    if (activity === 'listen') return
    setStarted(true)
    setBlocked(undefined)
    changedByHand.current = false
    setStepNote(undefined)
    if (!(activity === 'paused' && mode === 'listen')) setPass(1)
    // Listen plays the other hand too, so it starts from the beginning of the song (or the section), not the practice start.
    // After the end it begins again.
    if (activity === 'idle' || clock.nowSeconds() >= endLimit) clock.seek(listenStart)
    startListening(speed, songEvents)
  }, [activity, mode, clock, listenStart, endLimit, speed, songEvents, startListening])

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
      changedByHand.current = false
      setStepNote(undefined)
      setPass(1)
    }
    restartWaiter(clock.nowSeconds())
    clock.play(speed)
  }, [activity, heard, mode, clock, speed, practiceStart, endLimit, stopListening, restartMatching, restartWaiter, pianoConnected])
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
      // The matcher keeps notes up to 0.3 s before the time it is given, the waiter 0.05 s. Moving the
      // matcher's time on by the difference makes both start from the same note: none shows Missed.
      restartMatching(clock.nowSeconds() + 0.25)
      restartWaiter(clock.nowSeconds())
      changedByHand.current = false
      setStepNote(undefined)
      setPass(1)
    }
    // Resuming at a step that is still waiting: the clock stays stopped until the step is done.
    if (resuming && waitForKey.holding) clock.setSpeed(speed)
    else clock.play(speed)
  }, [activity, mode, clock, speed, practiceStart, endLimit, stopListening, restartMatching, restartWaiter, waitForKey.holding, pianoConnected])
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
    changedByHand.current = false
    setStepNote(undefined)
    setPass(1)
    setActivity('idle')
  }, [clock, practiceStart, stopListening, restartMatching, restartWaiter])
  // Remember the tempo and the box for this song, and use them from now on.
  const keepTempo = useCallback(
    (next: { percent: number; auto: boolean }) => {
      speedRef.current = speedOf(next.percent)
      setTempo(next)
      saveTempo(tempoStorage(), song.id, next)
      setSavedSetting(true)
    },
    [song.id]
  )

  // The end of one pass of the loop: the next pass starts at once, from the start of the section. A good Watch or
  // Learn pass steps the tempo up first (not when Bar changed it during the pass). Listen starts the engine song again.
  const endPass = useCallback(() => {
    const now = latest.current
    if (!now.looping) return
    if (now.activity !== 'watch' && now.activity !== 'learn' && now.activity !== 'listen') return
    setPass((n) => n + 1)
    if (now.activity === 'listen') {
      // The same restart as a tempo change: the clock waits at the start until the engine answers.
      clock.pause()
      stopListening()
      clock.seek(now.listenStart)
      startListening(speedRef.current, now.songEvents)
      return
    }
    // Every note nobody played is now missed, and the counts are read at once (not after the next render).
    finishMatching()
    const next = nextTempoAfterRun({
      percent: now.tempo.percent,
      auto: now.tempo.auto,
      changedByHand: changedByHand.current,
      mode: now.mode,
      summary: readSummary()
    })
    let spd = speedRef.current
    if (next === undefined) {
      setStepNote(undefined)
    } else {
      keepTempo({ percent: next, auto: now.tempo.auto })
      setStepNote(stepUpText(next, 'pass'))
      spd = speedOf(next)
    }
    changedByHand.current = false
    // Every jump of the clock is followed by the matcher and the waiter starting again from the new place.
    // Learn's clock may be stopped at the last step: play() starts it again at the new speed.
    clock.seek(now.practiceStart)
    restartMatching(now.activity === 'learn' ? now.practiceStart + 0.25 : now.practiceStart)
    restartWaiter(now.practiceStart)
    clock.play(spd)
  }, [clock, stopListening, startListening, finishMatching, readSummary, keepTempo, restartMatching, restartWaiter])
  useEffect(() => {
    passEnder.current = endPass
  }, [endPass])

  // The clock is playing and has reached the end of the section. Safe to call from every place that sees the end
  // (the 25 ms timer, the frame loop, the sheet's timer): the first call jumps back, and then the clock is no longer
  // past the end, so the others do nothing. A Learn pass with steps left ends on its last step, not on the clock.
  const endPassIfReached = useCallback(() => {
    const now = latest.current
    if (!now.looping || !clock.isPlaying) return
    // The waiter cannot let the clock pass a step that is not done, so only when no step is left does the clock decide.
    if (now.activity === 'learn' && now.waitSteps.length > 0 && !waiterDoneRef.current()) return
    if (clock.nowSeconds() < now.endLimit) return
    endPass()
  }, [clock, endPass])

  const onEnd = useCallback(() => {
    if (latest.current.looping) {
      endPassIfReached()
      return
    }
    clock.pause()
    stopListening()
    // Watch and Learn: every note nobody played is now missed. The end-of-song line uses these numbers.
    if (activity === 'watch' || activity === 'learn') finishMatching()
    // Once per run: score it from the matcher's own counts, compare with the best of this song and mode, keep the better.
    if ((activity === 'watch' || activity === 'learn') && !scoreChecked.current) {
      scoreChecked.current = true
      // A run where no key was pressed is not scored: it is not saved as a 0% best.
      const summary = readSummary()
      const score = keysPressed(summary) ? scoreRun(summary, activity, latest.current.tempo.percent) : undefined
      if (score === undefined) {
        setResult(undefined)
      } else {
        const old = loadBest(tempoStorage(), song.id, activity, hands.choice)
        const isNew = old === undefined || isBetter(score, old)
        if (isNew) saveBest(tempoStorage(), song.id, score, hands.choice)
        setResult({ score, best: isNew ? score : old, isNew, hands: hands.choice })
      }
    }
    restartWaiter(practiceStart)
    setActivity('finished')
  }, [activity, clock, practiceStart, song.id, hands.choice, stopListening, finishMatching, readSummary, restartWaiter, endPassIfReached])

  // While the loop is on and the song moves, look for the end of the section 40 times a second.
  const loopWatching = looping && (activity === 'watch' || activity === 'learn' || activity === 'listen')
  useEffect(() => {
    if (!loopWatching) return
    const timer = setInterval(endPassIfReached, 25)
    return () => clearInterval(timer)
  }, [loopWatching, endPassIfReached])

  // Bar picks a tempo. A song that moves changes speed at once; Listen starts the engine song again from here.
  const changeTempo = useCallback(
    (percent: number) => {
      if (percent === tempo.percent) return
      const spd = speedOf(percent)
      changedByHand.current = true
      setStepNote(undefined)
      keepTempo({ percent, auto: tempo.auto })
      if (activity === 'listen' || activity === 'starting') {
        // Hold the clock where it is until the engine answers, then both go on at the new speed.
        clock.pause()
        stopListening()
        startListening(spd, songEventsPlan(engineTimed, DEFAULT_VELOCITY, spd, playedHands).events)
      } else {
        // Also when paused (a Learn step that waits for a key): the next play() uses the new speed.
        clock.setSpeed(spd)
      }
    },
    [tempo, activity, clock, engineTimed, playedHands, keepTempo, stopListening, startListening]
  )

  // Bar picks the hand to practise, or whether the other hand is heard in Listen. Remembered for this song.
  // A new hand starts the run again, like Restart song. In Listen the engine song starts again from the same place.
  const changeHands = useCallback(
    (next: HandsSetting) => {
      if (next.choice === hands.choice && next.other === hands.other) return
      setHands(next)
      saveHands(tempoStorage(), song.id, next)
      setSavedSetting(true)
      if (next.choice === hands.choice) {
        // Only the other hand's sound changed: it matters in Listen alone.
        if (activity === 'listen' || activity === 'starting') {
          clock.pause()
          stopListening()
          startListening(speedRef.current, songEventsPlan(engineTimed, DEFAULT_VELOCITY, speedRef.current, engineHands(next.choice, next.other)).events)
        }
        return
      }
      changedByHand.current = false
      setStepNote(undefined)
      if (activity === 'listen' || activity === 'starting') {
        clock.pause()
        stopListening()
        startListening(speedRef.current, songEventsPlan(engineTimed, DEFAULT_VELOCITY, speedRef.current, engineHands(next.choice, next.other)).events)
      } else {
        clock.pause()
        stopListening()
        clock.seek(beginFor(next.choice, loop))
        setPass(1)
        setActivity('idle')
      }
    },
    [hands, activity, clock, song.id, engineTimed, beginFor, loop, stopListening, startListening]
  )

  // Bar picks a finger, or asks for the suggestions again for a bar. Remembered for this song. Only the drawing changes:
  // the clock, the matcher, the waiter and the engine song are not touched.
  const changeFinger = useCallback(
    (noteId: string, finger: Finger) => {
      const next = setFinger(overrides, noteId, finger)
      setOverrides(next)
      saveFingers(tempoStorage(), song.id, next)
    },
    [overrides, song.id]
  )
  const resetBarFingers = useCallback(
    (noteIds: string[]) => {
      const next = clearFingers(overrides, noteIds)
      setOverrides(next)
      saveFingers(tempoStorage(), song.id, next)
    },
    [overrides, song.id]
  )

  // Bar picks the loop: on or off, or the bars. Remembered for this song. A new loop or range starts the section
  // again (a running song begins its pass 1 at the section start, an idle one stays idle). Turning the loop off lets a
  // running song go on from where it is.
  const changeLoop = useCallback(
    (raw: LoopSetting) => {
      const next = clampLoop(raw, barCount)
      if (next.on === loop.on && next.fromBar === loop.fromBar && next.toBar === loop.toBar) return
      setLoop(next)
      saveLoop(tempoStorage(), song.id, next)
      const running = activity === 'listen' || activity === 'starting' || activity === 'watch' || activity === 'learn'
      if (!next.on) {
        if (activity === 'idle') clock.seek(beginFor(hands.choice, next))
        if (activity === 'listen' || activity === 'starting') {
          // The engine song holds only the section: start it again from here with the whole song.
          clock.pause()
          stopListening()
          startListening(speedRef.current, songEventsPlan(timed, DEFAULT_VELOCITY, speedRef.current, playedHands).events)
        }
        return
      }
      const section = loopSpan(next, measureStarts, endS)
      setPass(1)
      changedByHand.current = false
      setStepNote(undefined)
      if (activity === 'listen' || activity === 'starting') {
        clock.pause()
        stopListening()
        clock.seek(listenStartFor(section))
        const sectionTimed = { ...timed, notes: inSection(timed.notes, section) }
        startListening(speedRef.current, songEventsPlan(sectionTimed, DEFAULT_VELOCITY, speedRef.current, playedHands).events)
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
    [barCount, loop, song.id, activity, clock, beginFor, hands.choice, measureStarts, endS, listenStartFor, timed, playedHands, stopListening, startListening]
  )

  // The practised notes changed: the matcher and the waiter start again from the clock, with the new notes.
  // This runs after the render, so both hooks already hold the new notes. Marks and counts are wiped.
  const lastNotes = useRef(matchNotes)
  useEffect(() => {
    if (lastNotes.current === matchNotes) return
    lastNotes.current = matchNotes
    restartMatching(clock.nowSeconds())
    restartWaiter(clock.nowSeconds())
  }, [matchNotes, clock, restartMatching, restartWaiter])

  // A Watch or Learn run reached the end: when it went well, the next run is one step faster.
  const stepChecked = useRef(false)
  const { summary: runSummary } = matching
  useEffect(() => {
    if (activity !== 'finished') {
      stepChecked.current = false
      scoreChecked.current = false
      return
    }
    if (stepChecked.current) return
    stepChecked.current = true
    const next = nextTempoAfterRun({
      percent: tempo.percent,
      auto: tempo.auto,
      changedByHand: changedByHand.current,
      mode,
      summary: runSummary
    })
    if (next === undefined) return
    keepTempo({ percent: next, auto: tempo.auto })
    setStepNote(stepUpText(next))
  }, [activity, mode, tempo, runSummary, keepTempo])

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
  }, [listening, clock])

  // Check the piano now, and again every 2 seconds. When the piano is not connected, every key and the pedal go up.
  const askPiano = useCallback(() => {
    const show = (reply: MidiStatusReply) => {
      setPiano(reply)
      if (!reply.ok || !reply.status.connected) setKeys(NOTHING_DOWN)
    }
    window.pianoLearner.midi.status().then(show, () =>
      show({ ok: false, error: 'The piano did not answer.' })
    )
  }, [])

  useEffect(() => {
    askPiano()
    const timer = setInterval(askPiano, 2000)
    return () => clearInterval(timer)
  }, [askPiano])

  // Key presses and releases from the piano. The sound itself never comes through here.
  useEffect(() => {
    return window.pianoLearner.midi.onEvents((events) => {
      setKeys((now) => applyEvents(now, events))
    })
  }, [])

  // Switching to the sheet alone: the falling notes are gone, so the keys they lit go dark.
  const chooseView = useCallback(
    (value: PlayLayout) => {
      if (value === 'sheet') {
        setSongLit(NO_SONG_LIT)
        setSongFingers(NO_SONG_FINGERS)
      }
      setLayout(value)
      saveLayout(tempoStorage(), song.id, value)
    },
    [song.id]
  )

  // The falling notes notice the end of the song. The sheet does not, so while only it is shown this does.
  useEffect(() => {
    if (layout !== 'sheet') return
    const timer = setInterval(() => {
      if (clock.isPlaying && clock.nowSeconds() >= endS) onEnd()
    }, 100)
    return () => clearInterval(timer)
  }, [layout, clock, endS, onEnd])

  // The counts belong to Watch and Learn.
  const showMatch = (mode === 'watch' || mode === 'learn') && activity !== 'idle' && activity !== 'starting' && activity !== 'listen'
  // In a loop the line starts with the pass number. Listen counts no notes, so it shows the pass number alone.
  // The score shows only at the end of a whole run (not a loop pass), for the mode that ran.
  const shownResult = activity === 'finished' && !looping && result !== undefined && result.score.mode === mode ? result : undefined
  const listenPass = looping && mode === 'listen' && activity !== 'idle' && activity !== 'paused' ? `Round ${pass}` : ''
  // The song is stopped at a note and names the keys it waits for. This line then replaces "Playing: it waits for you."
  const learnWaiting = waitForKey.holding && activity === 'learn'
  const connected = pianoConnected
  const lit = useMemo(() => mergeLit(keys.down, songLit, fadedHand), [keys.down, songLit, fadedHand])

  return (
    <>
      <Header title={song.title} loaded>
        <div role="group" aria-label="Tempo" className={styles.tempo}>
          <button
            type="button"
            className={`button button-secondary ${styles.tempoStep}`}
            aria-label="Slower"
            aria-disabled={tempo.percent <= TEMPO_STEPS[0]}
            onClick={() => changeTempo(slower(tempo.percent))}
          >
            −
          </button>
          <span className={styles.tempoValue} role="status">
            Tempo {tempo.percent}%
          </span>
          <button
            type="button"
            className={`button button-secondary ${styles.tempoStep}`}
            aria-label="Faster"
            aria-disabled={tempo.percent >= TEMPO_STEPS[TEMPO_STEPS.length - 1]}
            onClick={() => changeTempo(faster(tempo.percent))}
          >
            +
          </button>
          <label className={styles.stepUp}>
            <input
              type="checkbox"
              checked={tempo.auto}
              onChange={(e) => keepTempo({ percent: tempo.percent, auto: e.target.checked })}
            />
            Step up when it goes well
          </label>
        </div>
        <HandsMenu hands={hands} onChange={changeHands} belowId="play-legend" />
        <LoopMenu loop={loop} barCount={barCount} onChange={changeLoop} belowId="play-legend" />
        <FingersMenu notes={fingered.notes} measures={song.measures} onChange={changeFinger} onResetBar={resetBarFingers} belowId="play-legend" />
      </Header>
      <div className={styles.infoLine}>
        <p className={styles.compact}>
          <span role="status">{connected ? 'Piano connected.' : pianoLine(piano)}</span>
          <span className={styles.sep} aria-hidden="true">
            ·
          </span>
          <span aria-hidden="true" className={styles.glyph}>
            {keys.pedal ? '●' : '○'}
          </span>
          {keys.pedal ? 'Pedal: down' : 'Pedal: up'}
          {stepNote !== undefined ? (
            <span className={styles.sep} aria-hidden="true">
              ·
            </span>
          ) : null}
          <span role="status">{stepNote ?? ''}</span>
        </p>
        <p className={styles.hint}>
          <span id="play-hint-listen">Listen: hear the song.</span>{' '}
          <span id="play-hint-play-along">Play along: you play with the song, silent.</span>{' '}
          <span id="play-hint-learn">Learn: waits for each key.</span>
        </p>
      </div>

      <div className={styles.songStrip}>
        <button
          type="button"
          className={view.listenClass}
          aria-pressed={view.listenPressed}
          aria-describedby="play-hint-listen"
          onClick={listen}
        >
          <Dot on={view.listenPressed} />
          Listen
        </button>
        <button
          type="button"
          className={view.watchClass}
          aria-pressed={view.watchPressed}
          aria-describedby="play-hint-play-along"
          onClick={watch}
        >
          <Dot on={view.watchPressed} />
          Play along (song silent)
        </button>
        <button
          type="button"
          className={view.learnClass}
          aria-pressed={view.learnPressed}
          aria-describedby="play-hint-learn"
          onClick={learn}
        >
          <Dot on={view.learnPressed} />
          Learn (wait for you)
        </button>
        <button
          type="button"
          className="button button-secondary"
          aria-disabled={view.pauseDisabled}
          onClick={pause}
        >
          Pause
        </button>
        <button type="button" className="button button-secondary" onClick={backToStart}>
          Restart song
        </button>
      </div>
      <div className={styles.soundLine}>
        <p className={shownResult !== undefined ? styles.visuallyHidden : learnWaiting ? styles.waitLine : styles.soundReason} role="status">
          {learnWaiting
            ? waitingText(waitForKey.waitingFor)
            : shownResult !== undefined
              ? null
              : blocked !== undefined && !pianoConnected
                ? noPianoText(blocked)
                : firstTimeShown({ savedSetting, started })
                  ? FIRST_TIME_LINE
                  : view.status}
        </p>
        {/* One status message: the finish sentence, the score and the best are read out together, once. The running
            counts are inside it too, but aria-live off keeps them from being read out every half second. */}
        <div role="status" className={shownResult !== undefined ? `${styles.matchBlock} ${styles.scoreBlock}` : styles.matchBlock}>
          {shownResult !== undefined ? <span className={styles.visuallyHidden}>{SONG_FINISHED}</span> : null}
          <p
            className={shownResult !== undefined ? styles.scoreLine : styles.matchLine}
            aria-live={showMatch && shownResult === undefined ? 'off' : undefined}
          >
            {shownResult !== undefined
              ? scoreText(shownResult.score)
              : showMatch
                ? matchStatusText(matching.summary, activity === 'finished', looping ? pass : undefined)
                : listenPass}
          </p>
          {shownResult !== undefined ? <p className={styles.scoreLine}>{bestText(shownResult.best, shownResult.isNew, shownResult.hands)}</p> : null}
        </div>
        {view.soundLink ? (
          <a href="#/sound" className="button button-secondary">
            Open Sound
          </a>
        ) : null}
        <div role="radiogroup" aria-label="Show" className={styles.viewSwitch}>
          {(
            [
              ['falling', 'Falling notes'],
              ['sheet', 'Sheet'],
              ['both', 'Notes + sheet']
            ] as const
          ).map(([value, label]) => (
            <label key={value} className={styles.viewOption}>
              <input
                type="radio"
                name="play-view"
                value={value}
                checked={layout === value}
                onChange={() => chooseView(value)}
                className={styles.viewInput}
              />
              <span className={styles.viewLabel}>{label}</span>
            </label>
          ))}
        </div>
      </div>
      {plan.cut ? (
        <p className={styles.compact}>Listen plays only the first part of this long song.</p>
      ) : null}

      <div className={styles.bottom}>
        <div className={styles.stage}>
          <p className={styles.legend} id="play-legend">
            {layout === 'sheet'
              ? `Top staff = right hand · Bottom staff = left hand${hands.choice === 'both' ? '' : ` · Practicing: ${hands.choice} hand`}`
              : layout === 'both'
                ? 'Blue = right hand (R, or right-edge stripe) · Orange = left hand (L, or left-edge stripe) · Sheet above: top staff = right, bottom = left'
                : 'Blue = right hand (R, or a stripe on the right edge) · Orange = left hand (L, or a stripe on the left edge)'}
            {fadedHand !== undefined && fallingShown ? ` · Faded = ${fadedHand} hand` : ''}
            {looping ? ` · ${loopLegend(loop)}` : ''}
          </p>
          {layout === 'both' ? (
            <div className={styles.bothSheet}>
              <SheetView song={song} clock={clock} />
            </div>
          ) : sheetShown ? (
            <SheetView song={song} clock={clock} />
          ) : null}
          {fallingShown ? (
            <div className={layout === 'both' ? styles.bothFalling : styles.onlyFalling}>
              <FallingNotes timed={shownTimed} clock={clock} onSounding={onSounding} endS={endLimit} onEnd={onEnd} marks={matching.marks} fadedHand={fadedHand} />
            </div>
          ) : null}
          <Keyboard lit={lit} feedback={matching.keyMarks} feedbackSeq={matching.keySeq} fingers={songFingers} zones={zones} />
        </div>
        <p className={styles.keysDown}>{keysDownLine(keys)}</p>
      </div>
    </>
  )
}
