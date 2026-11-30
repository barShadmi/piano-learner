import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { MidiEvent, MidiStatusReply } from '../../../shared/audio'
import { engineHands, filterNotes, loadHands, practised, saveHands, type HandsSetting } from '../../../shared/hands'
import { matchNotesFor } from '../../../shared/matching'
import { stepsFor } from '../../../shared/waitForKey'
import { faster, loadTempo, saveTempo, slower, speedOf, TEMPO_STEPS, type TempoStorage } from '../../../shared/tempo'
import { validateSong, type Hand, type Song } from '../../../shared/song'
import sampleJson from '../../../shared/song/samples/canon-opening.json'
import { SongClock } from '../falling/clock'
import FallingNotes from '../falling/FallingNotes'
import { correction } from '../falling/follow'
import { DEFAULT_VELOCITY, songEventsPlan } from '../falling/songEvents'
import { songLengthSeconds, songNotesInSeconds } from '../falling/songTime'
import { mergeLit } from '../keyboard/lit'
import { applyEvents, keysDownLine, type KeysState } from '../keyboard/keysDown'
import Keyboard from '../keyboard/Keyboard'
import SheetView from '../sheet/SheetView'
import styles from './Play.module.css'
import { engineStart, leadInEnd, nextTempoAfterRun, playView, practiceStartS, soundIsRunning, SOUND_OFF, stepUpText, waitingText, type Activity, type Mode } from './playState'
import HandsMenu from './HandsMenu'
import { pianoLine } from './soundText'
import { matchStatusText, useMatching } from './useMatching'
import { useWaitForKey } from './useWaitForKey'

// Nothing is down and the pedal is up. One object, so setting it again changes nothing.
const NOTHING_DOWN: KeysState = { down: new Set(), pedal: false }

// The song starts 2 seconds before its first note so the first notes can be seen falling in.
const LEAD_IN_S = 2
const NO_SONG_LIT: ReadonlyMap<number, Hand> = new Map()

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
  const timed = useMemo(() => songNotesInSeconds(song), [song])
  // The tempo (percent of the written speed) and the step-up box, remembered per song.
  const [tempo, setTempo] = useState(() => loadTempo(tempoStorage(), song.id))
  const speed = speedOf(tempo.percent)
  // The newest speed, for timers and answers that arrive after a tempo change but before the next render.
  const speedRef = useRef(speed)
  // True when Bar changed the tempo during this run: the run then never steps the tempo up.
  const changedByHand = useRef(false)
  // "Nice run. Next time: 70%." after a step-up, until the next run or tempo change.
  const [stepNote, setStepNote] = useState<string | undefined>(undefined)
  // Which hand Bar practises, and whether the other hand is heard in Listen. Remembered per song.
  const [hands, setHands] = useState<HandsSetting>(() => loadHands(tempoStorage(), song.id))
  const playedHands = engineHands(hands.choice, hands.other)
  const plan = useMemo(() => songEventsPlan(timed, DEFAULT_VELOCITY, speed, playedHands), [timed, speed, playedHands])
  const songEvents = plan.events
  const startS = timed.notes.length > 0 ? timed.notes[0].startS - LEAD_IN_S : 0
  const endS = useMemo(() => songLengthSeconds(song), [song])
  const allMatchNotes = useMemo(() => matchNotesFor(song, timed), [song, timed])
  // Watch and Learn ask only for the practised hand's notes. The other hand's notes still fall, faded.
  const matchNotes = useMemo(() => filterNotes(allMatchNotes, hands.choice), [allMatchNotes, hands.choice])
  const otherNotes = useMemo(() => allMatchNotes.filter((n) => !practised(n.hand, hands.choice)), [allMatchNotes, hands.choice])
  const fadedHand: Hand | undefined = hands.choice === 'right' ? 'left' : hands.choice === 'left' ? 'right' : undefined
  const waitSteps = useMemo(() => stepsFor(matchNotes), [matchNotes])
  // Watch and Learn begin at the first note Bar must play. With both hands this is startS.
  const practiceStart = practiceStartS(matchNotes, LEAD_IN_S, startS)

  // undefined until the first answer from the main process.
  const [piano, setPiano] = useState<MidiStatusReply | undefined>(undefined)
  const [keys, setKeys] = useState<KeysState>(NOTHING_DOWN)
  const [songLit, setSongLit] = useState<ReadonlyMap<number, Hand>>(NO_SONG_LIT)
  // What fills the area above the keyboard. Falling notes are the default. Kept for this visit to the screen only.
  const [shown, setShown] = useState<'falling' | 'sheet'>('falling')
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
  // Watch and Learn: compare the keys Bar plays with the song. It listens to the same key events; it makes no sound.
  const subscribeMidi = useCallback(
    (callback: (events: readonly MidiEvent[]) => void) => window.pianoLearner.midi.onEvents(callback),
    []
  )
  const matching = useMatching({ notes: matchNotes, others: otherNotes, clock, subscribe: subscribeMidi, active: activity === 'watch' || activity === 'learn',
    // Learn does not match raw key presses: the waiter decides which keys are right (see useWaitForKey).
    raw: activity !== 'learn'
  })
  const { restart: restartMatching, finish: finishMatching } = matching
  // Learn: the song stops at each note or chord until its keys are pressed. The held keys come from `keys.down`.
  const waitForKey = useWaitForKey({
    steps: waitSteps,
    clock,
    subscribe: subscribeMidi,
    keysDown: keys.down,
    active: activity === 'learn',
    onStepDone: matching.credit,
    onKey: (pitch, ok, atS, counts) => {
      // A key of the step that is too early to count (more than 0.3 s) is neither right nor wrong: no mark.
      if (!ok) matching.wrong(pitch, atS)
      else if (counts) matching.rightKey(pitch)
    }
  })
  const { restart: restartWaiter } = waitForKey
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

    let fromS = clock.nowSeconds()
    if (fromS >= endS) {
      clock.seek(startS)
      fromS = startS
    }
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
  }, [clock, endS, startS, restartMatching, restartWaiter])

  const listen = useCallback(() => {
    // Already listening: nothing to do.
    if (activity === 'listen') return
    changedByHand.current = false
    setStepNote(undefined)
    // Listen plays the other hand too, so it starts from the beginning of the song, not the practice start.
    if (activity === 'idle') clock.seek(startS)
    startListening(speed, songEvents)
  }, [activity, clock, startS, speed, songEvents, startListening])

  const watch = useCallback(() => {
    if (activity === 'watch' && heard === undefined) return
    // Watch only: this always silences a Listen that is on or waiting to begin. The notes keep moving.
    stopListening()
    setActivity('watch')
    setMode('watch')
    // After the end, Watch begins again from the lead-in.
    if (clock.nowSeconds() >= endS || clock.nowSeconds() < practiceStart) clock.seek(practiceStart)
    // A new Watch starts the counting again. Resuming a paused Watch carries on.
    if (!(activity === 'paused' && mode === 'watch')) {
      restartMatching(clock.nowSeconds())
      changedByHand.current = false
      setStepNote(undefined)
    }
    restartWaiter(clock.nowSeconds())
    clock.play(speed)
  }, [activity, heard, mode, clock, speed, practiceStart, endS, stopListening, restartMatching, restartWaiter])
  const learn = useCallback(() => {
    if (activity === 'learn') return
    // Like Watch: no engine song. The song moves, and stops at each note until its keys are pressed.
    stopListening()
    setActivity('learn')
    setMode('learn')
    if (clock.nowSeconds() >= endS || clock.nowSeconds() < practiceStart) clock.seek(practiceStart)
    // A new Learn starts again. Resuming a paused Learn waits at the same step.
    const resuming = activity === 'paused' && mode === 'learn'
    if (!resuming) {
      // The matcher keeps notes up to 0.3 s before the time it is given, the waiter 0.05 s. Moving the
      // matcher's time on by the difference makes both start from the same note: none shows Missed.
      restartMatching(clock.nowSeconds() + 0.25)
      restartWaiter(clock.nowSeconds())
      changedByHand.current = false
      setStepNote(undefined)
    }
    // Resuming at a step that is still waiting: the clock stays stopped until the step is done.
    if (resuming && waitForKey.holding) clock.setSpeed(speed)
    else clock.play(speed)
  }, [activity, mode, clock, speed, practiceStart, endS, stopListening, restartMatching, restartWaiter, waitForKey.holding])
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
    setActivity('idle')
  }, [clock, practiceStart, stopListening, restartMatching, restartWaiter])
  const onEnd = useCallback(() => {
    clock.pause()
    stopListening()
    // Watch and Learn: every note nobody played is now missed. The end-of-song line uses these numbers.
    if (activity === 'watch' || activity === 'learn') finishMatching()
    restartWaiter(practiceStart)
    setActivity('finished')
  }, [activity, clock, practiceStart, stopListening, finishMatching, restartWaiter])

  // Remember the tempo and the box for this song, and use them from now on.
  const keepTempo = useCallback(
    (next: { percent: number; auto: boolean }) => {
      speedRef.current = speedOf(next.percent)
      setTempo(next)
      saveTempo(tempoStorage(), song.id, next)
    },
    [song.id]
  )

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
        startListening(spd, songEventsPlan(timed, DEFAULT_VELOCITY, spd, playedHands).events)
      } else {
        // Also when paused (a Learn step that waits for a key): the next play() uses the new speed.
        clock.setSpeed(spd)
      }
    },
    [tempo, activity, clock, timed, playedHands, keepTempo, stopListening, startListening]
  )

  // Bar picks the hand to practise, or whether the other hand is heard in Listen. Remembered for this song.
  // A new hand starts the run again, like Restart song. In Listen the engine song starts again from the same place.
  const changeHands = useCallback(
    (next: HandsSetting) => {
      if (next.choice === hands.choice && next.other === hands.other) return
      setHands(next)
      saveHands(tempoStorage(), song.id, next)
      if (next.choice === hands.choice) {
        // Only the other hand's sound changed: it matters in Listen alone.
        if (activity === 'listen' || activity === 'starting') {
          clock.pause()
          stopListening()
          startListening(speedRef.current, songEventsPlan(timed, DEFAULT_VELOCITY, speedRef.current, engineHands(next.choice, next.other)).events)
        }
        return
      }
      changedByHand.current = false
      setStepNote(undefined)
      if (activity === 'listen' || activity === 'starting') {
        clock.pause()
        stopListening()
        startListening(speedRef.current, songEventsPlan(timed, DEFAULT_VELOCITY, speedRef.current, engineHands(next.choice, next.other)).events)
      } else {
        clock.pause()
        stopListening()
        clock.seek(practiceStartS(filterNotes(allMatchNotes, next.choice), LEAD_IN_S, startS))
        setActivity('idle')
      }
    },
    [hands, activity, clock, song.id, timed, allMatchNotes, startS, stopListening, startListening]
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

  // Switching to the sheet: the falling notes are gone, so the keys they lit go dark.
  const chooseView = useCallback((value: 'falling' | 'sheet') => {
    if (value === 'sheet') setSongLit(NO_SONG_LIT)
    setShown(value)
  }, [])

  // The falling notes notice the end of the song. The sheet does not, so while it is shown this does.
  useEffect(() => {
    if (shown !== 'sheet') return
    const timer = setInterval(() => {
      if (clock.isPlaying && clock.nowSeconds() >= endS) onEnd()
    }, 100)
    return () => clearInterval(timer)
  }, [shown, clock, endS, onEnd])

  // The counts belong to Watch and Learn.
  const showMatch = (mode === 'watch' || mode === 'learn') && activity !== 'idle' && activity !== 'starting' && activity !== 'listen'
  // The song is stopped at a note and names the keys it waits for. This line then replaces "Playing: it waits for you."
  const learnWaiting = waitForKey.holding && activity === 'learn'
  const connected = piano?.ok === true && piano.status.connected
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
        <p className={styles.hint} id="play-hint">
          Listen: with sound. Watch: notes only. Learn: waits for you.
        </p>
      </div>

      <div className={styles.songStrip}>
        <button
          type="button"
          className={view.listenClass}
          aria-pressed={view.listenPressed}
          aria-describedby="play-hint"
          onClick={listen}
        >
          <Dot on={view.listenPressed} />
          Listen
        </button>
        <button
          type="button"
          className={view.watchClass}
          aria-pressed={view.watchPressed}
          aria-describedby="play-hint"
          onClick={watch}
        >
          <Dot on={view.watchPressed} />
          Watch (no sound)
        </button>
        <button
          type="button"
          className={view.learnClass}
          aria-pressed={view.learnPressed}
          aria-describedby="play-hint"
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
        <p className={learnWaiting ? styles.waitLine : styles.soundReason} role="status">
          {learnWaiting ? waitingText(waitForKey.waitingFor) : view.status}
        </p>
        <p className={styles.matchLine} role="status">
          {showMatch ? matchStatusText(matching.summary, activity === 'finished') : ''}
        </p>
        {view.soundLink ? (
          <a href="#/sound" className="button button-secondary">
            Open Sound
          </a>
        ) : null}
        <div role="radiogroup" aria-label="Show" className={styles.viewSwitch}>
          {(
            [
              ['falling', 'Falling notes'],
              ['sheet', 'Sheet']
            ] as const
          ).map(([value, label]) => (
            <label key={value} className={styles.viewOption}>
              <input
                type="radio"
                name="play-view"
                value={value}
                checked={shown === value}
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
            {shown === 'sheet'
              ? `Top staff = right hand · Bottom staff = left hand${hands.choice === 'both' ? '' : ` · Practising: ${hands.choice} hand`}`
              : 'Blue = right hand (R, or a stripe on the right edge) · Orange = left hand (L, or a stripe on the left edge)'}
            {fadedHand !== undefined && shown !== 'sheet' ? ` · Faded = ${fadedHand} hand` : ''}
          </p>
          {shown === 'sheet' ? (
            <SheetView song={song} clock={clock} />
          ) : (
            <FallingNotes timed={timed} clock={clock} onSounding={setSongLit} endS={endS} onEnd={onEnd} marks={matching.marks} fadedHand={fadedHand} />
          )}
          <Keyboard lit={lit} feedback={matching.keyMarks} feedbackSeq={matching.keySeq} />
        </div>
        <p className={styles.keysDown}>{keysDownLine(keys)}</p>
      </div>
    </>
  )
}
