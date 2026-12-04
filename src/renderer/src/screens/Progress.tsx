import { useCallback, useEffect, useId, useRef, useState } from 'react'
import sampleJson from '../../../shared/song/samples/canon-opening.json'
import type { ProgressData } from '../../../shared/history'
import { GONE_SONG_TITLE, perSong, weekSummary, type SetupDay, type SetupProgress, type SongProgress } from '../../../shared/progress'
import type { SongSummary } from '../../../shared/songs'
import styles from './Progress.module.css'

// The chart's own drawing space. The picture scales to the card's width.
const WIDTH = 480
const HEIGHT = 200
const LEFT = 48
const RIGHT = 32
const TOP = 16
const BOTTOM = 56
const MAX_DAY_LABELS = 6

// The bundled sample is not in the songs folder, so the song list never has it (the Library adds it the same way).
const SAMPLE = { id: sampleJson.id, title: sampleJson.title }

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

function weekText(week: { days: number; runs: number }): string {
  return `You practised on ${week.days} of the last 7 days: ${week.runs} ${week.runs === 1 ? 'run' : 'runs'}.`
}

const EMPTY_TEXT = 'No runs yet. Play a song to the end in Play along or Learn and it shows up here.'
const LOADING_TEXT = 'Loading your progress…'
const RUNS_PROBLEM = 'Your progress could not be read. Press Try again.'
const SONGS_PROBLEM = 'Your song names could not be read. Press Try again.'

// The chart has a short name; the numbers are in the table under it.
function Chart({ label, days }: { label: string; days: SetupDay[] }) {
  const x = (index: number): number =>
    days.length === 1 ? (LEFT + WIDTH - RIGHT) / 2 : LEFT + (index * (WIDTH - LEFT - RIGHT)) / (days.length - 1)
  const y = (percent: number): number => TOP + ((100 - percent) * (HEIGHT - TOP - BOTTOM)) / 100
  const step = Math.ceil(days.length / MAX_DAY_LABELS)
  const points = days.map((day, index) => `${x(index)},${y(day.bestPitch)}`).join(' ')
  return (
    <svg className={styles.chart} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={`Most notes right per day: ${label}.`}>
      {[0, 50, 100].map((percent) => (
        <g key={percent}>
          <line className={styles.grid} x1={LEFT} x2={WIDTH - RIGHT} y1={y(percent)} y2={y(percent)} />
          <text className={styles.label} x={LEFT - 8} y={y(percent)} textAnchor="end" dominantBaseline="middle">
            {`${percent}%`}
          </text>
        </g>
      ))}
      {days.length > 1 ? <polyline className={styles.line} points={points} fill="none" /> : null}
      {days.map((day, index) => (
        <circle key={day.day} className={styles.dot} cx={x(index)} cy={y(day.bestPitch)} r={4} />
      ))}
      {days.map((day, index) =>
        index % step === 0 ? (
          <g key={day.day}>
            <text className={styles.label} x={x(index)} y={HEIGHT - 32} textAnchor="middle">
              {dayLabel(day.day)}
            </text>
            <text className={styles.label} x={x(index)} y={HEIGHT - 12} textAnchor="middle">
              {`at ${day.tempo}%`}
            </text>
          </g>
        ) : null
      )}
    </svg>
  )
}

function Numbers({ label, setup }: { label: string; setup: SetupProgress }) {
  return (
    <details className={styles.details}>
      <summary className={styles.summary}>Show the numbers</summary>
      <table className={styles.table} aria-label={`Numbers for ${label}`}>
        <thead>
          <tr>
            <th scope="col">Day</th>
            <th scope="col">Speed</th>
            <th scope="col">Runs</th>
            <th scope="col">Most notes right</th>
            <th scope="col">Most on time</th>
          </tr>
        </thead>
        <tbody>
          {setup.days.map((day) => (
            <tr key={day.day}>
              <th scope="row">{dayLabel(day.day)}</th>
              <td>{`${day.tempo}%`}</td>
              <td>{day.runs}</td>
              <td>{`${day.bestPitch}%`}</td>
              <td>{day.bestTiming !== undefined ? `${day.bestTiming}%` : setup.mode === 'learn' ? 'Learn has no timing' : 'Not measured'}</td>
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
      <p className={styles.best}>{`Most notes right: ${setup.bestPitch}% at ${setup.bestTempo}% speed`}</p>
      <Chart label={label} days={setup.days} />
      <Numbers label={label} setup={setup} />
    </section>
  )
}

function Card({ song }: { song: SongProgress }) {
  return (
    <li className={styles.card}>
      <h2 className={styles.songTitle}>{song.title}</h2>
      <p className={styles.first}>{`First practised ${dayLabel(song.firstDay)}.`}</p>
      {song.setups.map((setup) => (
        <Setup key={`${setup.mode}/${setup.hands}`} songTitle={song.title} setup={setup} />
      ))}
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
    window.pianoLearner.history.progress(new Date().getTimezoneOffset()).then(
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
    <main className={styles.screen}>
      <div className={styles.header}>
        <h1 className={styles.title}>Your progress</h1>
        <a href="#/" className="button button-secondary">
          Back to your songs
        </a>
      </div>
      <p className={styles.week} role="status">
        {status}
      </p>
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
