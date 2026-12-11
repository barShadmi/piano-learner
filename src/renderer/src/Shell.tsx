import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { LESSONS } from '../../shared/lessons'
import { shownMs } from '../../shared/latency'
import { readText, writeText } from '../../shared/localSetting'
import type { SongSummary } from '../../shared/songs'
import { appStorage } from './appStorage'
import { Icon, type IconName } from './icons'
import { groupSongs, libraryCounts } from './library/groupSongs'
import { readDone } from './lessons/progress'
import type { ShellNav as NavId } from './routes'
import styles from './Shell.module.css'
import { makeSlots, SlotsContext } from './ShellSlots'

// Whether the sidebar is open is remembered, so the next screen opens the same way.
const SIDEBAR_KEY = 'pianoLearner.sidebar.v1'
const SIDEBAR_ID = 'shell-sidebar'

// A ref that moves the screen's slot container into place once.
function attachTo(holder: HTMLElement): (node: HTMLElement | null) => void {
  return (node) => {
    if (node && holder.parentNode !== node) node.append(holder)
  }
}

function readOpen(): boolean {
  try {
    return readText(appStorage(), SIDEBAR_KEY) !== 'closed'
  } catch {
    return true
  }
}

function saveOpen(open: boolean): void {
  try {
    writeText(appStorage(), SIDEBAR_KEY, open ? 'open' : 'closed')
  } catch {
    // Not remembered; the sidebar still works.
  }
}

// What the Sound & Delay row says: whether a sound output runs, and the typical key delay measured so far.
interface SoundInfo {
  on: boolean
  delay?: string
}

function useSoundInfo(): SoundInfo | undefined {
  const [info, setInfo] = useState<SoundInfo | undefined>(undefined)
  useEffect(() => {
    let alive = true
    const ask = window.pianoLearner?.latency?.summary
    if (!ask) return
    ask().then(
      (reply) => {
        if (!alive || !reply.ok) return
        const { backend, count, medianMs } = reply.summary
        setInfo({ on: backend !== '', delay: count > 0 ? `${shownMs(medianMs)} ms` : undefined })
      },
      () => undefined
    )
    return () => {
      alive = false
    }
  }, [])
  return info
}

// The song list for the counts. A screen that already has it passes it in, so the list is not asked for twice.
function useSongs(given: SongSummary[] | undefined): SongSummary[] {
  const [loaded, setLoaded] = useState<SongSummary[]>([])
  useEffect(() => {
    if (given !== undefined) return
    let alive = true
    const list = window.pianoLearner?.songs?.list
    if (!list) return
    list().then(
      (songs) => alive && setLoaded(songs),
      () => undefined
    )
    return () => {
      alive = false
    }
  }, [given])
  return given ?? loaded
}

interface Item {
  id: NavId
  label: string
  href: string
  icon: IconName
}

const SECTIONS: { id: string; title: string; items: Item[] }[] = [
  {
    id: 'library',
    title: 'Library',
    items: [
      { id: 'all', label: 'Your Songs', href: '#/', icon: 'songs' },
      { id: 'scanned', label: 'Scanned', href: '#/library/scanned', icon: 'scan' },
      { id: 'midi', label: 'Imported', href: '#/library/midi', icon: 'note' },
      { id: 'video', label: 'From a video', href: '#/library/video', icon: 'video' }
    ]
  },
  {
    id: 'practice',
    title: 'Practice',
    items: [
      { id: 'lessons', label: 'Lessons', href: '#/lessons', icon: 'lessons' },
      { id: 'progress', label: 'Progress', href: '#/progress', icon: 'progress' }
    ]
  },
  { id: 'instrument', title: 'Instrument', items: [{ id: 'sound', label: 'Sound & Delay', href: '#/sound', icon: 'sound' }] }
]

interface ShellProps {
  /** The sidebar row to mark as the current one, or null when the screen is none of them. */
  active: NavId | null
  /** The screen's heading, shown at the left of the toolbar. A screen without one keeps its own heading in its page. */
  title?: ReactNode
  /** Controls at the right of the toolbar. */
  toolbar?: ReactNode
  /** The Library's song list, when the screen already has it. Otherwise the shell asks for it. */
  songs?: SongSummary[]
  /** True keeps the toolbar at the top while the page scrolls. */
  stickyToolbar?: boolean
  /** True when the screen draws its h1 into the toolbar with ScreenTitle, so the bar is the normal height. */
  titled?: boolean
  children: ReactNode
}

// The frame of the browsing screens: a sidebar of places, a toolbar, and the screen. Play, Lesson and Replay do not use it.
export default function Shell({ active, title, toolbar, songs, stickyToolbar, titled, children }: ShellProps) {
  const [open, setOpen] = useState(readOpen)
  const list = useSongs(songs)
  // Grouped and counted again only when the list itself changes, not on every redraw of the screen.
  const counts = useMemo(() => libraryCounts(groupSongs(list)), [list])
  const [done] = useState(readDone)
  const sound = useSoundInfo()
  // The containers a screen's ScreenTitle and ScreenTools draw into. Made once, so they exist from the first render.
  const [slots] = useState(() => makeSlots(styles.slotTitle, styles.slotTools))
  // Made once, so React does not drop and set the refs again on every redraw.
  const [attachTitle] = useState(() => attachTo(slots.title))
  const [attachTools] = useState(() => attachTo(slots.tools))

  const count = (id: NavId): string | undefined => {
    if (id === 'lessons') return `${done.size} / ${LESSONS.length}`
    return id in counts ? String(counts[id as keyof typeof counts]) : undefined
  }

  // What a screen reader says for a row: the label, then the words behind the number or the dot.
  const spoken = (item: Item): string => {
    if (item.id === 'lessons') return `${item.label}, ${done.size} of ${LESSONS.length} done`
    if (item.id === 'sound') {
      if (!sound) return item.label
      return sound.on ? `${item.label}, sound is on${sound.delay ? `, delay ${sound.delay}` : ''}` : `${item.label}, sound is off`
    }
    const n = counts[item.id as keyof typeof counts]
    return n === undefined ? item.label : `${item.label}, ${n} ${n === 1 ? 'song' : 'songs'}`
  }

  const toggle = (): void => {
    saveOpen(!open)
    setOpen(!open)
  }

  return (
    <div className={styles.shell} data-sidebar={open ? 'open' : 'closed'}>
      {open ? (
        <aside id={SIDEBAR_ID} className={styles.sidebar}>
          <p className={styles.brand}>PianoLearner</p>
          <nav aria-label="Main">
            {SECTIONS.map((section) => (
              <div key={section.id} className={styles.section}>
                <p className={styles.sectionTitle} id={`shell-section-${section.id}`}>
                  {section.title}
                </p>
                <ul className={styles.items} aria-labelledby={`shell-section-${section.id}`}>
                  {section.items.map((item) => (
                    <li key={item.id}>
                      <a
                        href={item.href}
                        className={styles.item}
                        aria-current={active === item.id ? 'page' : undefined}
                        aria-label={spoken(item)}
                      >
                        <Icon name={item.icon} />
                        <span className={styles.label}>{item.label}</span>
                        {count(item.id) !== undefined ? (
                          <span className={styles.count} data-count="">
                            {count(item.id)}
                          </span>
                        ) : null}
                        {item.id === 'sound' && sound ? (
                          <span className={styles.sound}>
                            <span className={`${styles.dot} ${sound.on ? styles.dotOn : styles.dotOff}`} data-dot={sound.on ? 'on' : 'off'} aria-hidden="true" />
                            <span className={styles.count}>{sound.on ? sound.delay : 'Off'}</span>
                          </span>
                        ) : null}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </aside>
      ) : null}
      <div className={styles.body}>
        <header className={[styles.toolbar, stickyToolbar ? styles.sticky : '', title === undefined && !toolbar && !titled ? styles.compact : ''].filter(Boolean).join(' ')}>
          <button
            type="button"
            className={styles.toggle}
            aria-label={open ? 'Hide sidebar' : 'Show sidebar'}
            aria-controls={open ? SIDEBAR_ID : undefined}
            onClick={toggle}
          >
            <Icon name="sidebar" size={20} />
          </button>
          <div className={styles.title} ref={attachTitle}>
            {title}
          </div>
          <div className={styles.tools} ref={attachTools}>
            {toolbar}
          </div>
        </header>
        <SlotsContext.Provider value={slots}>{children}</SlotsContext.Provider>
      </div>
    </div>
  )
}
