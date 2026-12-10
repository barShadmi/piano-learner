import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { MidiStatusReply } from '../../../shared/audio'
import type { PlayLayout } from '../../../shared/layout'
import { validateSong, type Finger, type Hand, type Song } from '../../../shared/song'
import sampleJson from '../../../shared/song/samples/canon-opening.json'
import FallingNotes from '../falling/FallingNotes'
import { mergeLit } from '../keyboard/lit'
import { applyEvents, keysDownLine, type KeysState } from '../keyboard/keysDown'
import { leftHandHint, rightHandHint } from '../keyboard/zones'
import Keyboard from '../keyboard/Keyboard'
import Hands from '../keyboard/Hands'
import { appStorage } from '../appStorage'
import { loadHandsView, saveHandsView } from '../../../shared/handsView'
import SheetView from '../sheet/SheetView'
import { useWindowHeight } from '../useWindowHeight'
import styles from './Play.module.css'
import { EARLY_LINE, FIRST_TIME_LINE, firstTimeShown, loopLegend, NO_KEYS_LINE, NOT_SAVED_LINE, noPianoText, videoAdvice, waitedKeys, waitingText } from './playState'
import PlayControls from './PlayControls'
import { stepNoteText } from '../../../shared/practice'
import { finishAnnouncement, type StepAction } from '../../../shared/score'
import { loopTheseBarsShown } from '../../../shared/slips'
import ScoreBlock, { ResultCard, ResultRow } from './ScoreBlock'
import SongStrip from './SongStrip'
import { pianoHelp, pianoLine } from './soundText'
import { usePlayRun } from './usePlayRun'
import { usePractising } from './usePractising'
import { usePlaySettings } from './usePlaySettings'
import { matchStatusText } from './useMatching'
import type { PlayStart } from '../routes'

// Nothing is down and the pedal is up. One object, so setting it again changes nothing.
const NOTHING_DOWN: KeysState = { down: new Set(), pedal: false }

// What the Show hands switch and the hands hint say about the hands drawn over the keys.
const HANDS_SENTENCE = 'Circles are fingertips with finger numbers. The bar is the palm. The ringed circle is the finger playing now.'
const HANDS_DESCRIPTION_ID = 'play-hands-describe'

// Under this window height the sheet strip cannot show a whole system and the falling notes too: a hint says so.
const SHORT_WINDOW_PX = 800

const NO_SONG_LIT: ReadonlyMap<number, Hand> = new Map()
const NO_SONG_FINGERS: ReadonlyMap<number, Finger> = new Map()

// The bundled sample song, checked once. Used when there is no song id in the route.
const sampleCheck = validateSong(sampleJson)
const SAMPLE: Song | undefined = sampleCheck.ok ? sampleCheck.song : undefined

type Loaded =
  | { kind: 'loading' }
  | { kind: 'ready'; song: Song }
  | { kind: 'missing'; message: string }

// The Play screen. With a song id it loads that song from the library; without one it plays the sample.
export default function Play({ songId, start }: { songId?: string; start?: PlayStart }) {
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
      {loaded.kind === 'ready' ? <PlaySong key={loaded.song.id} song={loaded.song} start={start} /> : null}
    </main>
  )
}

// The title line (a quiet way back, then the full title, which wraps) and, under it, the song's own controls.
function Header({ title, replayId, children }: { title: string; replayId?: number; children?: ReactNode }) {
  return (
    <>
      <div className={styles.titleLine}>
        <a href="#/" className={`button ${styles.back}`}>
          Back to your songs
        </a>
        <h1 className={`${styles.title} ${title.length > 60 ? styles.titleLong : ''}`} id="play-title">
          {title}
        </h1>
        {replayId !== undefined ? (
          <a href={`#/replay/${replayId}`} className={`button button-secondary ${styles.replayLink}`}>
            Replay this run
          </a>
        ) : null}
      </div>
      {children}
    </>
  )
}

// One song on the Play screen: the piano status, the song controls, the falling notes and the keyboard.
// It is keyed by song id, so each song starts with its own clock.
function PlaySong({ song, start }: { song: Song; start?: PlayStart }) {
  const settings = usePlaySettings(song)
  const { fingered, tempo, loop, layout, hands, savedSetting, barCount, looping, endLimit, shownTimed, plan, fadedHand, zones } = settings
  const { keepTempo, keepLayout, changeFinger, resetBarFingers } = settings
  // The lengths (in beats) of the left-hand notes that are shown (the loop section when the loop is on, like the zones):
  // they decide which words the left-hand hint uses.
  const leftBeats = useMemo(() => {
    const shownLeft = new Set(shownTimed.notes.filter((n) => n.hand === 'left').map((n) => n.id))
    return fingered.notes.filter((n) => shownLeft.has(n.id)).map((n) => n.duration)
  }, [fingered, shownTimed])
  // The shown right-hand notes with their fingers: they decide whether the right-hand hint is said (only when that hand is asked).
  const rightNotes = useMemo(() => {
    if (hands.choice === 'left') return []
    const shownRight = new Set(shownTimed.notes.filter((n) => n.hand === 'right').map((n) => n.id))
    return fingered.notes.filter((n) => shownRight.has(n.id))
  }, [fingered, shownTimed, hands.choice])

  // The hand hints, one line per hand, left first (none when a hand needs no words).
  // Worked out when the song, the zones or the hands change, not on every key event.
  const handHints = useMemo<readonly string[]>(
    () => [leftHandHint(zones, leftBeats), rightHandHint(rightNotes)].filter((line) => line !== ''),
    [zones, leftBeats, rightNotes]
  )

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
  // The height of one system of the sheet (set by the sheet after it draws). The strip in Notes + sheet is at least this tall.
  const [systemPx, setSystemPx] = useState<number | undefined>(undefined)
  const shortWindow = useWindowHeight() < SHORT_WINDOW_PX
  const fallingShown = layout !== 'sheet'
  const sheetShown = layout !== 'falling'

  // Whether the two hands are drawn over the keyboard (one choice for every song), and whether the run is one they follow.
  const [handsOn, setHandsOn] = useState(() => loadHandsView(appStorage()))
  const chooseHands = useCallback((on: boolean) => {
    setHandsOn(on)
    saveHandsView(appStorage(), on)
  }, [])

  const run = usePlayRun({ song, settings, keysDown: keys.down, pianoConnected })
  const { clock, activity, view, matching, waitForKey, stepNote, started, blocked, round, shownResult, replayRunId, showMatch, listenRound, learnWaiting, noKeysPlayed, earlyHint, onEnd } = run
  usePractising(activity)
  // The hands follow Play along and Learn, also while paused; not Listen, and not after the run is over.
  // Only the layouts with falling notes draw them (the sheet alone has no use for them).
  const handsShown = handsOn && layout !== 'sheet'
  const handsFollow = showMatch && activity !== 'finished'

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
      keepLayout(value)
    },
    [keepLayout]
  )

  // The falling notes notice the end of the song. The sheet does not, so while only it is shown this does.
  const endS = settings.endS
  useEffect(() => {
    if (layout !== 'sheet') return
    const timer = setInterval(() => {
      if (clock.isPlaying && clock.nowSeconds() >= endS) onEnd()
    }, 100)
    return () => clearInterval(timer)
  }, [layout, clock, endS, onEnd])

  const connected = pianoConnected
  // The result card's loop button: only when there are slips and the loop is not already exactly on them.
  const slipBarsShown = shownResult !== undefined && loopTheseBarsShown(shownResult.slips, loop, barCount) ? shownResult.slips : undefined
  const loopButton = useRef<HTMLButtonElement>(null)
  // The result card's loop button goes away with the result, so focus moves to the Loop button in the header.
  const onLoopBars =
    slipBarsShown === undefined
      ? undefined
      : () => {
          run.loopTheseBars(slipBarsShown)
          loopButton.current?.focus()
        }
  // A next-step button goes away with the result, so focus moves to the control it changed: Hands, else Speed.
  const handsButton = useRef<HTMLButtonElement>(null)
  const speedButton = useRef<HTMLButtonElement>(null)
  const learnButton = useRef<HTMLButtonElement>(null)
  const playAlongButton = useRef<HTMLButtonElement>(null)
  const onStep = (action: StepAction): void => {
    const changed = run.applyStep(action)
    if (changed === 'hands') handsButton.current?.focus()
    else if (changed === 'tempo') speedButton.current?.focus()
    else if (changed === 'mode') (action.mode === 'learn' ? learnButton : playAlongButton).current?.focus()
  }
  // A link that opens Play with a start flag (the lesson's "Practice" button): once, after the piano has answered, the
  // hands are set and the mode starts. The flag is read once; later changes of the route do not repeat it.
  const startFlag = useRef(start)
  const launch = useRef<'wait' | 'start' | 'done'>(start === undefined ? 'done' : 'wait')
  useEffect(() => {
    const flag = startFlag.current
    if (launch.current !== 'wait' || piano === undefined || flag === undefined) return
    launch.current = 'start'
    if (flag.hands !== undefined) run.changeHands({ choice: flag.hands, other: hands.other })
  }, [piano, run, hands.other])
  // The mode starts on the first render in which the new hands are in place, so it begins from the right first note.
  useEffect(() => {
    const flag = startFlag.current
    if (launch.current !== 'start' || flag === undefined) return
    if (flag.hands !== undefined && hands.choice !== flag.hands) return
    launch.current = 'done'
    if (flag.mode === 'learn') run.learn()
  })
  // While a result is shown the card, the row and the announcement carry the step note, so the status row shows none.
  const stepNoteShown = shownResult !== undefined || stepNote === undefined ? undefined : stepNoteText(stepNote)
  // The sheet layouts have no (or not only) falling notes to light the keys Learn waits for, so those come from the wait itself.
  const waitingFor = waitForKey.waitingFor
  const waited = useMemo(
    () => (learnWaiting && layout !== 'falling' ? waitedKeys(waitingFor, shownTimed.notes, clock.nowSeconds()) : undefined),
    [learnWaiting, layout, waitingFor, shownTimed.notes, clock]
  )
  const songKeys = useMemo(
    () => (waited === undefined ? songLit : new Map([...songLit, ...waited.lit])),
    [songLit, waited]
  )
  const keyFingers = useMemo(
    () => (waited === undefined ? songFingers : new Map([...songFingers, ...waited.fingers])),
    [songFingers, waited]
  )
  const lit = useMemo(() => mergeLit(keys.down, activity === 'finished' ? NO_SONG_LIT : songKeys, fadedHand), [keys.down, songKeys, fadedHand, activity])

  return (
    <>
      {/* The Falling notes layout has the link in its result card; the sheet layouts have no room in their result row, so it is here. */}
      <Header title={song.title} replayId={layout === 'falling' ? undefined : replayRunId}>
        <PlayControls
          tempo={tempo}
          onTempo={run.changeTempo}
          onKeepTempo={keepTempo}
          hands={hands}
          onHands={run.changeHands}
          loop={loop}
          barCount={barCount}
          onLoop={run.changeLoop}
          fingeredNotes={fingered.notes}
          measures={song.measures}
          onFinger={changeFinger}
          onResetBar={resetBarFingers}
          handHints={handHints}
          loopButtonRef={loopButton}
          handsButtonRef={handsButton}
          speedButtonRef={speedButton}
        />
      </Header>
      <SongStrip view={view} onListen={run.listen} onWatch={run.watch} onLearn={run.learn} onPause={run.pause} onRestart={run.restart} learnButtonRef={learnButton} playAlongButtonRef={playAlongButton}>
        {layout !== 'sheet' ? (
          <>
            <label className={styles.handsToggle}>
              <input
                type="checkbox"
                data-hands-toggle
                checked={handsOn}
                onChange={(e) => chooseHands(e.target.checked)}
                className={styles.viewInput}
                title={HANDS_SENTENCE}
                aria-describedby={HANDS_DESCRIPTION_ID}
              />
              <span className={styles.viewLabel}>Show hands</span>
            </label>
            <span id={HANDS_DESCRIPTION_ID} className={styles.visuallyHidden}>
              {HANDS_SENTENCE}
            </span>
          </>
        ) : null}
      </SongStrip>
      <div className={styles.hintLine}>
        <p
          className={handsShown && handsFollow ? `${styles.hint} ${styles.hintOneLine}` : styles.hint}
          title={handsShown && handsFollow ? HANDS_SENTENCE : undefined}
        >
          <span id="play-hint-listen">Listen: hear the song.</span>{' '}
          <span id="play-hint-play-along">Play along: you play the song yourself.</span>{' '}
          <span id="play-hint-learn">Learn: waits for you.</span>
          {/* A song read from a video can have small slips, so the first try is slow and with one hand. */}
          {song.source.kind === 'video' ? (
            <>
              {' '}
              <span id="play-hint-video">{videoAdvice(tempo.percent)}</span>
            </>
          ) : null}
          {/* What the circles and the bar on the keys mean: only while the hands are drawn for a run that is going. */}
          {handsShown && handsFollow ? (
            <>
              {' '}
              <span id="play-hint-hands">{HANDS_SENTENCE}</span>
            </>
          ) : null}
        </p>
        <p className={styles.compact}>
          <span role="status" title={connected ? undefined : pianoHelp(piano)}>
            {connected ? 'Piano connected.' : pianoLine(piano)}
            {connected || pianoHelp(piano) === undefined ? null : <span className={styles.visuallyHidden}> {pianoHelp(piano)}</span>}
          </span>
          <span className={styles.sep} aria-hidden="true">
            ·
          </span>
          <span aria-hidden="true" className={styles.glyph}>
            {keys.pedal ? '●' : '○'}
          </span>
          {keys.pedal ? 'Pedal: down' : 'Pedal: up'}
          {stepNoteShown !== undefined ? (
            <span className={styles.sep} aria-hidden="true">
              ·
            </span>
          ) : null}
          <span aria-hidden="true">{stepNoteShown ?? ''}</span>
        </p>
      </div>
      <div className={styles.soundLine}>
        <p className={shownResult !== undefined ? styles.visuallyHidden : learnWaiting ? styles.waitLine : styles.soundReason} role="status">
          {learnWaiting ? (
            <>
              <span aria-hidden="true">{waitingText(waitForKey.waitingFor, shownTimed.notes, clock.nowSeconds())}</span>
              {/* What a screen reader says: the same words with each sharp spelled out. */}
              <span className={styles.visuallyHidden}> {waitingText(waitForKey.waitingFor, shownTimed.notes, clock.nowSeconds(), true)}</span>
            </>
          ) : shownResult !== undefined
              ? finishAnnouncement(shownResult)
              : noKeysPlayed
                ? `Song finished. ${NO_KEYS_LINE}`
                : earlyHint && activity === 'learn'
                ? EARLY_LINE
                : run.abandoned
                  ? NOT_SAVED_LINE
                : blocked !== undefined && !pianoConnected
                  ? noPianoText(blocked)
                  : firstTimeShown({ savedSetting, started }) && song.source.kind !== 'video'
                    ? FIRST_TIME_LINE
                    : view.status}
          {/* A step note that comes up during a run is said here, with the status; the finish announcement has its own. */}
          {stepNoteShown !== undefined ? (
            <span className={styles.visuallyHidden}> {stepNoteShown}</span>
          ) : null}
        </p>
        {shownResult !== undefined && layout !== 'falling' ? <ResultRow result={shownResult} onLoopBars={onLoopBars} onStep={onStep} /> : null}
        <ScoreBlock
          hidden={shownResult !== undefined}
          line={noKeysPlayed ? '' : showMatch ? matchStatusText(matching.summary, activity === 'finished', looping ? round : undefined, activity === 'learn' ? 'learn' : 'watch') : listenRound}
        />
        {view.soundLink || piano?.ok === false || noKeysPlayed ? (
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
        <div className={styles.stage} data-stage>
          <div className={styles.legendLine}>
            <p className={styles.legend} id="play-legend">
              {layout === 'sheet'
                ? `Top staff = right, bottom = left${hands.choice === 'both' ? '' : ` · Practicing: ${hands.choice} hand`}`
                : layout === 'both'
                  ? 'Blue = right (R) · Orange = left (L) · Top staff = right, bottom = left'
                  : 'Blue = right (R) · Orange = left (L)'}
              {fadedHand !== undefined && fallingShown ? ` · Faded = ${fadedHand} hand (not practicing)` : ''}
              {looping ? ` · ${loopLegend(loop)}` : ''}
            </p>
            <p className={styles.keysDown}>{activity === 'finished' ? '' : keysDownLine(keys)}</p>
          </div>
          {layout === 'both' ? (
            <div
              className={styles.bothSheet}
              data-hint={shortWindow ? '' : undefined}
              style={systemPx === undefined ? undefined : ({ '--sheet-system': `${Math.ceil(systemPx)}px` } as CSSProperties)}
            >
              <SheetView
                song={song}
                clock={clock}
                fadedHand={fadedHand}
                learnActive={activity === 'learn'}
                onSystemHeight={setSystemPx}
                loopFromBar={looping ? loop.fromBar - 1 : undefined}
                loopToBar={looping ? loop.toBar - 1 : undefined}
              />
              {shortWindow ? <p className={styles.sheetHint}>Notes + sheet works best in a taller window.</p> : null}
            </div>
          ) : sheetShown ? (
            <SheetView
              song={song}
              clock={clock}
              fadedHand={fadedHand}
              learnActive={activity === 'learn'}
              loopFromBar={looping ? loop.fromBar - 1 : undefined}
              loopToBar={looping ? loop.toBar - 1 : undefined}
            />
          ) : null}
          {fallingShown ? (
            <div className={layout === 'both' ? styles.bothFalling : styles.onlyFalling}>
              {shownResult !== undefined && layout === 'falling' ? <ResultCard result={shownResult} onLoopBars={onLoopBars} onStep={onStep} replayId={replayRunId} /> : null}
              <FallingNotes timed={shownTimed} clock={clock} onSounding={onSounding} endS={endLimit} onEnd={onEnd} marks={matching.marks} fadedHand={fadedHand} />
            </div>
          ) : null}
          <Keyboard lit={lit} feedback={matching.keyMarks} feedbackSeq={matching.keySeq} fingers={keyFingers} zones={zones} overlay={handsShown ? <Hands notes={shownTimed.notes} clock={clock} active={handsFollow} fadedHand={fadedHand} /> : undefined} />
        </div>
      </div>
    </>
  )
}
