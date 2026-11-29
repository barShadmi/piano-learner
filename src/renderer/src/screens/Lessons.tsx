import { useState } from 'react'
import { LESSONS } from '../../../shared/lessons'
import { readDone } from '../lessons/progress'
import styles from './Lessons.module.css'

export default function Lessons() {
  const [done] = useState(readDone)
  // The first lesson not done is the one to do next: it gets the filled button.
  const nextId = LESSONS.find((lesson) => !done.has(lesson.id))?.id

  return (
    <main className={styles.screen}>
      <div className={styles.header}>
        <h1 className={styles.title}>Beginner lessons</h1>
        <a href="#/" className="button button-secondary">
          Back to your songs
        </a>
      </div>
      <div className={styles.panel}>
        <ul className={styles.list}>
          {LESSONS.map((lesson) => {
            const isDone = done.has(lesson.id)
            const isNext = lesson.id === nextId
            return (
              <li key={lesson.id} className={styles.row}>
                <div className={styles.text}>
                  <h2 className={styles.rowTitle}>{lesson.title}</h2>
                  <p className={styles.summary}>{lesson.summary}</p>
                </div>
                <div className={styles.actions}>
                  {isDone ? (
                    <span className={styles.done}>
                      <span aria-hidden="true" className={styles.check}>
                        ✓
                      </span>
                      Done
                    </span>
                  ) : null}
                  <a
                    href={`#/lessons/${lesson.id}`}
                    className={isNext ? 'button' : 'button button-secondary'}
                    aria-label={`${isDone ? 'Do again' : 'Start'} ${lesson.title}`}
                  >
                    {isDone ? 'Do again' : 'Start'}
                  </a>
                </div>
              </li>
            )
          })}
        </ul>
      </div>
    </main>
  )
}
