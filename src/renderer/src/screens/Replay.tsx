// The Replay screen: a saved run shown as two lanes, "The song" and "What you played", that move together, with every
// mistake marked in the lanes and listed in words under them. It draws what happened; "Hear it" asks the native sound engine to play a lane (the sound never runs here).
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { HistoryRunDetail, RunDetail } from '../../../shared/history'
import { appStorage } from '../appStorage'
import { fingerSong } from '../../../shared/fingering'
import { loadFingers } from '../../../shared/fingers'
import { buildReplay, MARK_GLYPH, MARK_WORDS, OLD_RUN_WORDS, summaryWords, type Mark } from '../../../shared/replay'
import { validateSong, type Song } from '../../../shared/song'
import sampleJson from '../../../shared/song/samples/canon-opening.json'
import ScreenBar from './ScreenBar'
import { useHearLane } from './useHearLane'
import ReplayLane, { type ReplayTime } from './ReplayLane'
import { clockText, jumpTimeFor, keyStepFor, marksFor, movedText, pitchSpan, runLine, sliderText } from './replayView'
import { Icon } from '../icons'
import type { ReplayFrom } from '../routes'
import page from '../styles/page.module.css'
import a11yStyles from '../styles/a11y.module.css'
import styles from './Replay.module.css'

// The bundled sample song is not in the library, so a run of it takes the song from here.
const sampleCheck = validateSong(sampleJson)
const SAMPLE: Song | undefined = sampleCheck.ok ? sampleCheck.song : undefined

type Loaded =
  | { kind: 'loading' }
  | { kind: 'problem'; message: string }
  | { kind: 'ready'; run: HistoryRunDetail; song: Song }

const BAD_LINK = 'This replay link is not valid.'
const NO_RUN = 'That run could not be found.'
const NO_DETAIL = 'This run has no replay. Its notes were too many, or damaged, to save.'
const NO_SONG = "This song was deleted, so this run cannot be replayed."
const LOADING = 'Loading the replay…'

// Where the way back goes: to the screen the link came from when it said so, else to the songs.
const BACK = {
  songs: { href: '#/', label: 'Back to your songs' },
  progress: { href: '#/progress', label: 'Back to your progress' }
}

export default function Replay({ runId, from }: { runId: number | undefined; from?: ReplayFrom }) {
  const back = BACK[from ?? 'songs']
  const [loaded, setLoaded] = useState<Loaded>(() => (runId === undefined ? { kind: 'problem', message: BAD_LINK } : { kind: 'loading' }))

  useEffect(() => {
    if (runId === undefined) return
    let cancelled = false
    const show = (next: Loaded): void => {
      if (!cancelled) setLoaded(next)
    }
    const load = async (): Promise<void> => {
      let run: HistoryRunDetail | undefined
      try {
        run = await window.pianoLearner.history.getRun(runId)
      } catch {
        run = undefined
      }
      if (run === undefined) return show({ kind: 'problem', message: NO_RUN })
      if (SAMPLE !== undefined && run.songId === SAMPLE.id) return show({ kind: 'ready', run, song: SAMPLE })
      try {
        const reply = await window.pianoLearner.songs.get(run.songId)
        show(reply.ok ? { kind: 'ready', run, song: reply.song } : { kind: 'problem', message: NO_SONG })
      } catch {
        show({ kind: 'problem', message: NO_SONG })
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [runId])

  // The one status line, always on the page: loading, a problem, why there is no replay, and where a jump to a mistake went.
  const [moved, setMoved] = useState<string | undefined>(undefined)
  const title = loaded.kind === 'ready' ? `Replay: ${loaded.song.title}` : 'Replay'
  const noReplay = loaded.kind === 'ready' && loaded.run.detail === undefined
  // While the replay shows, the line is only for a screen reader (where a jump went); a message Bar must read stays on the page.
  const showing = loaded.kind === 'ready' && !noReplay
  const status =
    loaded.kind === 'loading'
      ? LOADING
      : loaded.kind === 'problem'
        ? loaded.message
        : noReplay
          ? loaded.run.detailDropped
            ? NO_DETAIL
            : OLD_RUN_WORDS
          : (moved ?? '')
  return (
    <main className={styles.screen}>
      <ScreenBar back={back} title={title}>
        {loaded.kind === 'ready' ? (
          <a href={playHref(loaded.run.songId)} className="button">
            Practise this song
          </a>
        ) : null}
      </ScreenBar>
      <div className={styles.content}>
        <p className={showing ? a11yStyles.visuallyHidden : styles.status} role="status">
          {status}
        </p>
        {loaded.kind === 'problem' ? (
          <a href={back.href} className={page.textLink}>
            {back.label}
          </a>
        ) : null}
        {loaded.kind === 'ready' ? <ReplayRun run={loaded.run} song={loaded.song} onMoved={setMoved} /> : null}
      </div>
    </main>
  )
}

// '#/play' is the sample; a library song has its id in the address.
function playHref(songId: string): string {
  return SAMPLE !== undefined && songId === SAMPLE.id ? '#/play' : `#/play/${songId}`
}

// The shape of each kind in the list: the same as in the lanes (a dashed box, a left arrow, a right arrow, a cross), never colour alone.
function Shape({ kind }: { kind: Mark['kind'] }) {
  return (
    <span className={styles.markGlyph} data-glyph={kind} aria-hidden="true">
      {kind === 'missed' ? <span className={styles.dashedBox} /> : MARK_GLYPH[kind]}
    </span>
  )
}

// The list of mistakes. It does not change while the replay plays, so it does not draw again with the clock.
const MarkList = memo(function MarkList({ marks, total, onJump }: { marks: readonly Mark[]; total: number; onJump: (to: number) => void }) {
  return (
    <ul className={styles.markList} data-mark-list="">
      {marks.map((mark, i) => (
        <li key={`${mark.kind}-${mark.noteId ?? i}-${mark.atS}`}>
          <button type="button" className={styles.markButton} onClick={() => onJump(jumpTimeFor(mark.atS, total))}>
            <span className={styles.markTime}>{clockText(mark.atS)}</span>
            <Shape kind={mark.kind} />
            <span className={styles.markKind}>{MARK_WORDS[mark.kind]}</span>
            <span>{mark.words}</span>
          </button>
        </li>
      ))}
    </ul>
  )
})

function ReplayRun({ run, song, onMoved }: { run: HistoryRunDetail; song: Song; onMoved: (text: string | undefined) => void }) {
  const detail: RunDetail | undefined = run.detail
  const speedLabel = useId()
  // The same fingered song Play shows: the suggested fingers, with Bar's own choices on top.
  const fingered = useMemo(() => fingerSong(song, loadFingers(appStorage(), song.id)), [song])
  const replay = useMemo(() => buildReplay(fingered, detail, run.tempoPercent), [fingered, detail, run.tempoPercent])
  // A Learn run waits for the right key, so it has no early or late: its replay never says those words or draws those arrows.
  const timing = run.mode !== 'learn'
  const marks = useMemo(() => marksFor(run.mode, replay.marks), [run.mode, replay.marks])
  // A one-hand run did not ask for the other hand: that hand's notes are dim and carry no "missed" mark.
  const fadedHand = run.hands === 'right' ? 'left' : run.hands === 'left' ? 'right' : undefined
  const span = useMemo(() => pitchSpan([...replay.lanes.correct, ...replay.lanes.played]), [replay])
  const ghosts = useMemo(() => {
    const missed = new Set(marks.filter((m) => m.kind === 'missed').map((m) => m.noteId))
    return replay.lanes.correct.filter((n) => missed.has(n.id))
  }, [replay, marks])
  const total = replay.durationS

  const time = useRef<ReplayTime>({ nowS: 0, listeners: new Set(), scrollers: new Set() })
  const [nowS, setNowS] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState<50 | 100>(100)
  const { hearing, reason, hear, stop: stopHearing } = useHearLane()
  const hearButton = (lane: 'song' | 'played', name: string, notes: typeof replay.lanes.correct) => (
    <button
      type="button"
      className={styles.hearButton}
      aria-label={`${hearing === lane ? 'Stop' : 'Hear it'}: ${name}`}
      onClick={() => (hearing === lane ? stopHearing() : hear(lane, notes))}
    >
      <Icon name={hearing === lane ? 'pause' : 'play'} size={16} />
      {hearing === lane ? 'Stop' : 'Hear it'}
    </button>
  )

  const move = useCallback((to: number): void => {
    time.current.nowS = to
    setNowS(to)
    for (const draw of time.current.listeners) draw()
  }, [])
  // A jump from the list of mistakes says where it went, for a screen reader that cannot see the lanes move.
  const jump = useCallback(
    (to: number): void => {
      move(to)
      onMoved(movedText(to, total))
    },
    [move, onMoved, total]
  )

  // While playing, the time follows the clock of the screen. The lanes are drawn every frame; the slider and its words about ten times a second.
  useEffect(() => {
    if (!playing) return
    let last = performance.now()
    let shown = Math.floor(time.current.nowS * 10)
    let frame = 0
    const tick = (): void => {
      const at = performance.now()
      const next = Math.min(total, time.current.nowS + ((at - last) / 1000) * (speed / 100))
      last = at
      time.current.nowS = next
      for (const draw of time.current.listeners) draw()
      if (Math.floor(next * 10) !== shown) {
        shown = Math.floor(next * 10)
        setNowS(next)
      }
      if (next >= total) {
        setNowS(next)
        setPlaying(false)
        return
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing, speed, total])

  const toggle = (): void => {
    if (!playing && time.current.nowS >= total) move(0)
    onMoved(undefined)
    setPlaying((now) => !now)
  }
  const onKey = (event: KeyboardEvent<HTMLInputElement>): void => {
    const to = keyStepFor(event.key, time.current.nowS, total)
    if (to === undefined) return
    event.preventDefault()
    move(to)
    onMoved(undefined)
  }

  if (detail === undefined) return <p className={styles.line}>{runLine(run)}</p>

  return (
    <>
      <p className={styles.line}>{runLine(run)}</p>
      <p className={styles.summary}>{summaryWords(marks)}</p>

      <div className={styles.transport}>
        <button type="button" className={`${styles.control} ${styles.playButton}`} aria-label={playing ? 'Pause' : 'Play'} onClick={toggle}>
          <Icon name={playing ? 'pause' : 'play'} size={20} />
        </button>
        <div className={styles.speedBox}>
          <span id={speedLabel} className={styles.speedLabel}>
            Replay speed
          </span>
          <div role="group" aria-labelledby={speedLabel} className={page.segmented}>
            {(
              [
                [100, '100% speed'],
                [50, '50% speed']
              ] as const
            ).map(([value, words]) => (
              <button
                key={value}
                type="button"
                className={speed === value ? `${page.segment} ${page.segmentOn}` : page.segment}
                aria-pressed={speed === value}
                onClick={() => setSpeed(value)}
              >
                {words}
              </button>
            ))}
          </div>
        </div>
        <input
          type="range"
          className={styles.slider}
          aria-label="Replay time"
          min={0}
          max={total}
          step={0.1}
          value={nowS}
          aria-valuetext={sliderText(nowS, total)}
          onChange={(event) => {
            move(Number(event.target.value))
            onMoved(undefined)
          }}
          onKeyDown={onKey}
        />
        <span className={styles.clock} aria-hidden="true">
          {sliderText(nowS, total)}
        </span>
      </div>

      {reason === undefined ? null : (
        <p className={styles.status} role="status" data-hear-reason="">
          {reason}
        </p>
      )}
      <div className={styles.lanes}>
        <section className={styles.laneBox}>
          <div className={styles.laneHead}>
            <h2 className={styles.laneTitle}>The song</h2>
            {hearButton('song', 'The song', replay.lanes.correct)}
          </div>
          <ReplayLane kind="song" notes={replay.lanes.correct} span={span} fadedHand={fadedHand} time={time} label={`The song: ${replay.lanes.correct.length} notes`} />
        </section>
        <section className={styles.laneBox}>
          <div className={styles.laneHead}>
            <h2 className={styles.laneTitle}>What you played</h2>
            {hearButton('played', 'What you played', replay.lanes.played)}
          </div>
          <ReplayLane
            kind="played"
            notes={replay.lanes.played}
            ghosts={ghosts}
            marks={marks}
            span={span}
            fadedHand={fadedHand}
            time={time}
            label={`What you played: ${replay.lanes.played.filter((n) => n.press === undefined).length} notes right, ${marks.length} mistakes marked`}
          />
        </section>
      </div>
      <p className={styles.legend} data-legend="">
        Right hand (blue, R) · Left hand (orange, L) · Number = finger · <span className={styles.dashedBox} aria-hidden="true" /> Dashed box = missed · {MARK_GLYPH.again} Round arrow = played again · {MARK_GLYPH.wrong} Cross = wrong key
        {timing ? (
          <>
            {' · '}
            {MARK_GLYPH.early} Left arrow = early · {MARK_GLYPH.late} Right arrow = late
          </>
        ) : null}
      </p>

      <h2 className={styles.listTitle}>Mistakes ({marks.length})</h2>
      {marks.length === 0 ? <p className={styles.status}>No mistakes in this run.</p> : <MarkList marks={marks} total={total} onJump={jump} />}
    </>
  )
}
