import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import type { MidiStatusReply } from '../../../shared/audio'
import type { PlayLayout } from '../../../shared/layout'
import { validateSong, type Finger, type Hand, type Song } from '../../../shared/song'
import sampleJson from '../../../shared/song/samples/canon-opening.json'
import FallingNotes from '../falling/FallingNotes'
import { LEVEL_LABEL } from '../library/levelLabel'
import { mergeLit } from '../keyboard/lit'
import { applyEvents, keysDownLine, type KeysState } from '../keyboard/keysDown'
import { leftHandHint, rightHandHint } from '../keyboard/zones'
import Keyboard from '../keyboard/Keyboard'
import Hands from '../keyboard/Hands'
import { appStorage } from '../appStorage'
import { loadHandsView, saveHandsView } from '../../../shared/handsView'
import SheetView from '../sheet/SheetView'
import { Icon } from '../icons'
import { useWindowHeight } from '../useWindowHeight'
import styles from './Play.module.css'
import { EARLY_LINE, FIRST_TIME_LINE, firstTimeShown, handsChipLabel, loopLabel, loopLegend, NO_KEYS_LINE, NOT_SAVED_LINE, noPianoText, videoAdvice, waitedKeys, waitingText } from './playState'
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

// The three mode explanations under the toolbar. SongStrip's Play along tooltip says the same words.
const PLAY_ALONG_HINT = 'Play along: the song keeps going and you keep up.'
const LEARN_HINT = 'Learn: play the lit key; the song waits.'

// What the Show hands switch says under it, in one line.
const HANDS_CAPTION = 'Circles on the keys show your fingers.'

// The Count-in and Metronome switches in Settings, and what they say under them.
const COUNT_IN_CAPTION = 'One bar of clicks before Play along or Learn starts.'
const METRONOME_CAPTION = 'A click on every beat in Play along (not in Learn).'
const COUNT_IN_ID = 'play-count-in-describe'
const METRONOME_ID = 'play-metronome-describe'

// A title longer than this takes a row of its own in the toolbar (the controls go under it), so it wraps over few lines.
const LONG_TITLE_CHARS = 26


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

  // The loading screen has its own title; when the song is ready its toolbar replaces it, and the focus on the old title is lost.
  // Then the song's title takes the focus (only when the page had it, never from a control Bar moved to).
  const wasLoading = useRef(loaded.kind === 'loading')
  useEffect(() => {
    if (loaded.kind === 'loading') wasLoading.current = true
    if (loaded.kind !== 'ready' || !wasLoading.current) return
    wasLoading.current = false
    if (document.activeElement === null || document.activeElement === document.body) document.getElementById('play-title')?.focus()
  }, [loaded.kind])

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

// The toolbar: a way back (an arrow), the full title (it wraps) with a subtitle line, then the song's own controls
// (the modes in the middle, the speed, layout and settings at the right end).
function Header({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children?: ReactNode }) {
  return (
    <header className={styles.toolbar}>
      <div className={title.length > LONG_TITLE_CHARS ? `${styles.toolbarStart} ${styles.toolbarStartLong}` : styles.toolbarStart}>
        <a href="#/" className={styles.back} title="Back to your songs">
          <Icon name="back" size={20} />
          <span className={styles.visuallyHidden}>Back to your songs</span>
        </a>
        <div className={styles.titleBlock}>
          <h1 className={`${styles.title} ${title.length > 60 ? styles.titleLong : ''}`} id="play-title" tabIndex={-1}>
            {title}
          </h1>
          {subtitle}
        </div>
      </div>
      {children}
    </header>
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
  const { clock, activity, view, matching, waitForKey, stepNote, started, blocked, round, shownResult, replayRunId, showMatch, listenRound, learnWaiting, noKeysPlayed, earlyHint, onEnd, clickSettings, setCountIn, setMetronome } = run
  usePractising(activity)
  // The hands follow Play along and Learn, also while paused; not Listen, and not after the run is over.
  // Only the layouts with falling notes draw them (the sheet alone has no use for them).
  const handsShown = handsOn && layout !== 'sheet'
  const handsFollow = showMatch && activity !== 'finished'
  const handsLine = handsShown && handsFollow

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
  // Hands, Loop and the rest are in the Settings panel. A button that goes away with the result moves the focus to the control it
  // changed, so the panel is opened first (it must be showing for a button inside it to take the focus).
  const [settingsOpen, setSettingsOpen] = useState(false)
  const focusInSettings = (button: { current: HTMLButtonElement | null }): void => {
    flushSync(() => setSettingsOpen(true))
    button.current?.focus()
  }
  // The result card's loop button goes away with the result, so focus moves to the Loop button in Settings.
  const onLoopBars =
    slipBarsShown === undefined
      ? undefined
      : () => {
          run.loopTheseBars(slipBarsShown)
          focusInSettings(loopButton)
        }
  // A next-step button goes away with the result, so focus moves to the control it changed: Hands, else Speed.
  const handsButton = useRef<HTMLButtonElement>(null)
  const speedButton = useRef<HTMLButtonElement>(null)
  const learnButton = useRef<HTMLButtonElement>(null)
  const playAlongButton = useRef<HTMLButtonElement>(null)
  // The result card's Play again starts the same mode once more; the card goes away, so the focus goes to that mode.
  const onPlayAgain = (mode: 'learn' | 'watch'): void => {
    if (mode === 'learn') run.learn()
    else run.watch()
    ;(mode === 'learn' ? learnButton : playAlongButton).current?.focus()
  }
  const onStep = (action: StepAction): void => {
    const changed = run.applyStep(action)
    if (changed === 'hands') focusInSettings(handsButton)
    else if (changed === 'tempo') speedButton.current?.focus()
    else if (changed === 'mode') (action.mode === 'learn' ? learnButton : playAlongButton).current?.focus()
  }
  // The Hands and Loop chips in the status row open the same menus as the buttons in Settings: Settings opens, the menu opens and
  // the focus is on its button. A menu that is already open stays open.
  const openMenu = (button: { current: HTMLButtonElement | null }): void => {
    flushSync(() => setSettingsOpen(true))
    const target = button.current
    if (target === null) return
    if (target.getAttribute('aria-expanded') !== 'true') target.click()
    target.focus()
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

  // The subtitle: the version of the song and the state of the piano (one status message, said when it changes).
  const info = [`${LEVEL_LABEL[song.level ?? 'full']} version`, song.composer].filter((bit): bit is string => bit !== undefined && bit !== '')
  const portName = piano?.ok === true ? piano.status.portName : undefined
  // One line, so the toolbar never changes height: a long line is cut with an ellipsis and its whole text is the title (and the reader's copy).
  const pianoText = connected ? `${portName ?? 'Piano'} connected` : pianoLine(piano)
  const subtitle = (
    <p className={styles.subtitle} data-subtitle="">
      <span className={styles.subtitleInfo}>{info.join(' · ')}</span>
      <span role="status" className={styles.subtitleStatus} title={connected ? pianoText : (pianoHelp(piano) ?? pianoText)}>
        <span aria-hidden="true" className={connected ? styles.dotOn : styles.dotOff} />
        {pianoText}
        {connected || pianoHelp(piano) === undefined ? null : <span className={styles.visuallyHidden}> {pianoHelp(piano)}</span>}
      </span>
    </p>
  )
  // The status words (one line in the row, cut with an ellipsis; the whole text is the title and what a reader hears).
  const statusText =
    shownResult !== undefined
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
                : view.status
  // What the legend says besides the two hands: the staves, the practice hand, the faded hand and the loop.
  // In the sheet layouts the result row shares the status row with the legend, and needs the room: the words are left out then.
  const legendNote = (shownResult !== undefined && layout !== 'falling'
    ? []
    : [
        ...(layout === 'falling' ? [] : ['Top staff = right, bottom = left']),
        ...(layout === 'sheet' && hands.choice !== 'both' ? [`Practising: ${hands.choice} hand`] : []),
        ...(fadedHand !== undefined && fallingShown ? [`Faded = ${fadedHand} hand (not practising)`] : []),
        ...(looping ? [loopLegend(loop)] : [])
      ]
  ).join(' · ')
  const layoutSwitch = useMemo(
    () => (
      <div role="radiogroup" aria-label="Show" className={styles.segmented}>
        {(
          [
            ['falling', 'Falling notes', 'falling'],
            ['sheet', 'Sheet', 'sheet'],
            ['both', 'Notes + sheet', 'split']
          ] as const
        ).map(([value, label, icon]) => (
          <label key={value} className={styles.viewOption} title={label}>
            <input
              type="radio"
              name="play-view"
              value={value}
              checked={layout === value}
              onChange={() => chooseView(value)}
              className={styles.viewInput}
            />
            <span className={styles.viewLabel}>
              <Icon name={icon} size={20} />
              <span className={styles.visuallyHidden}>{label}</span>
            </span>
          </label>
        ))}
      </div>
    ),
    [layout, chooseView]
  )
  // The Show hands switch for the Settings panel: a real switch with the word On or Off and a one-line caption. Like the layout
  // choice it is made only when its own inputs change, so a key press does not redraw the controls.
  const handsSwitch = useMemo(
    () =>
      layout !== 'sheet' ? (
        <div className={styles.settingRow}>
          <label className={styles.switchLabel}>
            <input
              type="checkbox"
              role="switch"
              data-hands-toggle
              checked={handsOn}
              onChange={(e) => chooseHands(e.target.checked)}
              className={styles.switchInput}
              aria-describedby={HANDS_DESCRIPTION_ID}
            />
            Show hands
            <span aria-hidden="true" className={styles.switchWord}>
              {handsOn ? 'On' : 'Off'}
            </span>
          </label>
          <p className={styles.settingCaption} id={HANDS_DESCRIPTION_ID}>
            {HANDS_CAPTION}
          </p>
        </div>
      ) : null,
    [layout, handsOn, chooseHands]
  )

  // The Count-in and Metronome switches, built like Show hands and made only when their own inputs change.
  const clickSwitches = useMemo(
    () => (
      <>
        <div className={styles.settingRow}>
          <label className={styles.switchLabel}>
            <input
              type="checkbox"
              role="switch"
              data-count-in-toggle
              checked={clickSettings.countIn}
              onChange={(e) => setCountIn(e.target.checked)}
              className={styles.switchInput}
              aria-describedby={COUNT_IN_ID}
            />
            Count-in
            <span aria-hidden="true" className={styles.switchWord}>
              {clickSettings.countIn ? 'On' : 'Off'}
            </span>
          </label>
          <p className={styles.settingCaption} id={COUNT_IN_ID}>
            {COUNT_IN_CAPTION}
          </p>
        </div>
        <div className={styles.settingRow}>
          <label className={styles.switchLabel}>
            <input
              type="checkbox"
              role="switch"
              data-metronome-toggle
              checked={clickSettings.metronome}
              onChange={(e) => setMetronome(e.target.checked)}
              className={styles.switchInput}
              aria-describedby={METRONOME_ID}
            />
            Metronome
            <span aria-hidden="true" className={styles.switchWord}>
              {clickSettings.metronome ? 'On' : 'Off'}
            </span>
          </label>
          <p className={styles.settingCaption} id={METRONOME_ID}>
            {METRONOME_CAPTION}
          </p>
        </div>
      </>
    ),
    [clickSettings, setCountIn, setMetronome]
  )

  return (
    <>
      {/* The "Replay this run" link is in the result card (Falling notes) or in the result row (the sheet layouts). */}
      <Header title={song.title} subtitle={subtitle}>
        <SongStrip view={view} onListen={run.listen} onWatch={run.watch} onLearn={run.learn} onPause={run.pause} onRestart={run.restart} learnButtonRef={learnButton} playAlongButtonRef={playAlongButton} />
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
          settingsOpen={settingsOpen}
          onSettingsOpen={setSettingsOpen}
          layoutSwitch={layoutSwitch}
          loopButtonRef={loopButton}
          handsButtonRef={handsButton}
          speedButtonRef={speedButton}
        >
          {handsSwitch}
          {clickSwitches}
        </PlayControls>
      </Header>
      <div className={styles.content}>
        <div className={styles.statusRow} data-status-row="">
          <p
            className={shownResult !== undefined ? styles.visuallyHidden : learnWaiting ? styles.waitLine : styles.soundReason}
            data-chip={learnWaiting && shownResult === undefined ? '' : undefined}
            role="status"
            title={shownResult !== undefined ? undefined : learnWaiting ? waitingText(waitForKey.waitingFor, shownTimed.notes, clock.nowSeconds()) : statusText}
          >
            {learnWaiting ? (
              <>
                <span aria-hidden="true">{waitingText(waitForKey.waitingFor, shownTimed.notes, clock.nowSeconds())}</span>
                {/* What a screen reader says: the same words with each sharp spelled out. */}
                <span className={styles.visuallyHidden}> {waitingText(waitForKey.waitingFor, shownTimed.notes, clock.nowSeconds(), true)}</span>
              </>
            ) : (
              statusText
            )}
            {/* A step note that comes up during a run is said here, with the status; the finish announcement has its own. */}
            {stepNoteShown !== undefined ? (
              <span className={styles.visuallyHidden}> {stepNoteShown}</span>
            ) : null}
          </p>
          {shownResult !== undefined && layout !== 'falling' ? <ResultRow result={shownResult} onLoopBars={onLoopBars} onStep={onStep} replayId={replayRunId} /> : null}
          <ScoreBlock
            hidden={shownResult !== undefined}
            line={noKeysPlayed ? '' : showMatch ? matchStatusText(matching.summary, activity === 'finished', looping ? round : undefined, activity === 'learn' ? 'learn' : 'watch') : listenRound}
          />
          {stepNoteShown !== undefined ? (
            <span aria-hidden="true" className={styles.matchLine}>
              {stepNoteShown}
            </span>
          ) : null}
          {view.soundLink || piano?.ok === false || noKeysPlayed ? (
            <a href="#/sound" className="button button-secondary">
              Open Sound & Delay
            </a>
          ) : null}
          {/* The current Hands and Loop choices; each opens the same menu as the button in Settings. In the sheet layouts the result row
              needs the room, so they wait until it is gone (the same choices are in Settings). */}
          <div className={styles.chips} hidden={shownResult !== undefined && layout !== 'falling'}>
            <button type="button" className={styles.chip} data-settings-chip="hands" data-settings-opener="" aria-label={`${handsChipLabel(hands.choice)}, change`} onClick={() => openMenu(handsButton)}>
              {handsChipLabel(hands.choice)}
            </button>
            <button type="button" className={styles.chip} data-settings-chip="loop" data-settings-opener="" aria-label={`${loopLabel(loop)}, change`} onClick={() => openMenu(loopButton)}>
              {loopLabel(loop)}
            </button>
          </div>
          <p className={styles.legend} id="play-legend">
            {layout === 'sheet' ? null : (
              <>
                {/* The same picture as a falling note: a small rounded block in the hand's colour with its letter. */}
                <span className={styles.legendItem} data-legend-item="">
                  <span className={`${styles.swatch} ${styles.swatchRight}`} data-legend-shape="rounded" aria-hidden="true">
                    R
                  </span>
                  Right
                </span>
                <span className={styles.legendItem} data-legend-item="">
                  <span className={`${styles.swatch} ${styles.swatchLeft}`} data-legend-shape="rounded" aria-hidden="true">
                    L
                  </span>
                  Left
                </span>
              </>
            )}
            {legendNote === '' ? null : (
              <span className={styles.legendNote} title={legendNote}>
                {legendNote}
              </span>
            )}
            <span className={styles.legendItem} data-legend-item="">
              <span className={`${styles.shape} ${keys.pedal ? styles.shapePedalDown : styles.shapePedalUp}`} data-legend-shape="circle" aria-hidden="true" />
              {keys.pedal ? 'Pedal down' : 'Pedal up'}
            </span>
          </p>
        </div>
        <div className={styles.hintRow} data-hint-row="">
          {/* While the hands are drawn for a run that is going, their sentence has the line, in full and wrapping; the three mode
              explanations go off the screen then (they stay for a reader: the mode buttons point at them). */}
          <p className={handsLine ? `${styles.hint} ${styles.hintHands}` : styles.hint}>
            <span id="play-hint-listen" className={handsLine ? styles.visuallyHidden : undefined}>
              Listen: hear the song.
            </span>{' '}
            <span id="play-hint-play-along" className={handsLine ? styles.visuallyHidden : undefined}>
              {PLAY_ALONG_HINT}
            </span>{' '}
            <span id="play-hint-learn" className={handsLine ? styles.visuallyHidden : undefined}>
              {LEARN_HINT}
            </span>
            {/* A song read from a video can have small slips, so the first try is slow and with one hand. */}
            {song.source.kind === 'video' ? (
              <>
                {' '}
                <span id="play-hint-video" className={handsLine ? styles.visuallyHidden : undefined}>
                  {videoAdvice(tempo.percent)}
                </span>
              </>
            ) : null}
            {/* What the circles and the bar on the keys mean: only while the hands are drawn for a run that is going. */}
            {handsLine ? (
              <span id="play-hint-hands">{HANDS_SENTENCE}</span>
            ) : null}
          </p>
          <p className={styles.keysDown}>{activity === 'finished' ? '' : keysDownLine(keys)}</p>
        </div>
        {plan.cut ? (
          <p className={styles.compact}>Listen plays only the first part of this long song.</p>
        ) : null}

        <div className={styles.bottom}>
          <div className={styles.stage} data-stage>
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
                {shownResult !== undefined && layout === 'falling' ? (
                  <ResultCard result={shownResult} songTitle={song.title} onLoopBars={onLoopBars} onStep={onStep} onPlayAgain={onPlayAgain} replayId={replayRunId} />
                ) : null}
                <FallingNotes timed={shownTimed} clock={clock} onSounding={onSounding} endS={endLimit} onEnd={onEnd} marks={matching.marks} fadedHand={fadedHand} />
              </div>
            ) : null}
            <Keyboard lit={lit} feedback={matching.keyMarks} feedbackSeq={matching.keySeq} fingers={keyFingers} zones={zones} overlay={handsShown ? <Hands notes={shownTimed.notes} clock={clock} active={handsFollow} fadedHand={fadedHand} /> : undefined} />
          </div>
        </div>
      </div>
    </>
  )
}
