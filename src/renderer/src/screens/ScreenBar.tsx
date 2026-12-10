import type { ReactNode } from 'react'
import { Icon } from '../icons'
import styles from './ScreenBar.module.css'

interface ScreenBarProps {
  /** The way back: an arrow with the words as its name (shown as a tooltip, read by a screen reader). */
  back: { href: string; label: string }
  /** The screen's one h1. */
  title: string
  /** A line under the title. */
  subtitle?: ReactNode
  /** Controls at the right end. */
  children?: ReactNode
}

// The toolbar of the screens that use the whole window (Lesson, Replay): the same bar as Play has, with a back arrow,
// the title with a line under it, and the screen's own controls on the right.
export default function ScreenBar({ back, title, subtitle, children }: ScreenBarProps) {
  return (
    <header className={styles.bar}>
      <a href={back.href} className={styles.back} title={back.label}>
        <Icon name="back" size={20} />
        <span className={styles.visuallyHidden}>{back.label}</span>
      </a>
      <div className={styles.titleBlock}>
        <h1 className={styles.title}>{title}</h1>
        {subtitle !== undefined ? (
          <p className={styles.subtitle} data-subtitle="">
            {subtitle}
          </p>
        ) : null}
      </div>
      {children ? <div className={styles.tools}>{children}</div> : null}
    </header>
  )
}
