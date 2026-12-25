import { useCallback, useEffect, useId, useRef, useState } from 'react'
import sampleJson from '../../../shared/song/samples/canon-opening.json'
import type { ProgressData, RunDetail } from '../../../shared/history'
import { saveLoop } from '../../../shared/loop'
import { slipSummary, type BarSlips } from '../../../shared/slipSummary'
import { validateSong, type Song } from '../../../shared/song'
import { measureStartSeconds, songNotesInSeconds } from '../../../shared/songTime'
import { appStorage } from '../appStorage'
import { GONE_SONG_TITLE, perSong, weekSummary, type SetupDay, type SetupProgress, type SongProgress } from '../../../shared/progress'
import type { SongSummary } from '../../../shared/songs'
import { ScreenTitle } from '../ShellSlots'
import page from '../styles/page.module.css'
import styles from './Progress.module.css'

// The chart's own drawing space. The picture scales to the card's width.
const WIDTH = 480
const HEIGHT = 200
const LEFT = 48
const RIGHT = 32
const TOP = 16
const BOTTOM = 56

// The bundled sample is not in the songs folder, so the song list never has it (the Library adds it the same way).
const SAMPLE = { id: sampleJson.id, title: sampleJson.title }
const sampleCheck = validateSong(sampleJson)
const SAMPLE_SONG: Song | undefined = sampleCheck.ok ? sampleCheck.song : undefined

const SLIP_RUNS = 10
const SLIP_BATCH = 3

// '#/play' is the sample; a library song has its id in the address.
const playHref = (songId: string): string => (songId === SAMPLE.id ? '#/play' : `#/play/${songId}`)

// Sets the song's loop to these bars, then opens Play on it.
function practiseBars(songId: string, loop: BarSlips['loop']): void {
  saveLoop(appStorage(), songId, { on: true, ...loop })
  window.location.hash = playHref(songId)
}

// The song's trouble bars over its last saved runs. Nothing (undefined) when the song or runs cannot be read.
async function loadSlips(songId: string): Promise<{ slips: BarSlips[]; barCount: number } | undefined> {
  let song: Song | undefined
  if (songId === SAMPLE.id) song = SAMPLE_SONG
  else {
    const reply = await window.pianoLearner.songs.get(songId)
    song = reply.ok ? reply.song : undefined
  }
  if (song === undefined) return undefined
  const runs = await window.pianoLearner.history.listRuns(songId, SLIP_RUNS)
  const details: RunDetail[] = []
  for (let i = 0; i < runs.length; i += SLIP_BATCH) {
    const batch = await Promise.all(
      runs.slice(i, i + SLIP_BATCH).map((run) => window.pianoLearner.history.getRun(run.id).then((r) => r?.detail, () => undefined))
    )
    for (const detail of batch) if (detail !== undefined) details.push(detail)
  }
  const startById = new Map(songNotesInSeconds(song).notes.map((n) => [n.id, n.startS]))
  const starts = measureStartSeconds(song)
  return { slips: slipSummary(details, startById, starts), barCount: starts.length }
}

// Songs that are gone all share one title: number them when there are several, so the cards can be told apart.
function numberGone(cards: SongProgress[]): SongProgress[] {
  const gone = cards.filter((card) => card.title === GONE_SONG_TITLE).length
  if (gone < 2) return cards
  let next = 0
  return cards.map((card) => (card.title === GONE_SONG_TITLE ? { ...card, title: `${card.title} (${++next})` } : card))
}

// "10 Mar" from "2025-03-10". The day is already local, so no time zone is applied.
function dayLabel(day: string): string {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, date)).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC'
  })
}

// The one name for the main score: Learn waits for the right key, so it counts the notes right the first time;
// Play along counts the notes right and, separately, the notes on time.
const bestName = (mode: SetupProgress['mode']): string => (mode === 'learn' ? 'right first time' : 'notes right')

function weekText(week: { days: number; runs: number }): string {
  return `You practised on ${week.days} of the last 7 days: ${week.runs} ${week.runs === 1 ? 'run' : 'runs'}.`
}

const EMPTY_TEXT = 'No runs yet. Play a song to the end in Play along or Learn and it shows up here.'
const LOADING_TEXT = 'Loading your progress…'
const RUNS_PROBLEM = 'Your progress could not be read. Press Try again.'
const SONGS_PROBLEM = 'Your song names could not be read. Press Try again.'

const DAY_MS = 24 * 60 * 60 * 1000
const MIN_LABEL_GAP = 64
const DOT = 4
// The whole day count of "2025-03-10", so days are placed by the real calendar and a gap of days is a gap on the chart.
const dayNumber = (day: string): number => {
  const [year, month, date] = day.split('-').map(Number)
  return Math.round(Date.UTC(year, month - 1, date) / DAY_MS)
}

type Shape = 'circle' | 'square' | 'triangle'
const SHAPES: Shape[] = ['circle', 'square', 'triangle']
const SHAPE_GLYPHS: Record<Shape, string> = { circle: '\u25CF', square: '\u25A0', triangle: '\u25B2' }

function Dot({ shape, cx, cy }: { shape: Shape; cx: number; cy: number }) {
  if (shape === 'circle') return <circle className={styles.dot} cx={cx} cy={cy} r={DOT} />
  if (shape === 'square') return <rect className={styles.dot} data-dot x={cx - DOT} y={cy - DOT} width={DOT * 2} height={DOT * 2} />
  return <polygon className={styles.dot} data-dot points={`${cx},${cy - DOT - 1} ${cx + DOT + 1},${cy + DOT} ${cx - DOT - 1},${cy + DOT}`} />
}

// The chart has a short name; the numbers are in the table under it.
function Chart({ label, days, mode }: { label: string; days: SetupDay[]; mode: SetupProgress['mode'] }) {
  const first = dayNumber(days[0].day)
  const span = dayNumber(days[days.length - 1].day) - first
  const x = (day: string): number => (span === 0 ? (LEFT + WIDTH - RIGHT) / 2 : LEFT + ((dayNumber(day) - first) * (WIDTH - LEFT - RIGHT)) / span)
  const y = (percent: number): number => TOP + ((100 - percent) * (HEIGHT - TOP - BOTTOM)) / 100
  const speeds = [...new Set(days.map((d) => d.tempo))].sort((p, q) => p - q)
  const shapeOf = (tempo: number): Shape => SHAPES[speeds.indexOf(tempo) % SHAPES.length]
  // One line for each stretch of days at the same speed: it never joins two speeds.
  const stretches: SetupDay[][] = []
  for (const day of days) {
    const last = stretches[stretches.length - 1]
    if (last && last[0].tempo === day.tempo) last.push(day)
    else stretches.push([day])
  }
  const labelled = days.reduce<SetupDay[]>((kept, day) => (kept.length > 0 && x(day.day) - x(kept[kept.length - 1].day) < MIN_LABEL_GAP ? kept : [...kept, day]), [])
  return (
    <>
      <p className={styles.caption}>{`Best ${bestName(mode)} each day`}</p>
      <svg className={styles.chart} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={`Best ${bestName(mode)} per day: ${label}.`}>
        {[0, 50, 100].map((percent) => (
          <g key={percent}>
            <line className={styles.grid} x1={LEFT} x2={WIDTH - RIGHT} y1={y(percent)} y2={y(percent)} />
            <text className={styles.label} x={LEFT - 8} y={y(percent)} textAnchor="end" dominantBaseline="middle">
              {`${percent}%`}
            </text>
          </g>
        ))}
        {stretches.map((stretch) =>
          stretch.length > 1 ? <polyline key={stretch[0].day} className={styles.line} points={stretch.map((d) => `${x(d.day)},${y(d.bestPitch)}`).join(' ')} fill="none" /> : null
        )}
        {days.map((day) => (
          <Dot key={day.day} shape={shapeOf(day.tempo)} cx={x(day.day)} cy={y(day.bestPitch)} />
        ))}
        {labelled.map((day) => (
          <g key={day.day}>
            <text className={styles.label} x={x(day.day)} y={HEIGHT - 32} textAnchor="middle">
              {dayLabel(day.day)}
            </text>
            <text className={styles.label} x={x(day.day)} y={HEIGHT - 12} textAnchor="middle">
              {`at ${day.tempo}%`}
            </text>
          </g>
        ))}
      </svg>
      {speeds.length > 1 ? (
        <ul className={styles.key} data-key aria-label="Dot shapes by speed">
          {speeds.map((tempo) => (
            <li key={tempo}>
              <span aria-hidden="true">{SHAPE_GLYPHS[shapeOf(tempo)]}</span>
              {` ${tempo}% speed`}
            </li>
          ))}
        </ul>
      ) : null}
    </>
  )
}

function Numbers({ label, setup }: { label: string; setup: SetupProgress }) {
  const [open, setOpen] = useState(false)
  return (
    <details className={styles.details} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className={styles.summary}>{open ? 'Hide the numbers' : 'Show the numbers'}</summary>
      <table className={styles.table} aria-label={`Numbers for ${label}`}>
        <thead>
          <tr>
            <th scope="col">Day</th>
            <th scope="col">Speed</th>
            <th scope="col">Runs</th>
            <th scope="col">{`Best ${bestName(setup.mode)}`}</th>
            {setup.mode === 'learn' ? null : <th scope="col">Best on time</th>}
          </tr>
        </thead>
        <tbody>
          {setup.days.map((day) => (
            <tr key={day.day}>
              <th scope="row">{dayLabel(day.day)}</th>
              <td>{`${day.tempo}%`}</td>
              <td>{day.runs}</td>
              <td>{`${day.bestPitch}%`}</td>
              {setup.mode === 'learn' ? null : <td>{day.bestTiming !== undefined ? `${day.bestTiming}%` : 'Not measured'}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  )
}

function Setup({ songTitle, setup }: { songTitle: string; setup: SetupProgress }) {
  const headingId = useId()
  const label = `${songTitle}, ${setup.title}`
  return (
    <section className={styles.setup} aria-labelledby={headingId}>
      <h3 className={styles.setupTitle} id={headingId}>
        {setup.title}
      </h3>
      <p className={styles.trend}>{setup.trend}</p>
      {setup.mode === 'learn' ? <p className={styles.trend}>Learn has no timing.</p> : null}
      <p className={styles.best}>{`Best: ${setup.bestPitch}% ${bestName(setup.mode)} at ${setup.bestTempo}% speed`}</p>
      <Chart label={label} days={setup.days} mode={setup.mode} />
      <Numbers label={label} setup={setup} />
      {setup.lastRunId !== undefined ? (
        <a className={page.textLink} href={`#/replay/${setup.lastRunId}?from=progress`} aria-label={`Replay your last run: ${label}`}>
          Replay your last run
        </a>
      ) : null}
    </section>
  )
}

const rangeText = (loop: BarSlips['loop']): string => (loop.fromBar === loop.toBar ? `bar ${loop.fromBar}` : `bars ${loop.fromBar} to ${loop.toBar}`)

// Up to three bars that often go wrong, each with a button that sets the loop for the song and opens Play. Nothing until it has them.
function WhereISlip({ songId, songTitle }: { songId: string; songTitle: string }) {
  const headingId = useId()
  const [found, setFound] = useState<Awaited<ReturnType<typeof loadSlips>>>(undefined)
  useEffect(() => {
    let cancelled = false
    loadSlips(songId).then(
      (result) => {
        if (!cancelled) setFound(result)
      },
      () => undefined
    )
    return () => {
      cancelled = true
    }
  }, [songId])
  if (found === undefined || found.slips.length === 0) return null
  return (
    <section className={styles.slips} aria-labelledby={headingId}>
      <h3 className={styles.setupTitle} id={headingId}>
        Where I slip
      </h3>
      <ul className={styles.slipList}>
        {found.slips.map((slip) => (
          <li key={slip.bar} className={styles.slipRow}>
            <span className={styles.slipText}>{slip.text}</span>
            <button type="button" className={`button button-secondary ${page.soft}`} aria-label={`Practise ${rangeText(slip.loop)} of ${songTitle}`} onClick={() => practiseBars(songId, slip.loop)}>
              {`Practise ${rangeText(slip.loop)}`}
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Card({ song }: { song: SongProgress }) {
  return (
    <li className={styles.card}>
      <div className={styles.cardHead}>
        <h2 className={styles.songTitle}>{song.title}</h2>
        <p className={styles.first}>{`First practised ${dayLabel(song.firstDay)}.`}</p>
      </div>
      <div className={styles.setups}>
        {song.setups.map((setup) => (
          <Setup key={`${setup.mode}/${setup.hands}`} songTitle={song.title} setup={setup} />
        ))}
      </div>
      <WhereISlip songId={song.songId} songTitle={song.title} />
    </li>
  )
}

interface Loaded {
  data: ProgressData
  songs: SongSummary[]
  /** When the counts were read, for the week line. */
  at: number
}

export default function Progress() {
  const [loaded, setLoaded] = useState<Loaded | undefined>(undefined)
  const [problem, setProblem] = useState<string | undefined>(undefined)
  // False once the screen is gone; each load also has a number, so an old answer never replaces a newer one.
  const mounted = useRef(true)
  const latest = useRef(0)

  const load = useCallback(() => {
    latest.current += 1
    const mine = latest.current
    const current = (): boolean => mounted.current && latest.current === mine
    window.pianoLearner.history.progress(new Date().getTimezoneOffset(), Intl.DateTimeFormat().resolvedOptions().timeZone).then(
      (data) =>
        window.pianoLearner.songs.list().then(
          (songs) => {
            if (current()) setLoaded({ data, songs, at: Date.now() })
          },
          () => {
            if (current()) setProblem(SONGS_PROBLEM)
          }
        ),
      () => {
        if (current()) setProblem(RUNS_PROBLEM)
      }
    )
  }, [])

  useEffect(() => {
    mounted.current = true
    load()
    return () => {
      mounted.current = false
    }
  }, [load])

  const tryAgain = (): void => {
    setProblem(undefined)
    load()
  }

  const cards = loaded === undefined ? [] : numberGone(perSong(loaded.data, [SAMPLE, ...loaded.songs]))
  const week = loaded === undefined ? undefined : weekSummary(loaded.data.rows, loaded.at)
  // One status line, always in the page: loading, the problem, the empty words, or the week.
  const status =
    problem !== undefined
      ? problem
      : loaded === undefined
        ? LOADING_TEXT
        : cards.length === 0
          ? EMPTY_TEXT
          : week === undefined
            ? ''
            : weekText(week)

  return (
    <main className={`${page.page} ${styles.wrap}`}>
      <ScreenTitle>Your progress</ScreenTitle>
      <p className={styles.week} role="status">
        {status}
      </p>
      {loaded !== undefined && problem === undefined && cards.length === 0 ? (
        <a href="#/" className={page.textLink}>
          Back to your songs
        </a>
      ) : null}
      {problem !== undefined ? (
        <button type="button" className="button" onClick={tryAgain}>
          Try again
        </button>
      ) : null}
      {loaded !== undefined && problem === undefined && cards.length > 0 ? (
        <ul className={styles.list}>
          {cards.map((song) => (
            <Card key={song.songId} song={song} />
          ))}
        </ul>
      ) : null}
    </main>
  )
}
