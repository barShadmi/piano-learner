// The Replay screen: a saved run shown as two lanes, "The song" and "What you played", that move together, with every
// mistake marked in the lanes and listed in words under them. It makes no sound: it only draws what happened.
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { HistoryRunDetail, RunDetail } from '../../../shared/history'
import { appStorage } from '../appStorage'
import { fingerSong } from '../../../shared/fingering'
import { loadFingers } from '../../../shared/fingers'
import { buildReplay, OLD_RUN_WORDS, summaryWords, type Mark } from '../../../shared/replay'
import { validateSong, type Song } from '../../../shared/song'
import sampleJson from '../../../shared/song/samples/canon-opening.json'
import ReplayLane, { type ReplayTime } from './ReplayLane'
import { clockText, jumpTimeFor, keyStepFor, pitchSpan, runLine, sliderText } from './replayView'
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
const NO_DETAIL = 'The details of this run could not be kept, so there is no replay.'
const NO_SONG = 'The song of this run is no longer in your library.'

export default function Replay({ runId }: { runId: number | undefined }) {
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

  const title = loaded.kind === 'ready' ? `Replay: ${loaded.song.title}` : 'Replay'
  return (
    <main className={styles.screen}>
      <div className={styles.titleLine}>
        <a href="#/" className={`button ${styles.back}`}>
          Back to your songs
        </a>
        {loaded.kind === 'ready' ? (
          <a href={playHref(loaded.run.songId)} className={`button button-secondary ${styles.back}`}>
            Practise this song
          </a>
        ) : null}
      </div>
      <h1 className={styles.title}>{title}</h1>
      {loaded.kind === 'loading' ? (
        <p className={styles.status} role="status">
          Loading the replay…
        </p>
      ) : null}
      {loaded.kind === 'problem' ? (
        <p className={styles.status} role="status">
          {loaded.message}
        </p>
      ) : null}
      {loaded.kind === 'ready' ? <ReplayRun run={loaded.run} song={loaded.song} /> : null}
    </main>
  )
}

// '#/play' is the sample; a library song has its id in the address.
function playHref(songId: string): string {
  return SAMPLE !== undefined && songId === SAMPLE.id ? '#/play' : `#/play/${songId}`
}

// The marks that are only a glyph in the list: a shape for each kind, never colour alone.
const GLYPH: Record<Mark['kind'], string> = { missed: '○', early: '◂', late: '▸', wrong: '✕' }
const KIND_WORDS: Record<Mark['kind'], string> = { missed: 'Missed', early: 'Early', late: 'Late', wrong: 'Wrong key' }

function ReplayRun({ run, song }: { run: HistoryRunDetail; song: Song }) {
  const detail: RunDetail | undefined = run.detail
  // The same fingered song Play shows: the suggested fingers, with Bar's own choices on top.
  const fingered = useMemo(() => fingerSong(song, loadFingers(appStorage(), song.id)), [song])
  const replay = useMemo(() => buildReplay(fingered, detail, run.tempoPercent), [fingered, detail, run.tempoPercent])
  // A one-hand run did not ask for the other hand: that hand's notes are dim and carry no "missed" mark.
  const fadedHand = run.hands === 'right' ? 'left' : run.hands === 'left' ? 'right' : undefined
  const span = useMemo(() => pitchSpan([...replay.lanes.correct, ...replay.lanes.played]), [replay])
  const ghosts = useMemo(() => {
    const missed = new Set(replay.marks.filter((m) => m.kind === 'missed').map((m) => m.noteId))
    return replay.lanes.correct.filter((n) => missed.has(n.id))
  }, [replay])
  const total = replay.durationS

  const time = useRef<ReplayTime>({ nowS: 0, listeners: new Set(), scrollers: new Set() })
  const [nowS, setNowS] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState<50 | 100>(100)

  const move = useCallback((to: number): void => {
    time.current.nowS = to
    setNowS(to)
    for (const draw of time.current.listeners) draw()
  }, [])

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
    setPlaying((now) => !now)
  }
  const onKey = (event: KeyboardEvent<HTMLInputElement>): void => {
    const to = keyStepFor(event.key, time.current.nowS, total)
    if (to === undefined) return
    event.preventDefault()
    move(to)
  }

  if (detail === undefined) {
    return (
      <>
        <p className={styles.line}>{runLine(run)}</p>
        <p className={styles.status} role="status">
          {run.detailDropped ? NO_DETAIL : OLD_RUN_WORDS}
        </p>
      </>
    )
  }

  return (
    <>
      <p className={styles.line}>{runLine(run)}</p>
      <p className={styles.summary}>{summaryWords(replay.marks)}</p>

      <div className={styles.transport}>
        <button type="button" className={`button ${styles.control}`} onClick={toggle}>
          {playing ? 'Pause' : 'Play'}
        </button>
        <div role="group" aria-label="Replay speed" className={styles.speeds}>
          {([50, 100] as const).map((value) => (
            <button
              key={value}
              type="button"
              className={`button button-secondary ${styles.control} ${speed === value ? styles.speedOn : ''}`}
              aria-pressed={speed === value}
              onClick={() => setSpeed(value)}
            >
              {`${value}%`}
            </button>
          ))}
        </div>
        <input
          type="range"
          className={styles.slider}
          aria-label="Time"
          min={0}
          max={total}
          step={0.1}
          value={nowS}
          aria-valuetext={sliderText(nowS, total)}
          onChange={(event) => move(Number(event.target.value))}
          onKeyDown={onKey}
        />
        <span className={styles.clock} aria-hidden="true">
          {sliderText(nowS, total)}
        </span>
      </div>

      <div className={styles.lanes}>
        <section className={styles.laneBox}>
          <h2 className={styles.laneTitle}>The song</h2>
          <ReplayLane kind="song" notes={replay.lanes.correct} span={span} fadedHand={fadedHand} time={time} label={`The song: ${replay.lanes.correct.length} notes`} />
        </section>
        <section className={styles.laneBox}>
          <h2 className={styles.laneTitle}>What you played</h2>
          <ReplayLane
            kind="played"
            notes={replay.lanes.played}
            ghosts={ghosts}
            marks={replay.marks}
            span={span}
            fadedHand={fadedHand}
            time={time}
            label={`What you played: ${replay.lanes.played.filter((n) => !n.wrong).length} notes right, ${replay.marks.length} mistakes marked`}
          />
        </section>
      </div>
      <p className={styles.legend}>Right hand (blue, R) · Left hand (orange, L) · Number = finger · Dashed outline = missed · Cross = wrong key · Tick = early or late</p>

      <h2 className={styles.listTitle}>Mistakes</h2>
      {replay.marks.length === 0 ? (
        <p className={styles.status}>No mistakes in this run.</p>
      ) : (
        <ul className={styles.markList} data-mark-list="">
          {replay.marks.map((mark, i) => (
            <li key={`${mark.kind}-${mark.noteId ?? i}-${mark.atS}`}>
              <button type="button" className={`button button-secondary ${styles.markButton}`} onClick={() => move(jumpTimeFor(mark.atS, total))}>
                <span className={styles.markTime}>{clockText(mark.atS)}</span>
                <span className={styles.markGlyph} aria-hidden="true">
                  {GLYPH[mark.kind]}
                </span>
                <span className={styles.markKind}>{KIND_WORDS[mark.kind]}</span>
                <span>{mark.words}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
