import { useState } from 'react'
import { LESSONS } from '../../../shared/lessons'
import { readDone } from '../lessons/progress'
import { ScreenTitle } from '../ShellSlots'
import page from '../styles/page.module.css'
import styles from './Lessons.module.css'

export default function Lessons() {
  const [done] = useState(readDone)
  // The first lesson not done is the one to do next: it gets the filled button.
  const nextId = LESSONS.find((lesson) => !done.has(lesson.id))?.id

  return (
    <main className={`${page.page} ${page.narrow}`}>
      <ScreenTitle>Beginner lessons</ScreenTitle>
      <div className={page.group}>
        <ul className={styles.list}>
          {LESSONS.map((lesson, index) => {
            const isDone = done.has(lesson.id)
            const isNext = lesson.id === nextId
            return (
              <li key={lesson.id} className={page.row}>
                <span aria-hidden="true" className={styles.tile}>
                  {index + 1}
                </span>
                <div className={page.rowText}>
                  <h2 className={page.rowTitle}>{lesson.title}</h2>
                  <p className={page.rowNote}>{lesson.summary}</p>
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
                    className={isNext ? 'button' : `button button-secondary ${page.soft}`}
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
