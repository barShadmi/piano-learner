import { useCallback, useEffect, useState } from 'react'
import sampleJson from '../../../shared/song/samples/canon-opening.json'
import type { HistoryRun } from '../../../shared/history'
import { GONE_SONG_TITLE, perSong, trendWords, weekSummary, type Day, type SongProgress } from '../../../shared/progress'
import type { SongSummary } from '../../../shared/songs'
import styles from './Progress.module.css'

// The chart's own drawing space. The picture scales to the card's width.
const WIDTH = 480
const HEIGHT = 200
const LEFT = 48
const RIGHT = 32
const TOP = 16
const BOTTOM = 40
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

function Chart({ title, days }: { title: string; days: Day[] }) {
  const x = (index: number): number =>
    days.length === 1 ? (LEFT + WIDTH - RIGHT) / 2 : LEFT + (index * (WIDTH - LEFT - RIGHT)) / (days.length - 1)
  const y = (percent: number): number => TOP + ((100 - percent) * (HEIGHT - TOP - BOTTOM)) / 100
  const step = Math.ceil(days.length / MAX_DAY_LABELS)
  const points = days.map((day, index) => `${x(index)},${y(day.bestPitch)}`).join(' ')
  const summary = `Best right per day for ${title}: ${days.map((day) => `${dayLabel(day.day)} ${day.bestPitch}%`).join(', ')}.`
  return (
    <svg className={styles.chart} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={summary}>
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
          <text key={day.day} className={styles.label} x={x(index)} y={HEIGHT - 16} textAnchor="middle">
            {dayLabel(day.day)}
          </text>
        ) : null
      )}
    </svg>
  )
}

function Numbers({ days }: { days: Day[] }) {
  return (
    <details className={styles.details}>
      <summary className={styles.summary}>Show the numbers</summary>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col">Day</th>
            <th scope="col">Runs</th>
            <th scope="col">Best right</th>
            <th scope="col">Best on time</th>
          </tr>
        </thead>
        <tbody>
          {days.map((day) => (
            <tr key={day.day}>
              <th scope="row">{dayLabel(day.day)}</th>
              <td>{day.runs}</td>
              <td>{`${day.bestPitch}%`}</td>
              <td>{day.bestTiming === undefined ? 'Not measured' : `${day.bestTiming}%`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  )
}

function Card({ song }: { song: SongProgress }) {
  return (
    <li className={styles.card}>
      <h2 className={styles.songTitle}>{song.title}</h2>
      <p className={styles.trend}>{trendWords(song.change, song.days.length)}</p>
      <p className={styles.best}>{`Best: ${song.bestPitch}% right`}</p>
      <Chart title={song.title} days={song.days} />
      <Numbers days={song.days} />
    </li>
  )
}

interface Loaded {
  runs: HistoryRun[]
  songs: SongSummary[]
  /** When the runs were read, for the week line. */
  at: number
}

export default function Progress() {
  const [loaded, setLoaded] = useState<Loaded | undefined>(undefined)
  const [problem, setProblem] = useState<string | undefined>(undefined)

  const load = useCallback(() => {
    window.pianoLearner.history.listRuns(undefined, 500).then(
      (runs) =>
        window.pianoLearner.songs.list().then(
          (songs) => setLoaded({ runs, songs, at: Date.now() }),
          () => setProblem('Your songs could not be read.')
        ),
      () => setProblem('Your runs could not be read.')
    )
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const tryAgain = (): void => {
    setProblem(undefined)
    load()
  }

  const cards = loaded === undefined ? [] : numberGone(perSong(loaded.runs, [SAMPLE, ...loaded.songs]))
  const week = loaded === undefined ? undefined : weekSummary(loaded.runs, loaded.at)

  return (
    <main className={styles.screen}>
      <div className={styles.header}>
        <h1 className={styles.title}>Your progress</h1>
        <a href="#/" className="button button-secondary">
          Back to your songs
        </a>
      </div>
      {problem !== undefined ? (
        <div className={styles.panel} role="alert">
          <p className={styles.message}>{problem}</p>
          <button type="button" className="button" onClick={tryAgain}>
            Try again
          </button>
        </div>
      ) : loaded === undefined ? (
        <p className={styles.message} role="status">
          Loading your progress…
        </p>
      ) : cards.length === 0 ? (
        <div className={styles.panel}>
          <p className={styles.message}>No runs yet. Play a song in Play along or Learn and your runs show up here.</p>
          <a href="#/" className="button">
            Go to your songs
          </a>
        </div>
      ) : (
        <>
          <p className={styles.week}>{week === undefined ? '' : weekText(week)}</p>
          <ul className={styles.list}>
            {cards.map((song) => (
              <Card key={song.songId} song={song} />
            ))}
          </ul>
        </>
      )}
    </main>
  )
}
