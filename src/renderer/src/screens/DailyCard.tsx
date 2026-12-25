import { useEffect, useMemo, useState } from 'react'
import sampleJson from '../../../shared/song/samples/canon-opening.json'
import { localDay, practiceRun, todaysSteps, type Step } from '../../../shared/dailyPlan'
import type { ProgressRow } from '../../../shared/history'
import { loadPracticeLog, type PracticeLog } from '../../../shared/practiceLog'
import { loadSightReading } from '../../../shared/sightReading'
import type { SongSummary } from '../../../shared/songs'
import { appStorage } from '../appStorage'
import { readDone } from '../lessons/progress'
import { LEVEL_LABEL } from '../library/levelLabel'
import styles from './DailyCard.module.css'

// How each step is named in the all-done line ("Warm up, a song and a lesson: done").
const STEP_NAME: Record<Step['id'], string> = { 'warm-up': 'Warm up', song: 'a song', lesson: 'a lesson' }

// "a", "a and b", "a, b and c".
function listOf(words: string[]): string {
  if (words.length <= 1) return words.join('')
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`
}

// What is read once when the card opens.
interface Loaded {
  rows: ProgressRow[]
  log: PracticeLog
  sightLevel: number
  lessonsDone: Set<string>
}

/**
 * "Today's 5 minutes": up to three small steps and a gentle count of practice days. Reads the history once on mount.
 * Shows nothing while loading, while the song list is not read yet, and when the history is not available.
 */
export default function DailyCard({ songs }: { songs: readonly SongSummary[] | undefined }) {
  const [loaded, setLoaded] = useState<Loaded | undefined>(undefined)

  useEffect(() => {
    const ask = window.pianoLearner?.history?.progress
    if (!ask) return
    let alive = true
    ask(new Date().getTimezoneOffset(), Intl.DateTimeFormat().resolvedOptions().timeZone).then(
      (data) => {
        if (!alive) return
        setLoaded({
          rows: data.rows,
          log: loadPracticeLog(appStorage()),
          sightLevel: loadSightReading(appStorage()).level,
          lessonsDone: readDone()
        })
      },
      () => undefined
    )
    return () => {
      alive = false
    }
  }, [])

  const view = useMemo(() => {
    if (!loaded || songs === undefined) return undefined
    const today = localDay(new Date())
    const songTitles = new Map<string, string>([[sampleJson.id, sampleJson.title]])
    // A simpler version says its level, as the Library's Continue card does, so Bar can tell which one is meant.
    for (const song of songs) songTitles.set(song.id, song.level === 'full' ? song.title : `${song.title} (${LEVEL_LABEL[song.level]})`)
    const todayLog = loaded.log.days[today]
    const todayRow = loaded.rows.find((row) => row.day === today && row.runs > 0 && songTitles.has(row.songId))
    const steps = todaysSteps({
      rows: loaded.rows,
      today,
      sightLevel: loaded.sightLevel,
      lessonsDone: loaded.lessonsDone,
      songTitles,
      practicedToday: { sight: (todayLog?.sight ?? 0) > 0, lesson: (todayLog?.lesson ?? 0) > 0, songId: todayRow?.songId }
    })
    const days = [...loaded.rows.filter((row) => row.runs > 0).map((row) => row.day), ...Object.keys(loaded.log.days)]
    return { steps, run: practiceRun(days, today) }
  }, [loaded, songs])

  if (!view) return null
  const allDone = view.steps.every((step) => step.done)

  const runLine =
    view.run.current >= 2
      ? `Practice days: ${view.run.thisWeek} this week · ${view.run.current} practice days in this run`
      : `Practice days: ${view.run.thisWeek} this week`

  return (
    <section className={styles.card} aria-labelledby="daily-title">
      <h2 className={styles.title} id="daily-title">
        Today&apos;s 5 minutes
      </h2>
      {allDone ? (
        <>
          <p className={styles.nice}>That&apos;s today&apos;s 5 minutes. Nice.</p>
          <div className={styles.compact}>
            <p className={styles.compactText}>{listOf(view.steps.map((step) => STEP_NAME[step.id]))}: done</p>
            {view.steps.map((step) => (
              <a key={step.id} href={step.href} className={`button button-secondary ${styles.go}`} aria-label={`${step.title}: ${step.detail}`}>
                Again
              </a>
            ))}
          </div>
        </>
      ) : (
        <ul className={styles.steps}>
          {view.steps.map((step) => (
            <li key={step.id} className={styles.step}>
              <div className={styles.text}>
                <p className={styles.stepTitle}>{step.title}</p>
                <p className={styles.detail}>
                  {step.detail} · {step.minutes} min
                </p>
              </div>
              {step.done ? (
                <span className={styles.done}>
                  <span aria-hidden="true">✓</span> Done
                </span>
              ) : null}
              <a href={step.href} className={`button button-secondary ${styles.go}`} aria-label={`${step.title}: ${step.detail}`}>
                {step.done ? 'Again' : 'Start'}
              </a>
            </li>
          ))}
        </ul>
      )}
      <p className={styles.quiet}>{runLine}</p>
    </section>
  )
}
