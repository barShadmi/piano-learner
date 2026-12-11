/// <reference types="vite/client" />
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import sampleJson from '../../../shared/song/samples/canon-opening.json'
import type { SimplifyLevel } from '../../../shared/simplify'
import {
  SIMPLIFY_LEVEL_NAMES,
  SIMPLIFY_NOT_STARTED,
  type SimplifyEndReason,
  type SimplifyProgress
} from '../../../shared/simplifyRun'
import type { ScanStep, UnfinishedScan } from '../../../shared/scans'
import type { SongLevel } from '../../../shared/song'
import type { SongSummary } from '../../../shared/songs'
import { filterRows, groupSongs, searchRows, type LibraryRow } from '../library/groupSongs'
import { Icon, type IconName } from '../icons'
import Menu from '../Menu'
import type { LibraryFilter } from '../routes'
import Shell from '../Shell'
import a11y from '../styles/a11y.module.css'
import styles from './Library.module.css'

// The toolbar title is the name of the selected sidebar row (see SECTIONS in Shell.tsx).
const FILTER_TITLE: Record<LibraryFilter, string> = {
  all: 'Your Songs',
  scanned: 'Scanned',
  midi: 'Imported',
  video: 'From a video'
}
const FILTER_EMPTY: Record<LibraryFilter, string> = {
  all: '',
  scanned: 'No scanned songs yet.',
  midi: 'No imported songs yet.',
  video: 'No songs from a video yet.'
}
// The same list of songs for the shell while the real one is not read yet, so the shell does not count again.
const NO_SONGS: SongSummary[] = []
// The same five steps as the chips on the scan screens (Pages, Clean up, Lines, Read, Check), so the numbers agree.
// Clean up is never the furthest step a scan has reached (it is saved as pages), but it still counts in the numbering.
const SCAN_STEPS: Array<ScanStep | 'clean'> = ['pages', 'clean', 'lines', 'read', 'check']
// A video import has its own four steps (Video, Keys, Read, Check). Its draft is saved, so it is always at Check.
const VIDEO_STEP_COUNT = 4

// The icon of a song's source tile. The word for the source is in the details line next to it.
const TILE_ICON: Record<SongSummary['kind'], IconName> = { sheet: 'scan', midi: 'note', musicxml: 'note', video: 'video' }
const TILE_CLASS: Record<SongSummary['kind'], string> = {
  sheet: styles.tileScan,
  midi: styles.tileMidi,
  musicxml: styles.tileMidi,
  video: styles.tileVideo
}

const SAMPLE_ID = sampleJson.id
const SAMPLE_NOTES = sampleJson.notes.length

// The last practised run, as much of it as the Continue card shows.
interface LastRun {
  songId: string
  mode: string
  hands: string
  tempoPercent: number
  percent?: number
}

function lastRunOf(runs: unknown): LastRun | undefined {
  if (!Array.isArray(runs) || runs.length === 0) return undefined
  const run = runs[0] as Record<string, unknown>
  if (typeof run.songId !== 'string' || typeof run.mode !== 'string' || typeof run.tempoPercent !== 'number') return undefined
  const score = run.score as { pitchPercent?: unknown } | null | undefined
  const last: LastRun = {
    songId: run.songId,
    mode: run.mode,
    hands: typeof run.hands === 'string' ? run.hands : 'both',
    tempoPercent: run.tempoPercent
  }
  if (score && typeof score.pitchPercent === 'number') last.percent = score.pitchPercent
  return last
}

const LEVEL_LABEL: Record<SongLevel, string> = {
  melody: 'Melody',
  'melody-bass': 'Melody and bass',
  full: 'Full'
}

const MAKE_NOTE = 'Claude Code makes these from your song. It uses your Claude plan.'
// The short note that sits next to the Make simpler versions button.
const PLAN_SHORT = 'Uses your Claude plan'
// The Read screen's wording for the plan limit. Not signed in says "then try again" here.
const LIMIT_TEXT = 'Your Claude plan limit has been reached. Wait for it to reset, then try again.'
const NOT_SIGNED_IN_TEXT =
  'Claude Code is not signed in. Open Claude Code once and sign in with your Claude account, then try again.'

// The run in progress: which family (by its full version's id), the level being made, "1 of 2".
interface SimplifyRun {
  songId: string
  level?: SimplifyLevel
  position: number
  total: number
  stopping: boolean
}

// What the last run said about one family, shown on its row until the next run.
interface SimplifyEnded {
  songId: string
  message: string
}

// The text a finished run shows. Not signed in and the plan limit use the same plain wording as the Read screen.
function endText(reason: SimplifyEndReason, message: string): string {
  if (reason === 'limit') return LIMIT_TEXT
  if (reason === 'not-signed-in') return NOT_SIGNED_IN_TEXT
  return message
}

function runningText(run: SimplifyRun): string {
  if (run.stopping) return 'Stopping…'
  const base = 'Making the simpler versions…'
  if (run.level === undefined) return base
  const count = run.total > 0 ? ` (${run.position} of ${run.total})` : ''
  return `${base} ${SIMPLIFY_LEVEL_NAMES[run.level]}${count}`
}

// The full version of a row, the song a run starts from.
function fullIdOf(row: LibraryRow): string | undefined {
  return row.levels.find((level) => level.level === 'full')?.id
}

// A row can get simpler versions when it has a full version and misses one of the two levels.
function canMakeOf(row: LibraryRow): boolean {
  const has = (level: SongLevel): boolean => row.levels.some((item) => item.level === level)
  return fullIdOf(row) !== undefined && !(has('melody') && has('melody-bass'))
}

const KIND_LABEL: Record<SongSummary['kind'], string> = {
  sheet: 'Scanned',
  midi: 'Imported',
  musicxml: 'Imported',
  video: 'From a video'
}

// The top level of a row (rows list their levels simplest first). A row with no full version shows it.
function topLevelOf(row: LibraryRow): SongLevel {
  return row.levels[row.levels.length - 1].level
}

// What is next for a scan, in the words of the button on the screen it carries on at, and the screen "Carry on" opens.
// A scan that only has pages goes on to cleaning them.
const STEP_LABEL: Record<ScanStep, string> = {
  pages: 'Next: find the lines',
  lines: 'Next: read the music',
  read: 'Next: check the notes',
  check: 'Next: finish checking the notes'
}
const STEP_ROUTE: Record<ScanStep, string> = { pages: 'clean', lines: 'lines', read: 'read', check: 'review' }

// How far a scan got. A read that stopped half way says how many lines are read.
function stepText(scan: UnfinishedScan): string {
  if (scan.step === 'read' && scan.linesRead !== undefined && scan.linesTotal !== undefined) {
    return `Reading: ${scan.linesRead} of ${scan.linesTotal} lines read`
  }
  return STEP_LABEL[scan.step]
}

// The day and the time of the scan, so two scans of one day are told apart.
function scanWhen(scan: UnfinishedScan): string {
  const when = new Date(scan.createdAt)
  const date = when.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
  const time = when.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  return `${date}, ${time}`
}

// The name of an unfinished scan: its title, or "Scan from <date and time>" ("Video from ..." for a video).
function scanName(scan: UnfinishedScan): string {
  return scan.title ? scan.title : `${scan.video ? 'Video' : 'Scan'} from ${scanWhen(scan)}`
}

const pagesText = (count: number, video?: boolean): string =>
  video ? 'From a video' : `${count} ${count === 1 ? 'page' : 'pages'}`

// The name of an unfinished import: a scan has five steps, a video four.
const scanKind = (scan: UnfinishedScan): string => (scan.video ? 'video' : 'scan')

function notesText(count: number): string {
  return `${count} ${count === 1 ? 'note' : 'notes'}`
}

// The bundled sample is always first in the list. It is not stored in the songs folder.
export default function Library({ filter = 'all' }: { filter?: LibraryFilter }) {
  // undefined until the first answer from the main process.
  const [songs, setSongs] = useState<SongSummary[] | undefined>(undefined)
  const [listProblem, setListProblem] = useState<string | undefined>(undefined)
  // Counts the answers from the main process, so the screen knows when a refreshed list is on screen.
  const [listVersion, setListVersion] = useState(0)
  const [importing, setImporting] = useState(false)
  // What the last import said: "Added …" or the reason it failed. Empty before any import.
  const [message, setMessage] = useState('')

  // The family (row) waiting for "Remove it?" confirmation, if any.
  const [confirming, setConfirming] = useState<string | undefined>(undefined)
  // Keyboard focus: the status line after a removal, and the row's Remove button after Keep.
  const statusRef = useRef<HTMLParagraphElement>(null)
  const removeButtons = useRef(new Map<string, HTMLButtonElement>())
  const focusAfterKeep = useRef<string | undefined>(undefined)
  // Keyboard focus after a simpler-versions run ends: the row's status line, or the page heading when the row is gone.
  const headingRef = useRef<HTMLHeadingElement>(null)
  const statusLines = useRef(new Map<string, HTMLParagraphElement>())
  const focusRunEnd = useRef<string | undefined>(undefined)

  // The scans that were started and have no song yet. A list that cannot be read just shows no section.
  const [scans, setScans] = useState<UnfinishedScan[]>([])
  const [confirmingScan, setConfirmingScan] = useState<string | undefined>(undefined)
  const scanRemoveButtons = useRef(new Map<string, HTMLButtonElement>())
  const focusAfterScanKeep = useRef<string | undefined>(undefined)

  const refreshScans = useCallback(() => {
    window.pianoLearner.scans.unfinished().then(setScans, (error: unknown) => {
      console.error('The unfinished scans could not be read:', error)
    })
  }, [])

  useEffect(() => {
    refreshScans()
  }, [refreshScans])

  useEffect(() => {
    const scanId = focusAfterScanKeep.current
    if (scanId === undefined || confirmingScan !== undefined) return
    focusAfterScanKeep.current = undefined
    scanRemoveButtons.current.get(scanId)?.focus()
  })

  const removeScan = (scan: UnfinishedScan): void => {
    setConfirmingScan(undefined)
    const name = scanName(scan)
    window.pianoLearner.scans.remove(scan.id).then(
      (reply) => {
        setMessage(reply.ok ? `Removed “${name}”.` : reply.error)
        statusRef.current?.focus()
        refreshScans()
      },
      () => {
        setMessage(`“${name}” could not be removed.`)
        statusRef.current?.focus()
      }
    )
  }

  useEffect(() => {
    const groupId = focusAfterKeep.current
    if (groupId === undefined || confirming !== undefined) return
    focusAfterKeep.current = undefined
    removeButtons.current.get(groupId)?.focus()
  })

  const removeSong = (row: LibraryRow): void => {
    setConfirming(undefined)
    // Any song of the family removes the whole family in the main process.
    const remove = (): Promise<boolean> => window.pianoLearner.songs.remove(row.levels[0].id)
    // A family being made is stopped first, so nothing is saved into it while it goes.
    const making = run !== undefined && row.levels.some((level) => level.id === run.songId)
    const removing = making ? window.pianoLearner.simplify.stop().then(remove, remove) : remove()
    removing.then(
      (removed) => {
        setMessage(removed ? `Removed “${row.title}”.` : `“${row.title}” could not be removed.`)
        statusRef.current?.focus()
        refresh()
      },
      () => {
        setMessage(`“${row.title}” could not be removed.`)
        statusRef.current?.focus()
      }
    )
  }

  const refresh = useCallback(() => {
    window.pianoLearner.songs.list().then(
      (list) => {
        setSongs(list)
        setListProblem(undefined)
        setListVersion((version) => version + 1)
      },
      () => setListProblem('Your songs could not be read.')
    )
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

  const importFile = (): void => {
    if (importing) return
    setImporting(true)
    setMessage('')
    window.pianoLearner.songs
      .import()
      .then(
        (reply) => {
          if (reply.ok) {
            setMessage(`Added “${reply.song.title}”.`)
            refresh()
          } else if ('error' in reply) {
            setMessage(reply.error)
          }
          // A cancelled dialog says nothing.
        },
        () => setMessage('The file could not be imported.')
      )
      .finally(() => setImporting(false))
  }

  // Making simpler versions: at most one run at a time, in the main process. The screen only shows it.
  const [run, setRun] = useState<SimplifyRun | undefined>(undefined)
  const [ended, setEnded] = useState<SimplifyEnded | undefined>(undefined)

  // Listens first, then asks what is going on, so a run that started just now is not missed.
  // Leaving the Library stops the listening only: the run goes on in the main process.
  // A saved level refreshes the list so its level button appears.
  useEffect(() => {
    const onProgress = (event: SimplifyProgress): void => {
      if (event.type === 'level') {
        setRun((old) => ({
          songId: event.songId,
          level: event.level,
          position: event.position,
          total: event.total,
          stopping: old?.stopping ?? false
        }))
      } else if (event.type === 'result') {
        if (event.status === 'saved') refresh()
      } else {
        setRun(undefined)
        setEnded({ songId: event.songId, message: endText(event.reason, event.message) })
        focusRunEnd.current = event.songId
        refresh()
      }
    }
    const stopListening = window.pianoLearner.simplify.onProgress(onProgress)
    window.pianoLearner.simplify.status().then(
      (reply) => {
        if (reply.running) {
          setRun((old) => old ?? { songId: reply.songId, level: reply.level, position: reply.position, total: reply.total, stopping: false })
        } else if (reply.last) {
          setEnded({ songId: reply.last.songId, message: endText(reply.last.reason, reply.last.message) })
        }
      },
      (error: unknown) => console.error('The simpler versions could not be asked about:', error)
    )
    return stopListening
  }, [refresh])

  // Once the list is back after a run ended, focus goes to that row's status line (or the heading if the row is gone).
  useEffect(() => {
    const songId = focusRunEnd.current
    if (songId === undefined || songs === undefined) return
    focusRunEnd.current = undefined
    const line = statusLines.current.get(songId)
    if (line) line.focus()
    else headingRef.current?.focus()
  }, [listVersion, songs])

  const makeSimpler = (row: LibraryRow): void => {
    const fullId = fullIdOf(row)
    if (fullId === undefined || run !== undefined) return
    setEnded(undefined)
    setRun({ songId: fullId, position: 0, total: 0, stopping: false })
    window.pianoLearner.simplify.start(fullId).then(
      (reply) => {
        if (reply.ok) {
          setRun((old) => (old && old.songId === fullId ? { ...old, total: reply.levels.length } : old))
        } else {
          setRun(undefined)
          setEnded({ songId: fullId, message: reply.error })
        }
      },
      () => {
        setRun(undefined)
        setEnded({ songId: fullId, message: SIMPLIFY_NOT_STARTED })
      }
    )
  }

  const stopSimpler = (): void => {
    setRun((old) => (old ? { ...old, stopping: true } : old))
    window.pianoLearner.simplify.stop().catch((error: unknown) => {
      console.error('Making the simpler versions could not be stopped:', error)
    })
  }

  const [query, setQuery] = useState('')
  // The level chosen on a family's row; the simplest level until one is chosen.
  const [picked, setPicked] = useState<Record<string, SongLevel>>({})
  const levelRadios = useRef(new Map<string, HTMLButtonElement>())
  // The last finished run, for the Continue practising card. Not there without a history.
  const [last, setLast] = useState<LastRun | undefined>(undefined)

  useEffect(() => {
    const ask = window.pianoLearner?.history?.listRuns
    if (!ask) return
    let alive = true
    ask(undefined, 1).then(
      (runs) => alive && setLast(lastRunOf(runs)),
      () => undefined
    )
    return () => {
      alive = false
    }
  }, [])

  const allRows = useMemo(() => groupSongs(songs ?? NO_SONGS), [songs])
  const searching = query.trim() !== ''
  const rows = useMemo(() => searchRows(filterRows(allRows, filter), query), [allRows, filter, query])
  const sampleShown = filter === 'all' && searchRows([{ groupId: SAMPLE_ID, title: sampleJson.title, composer: sampleJson.composer, kind: 'sheet', noteCount: SAMPLE_NOTES, levels: [] }], query).length > 0

  const selectedLevel = (row: LibraryRow): SongLevel => {
    const chosen = picked[row.groupId]
    return row.levels.some((item) => item.level === chosen) ? (chosen as SongLevel) : row.levels[0].level
  }

  const onLevelKey = (row: LibraryRow, event: React.KeyboardEvent): void => {
    const move = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0
    if (move === 0) return
    event.preventDefault()
    const at = row.levels.findIndex((item) => item.level === selectedLevel(row))
    const next = row.levels[(at + move + row.levels.length) % row.levels.length]
    setPicked((old) => ({ ...old, [row.groupId]: next.level }))
    levelRadios.current.get(`${row.groupId}:${next.level}`)?.focus()
  }

  // The Continue practising card: the song of the last run, found in the library (or the sample). Not shown when the song is gone.
  const continueCard = ((): { title: string; href: string; resume: string; details: string } | undefined => {
    if (!last || songs === undefined) return undefined
    let title: string
    let base: string
    if (last.songId === SAMPLE_ID) {
      title = sampleJson.title
      base = '#/play'
    } else {
      const found = songs.find((song) => song.id === last.songId)
      if (!found) return undefined
      const row = allRows.find((item) => item.groupId === found.groupId)
      title = `${row?.title ?? found.title}${found.level !== 'full' ? ` (${LEVEL_LABEL[found.level]})` : ''}`
      base = `#/play/${found.id}`
    }
    const params: string[] = []
    if (last.hands === 'right' || last.hands === 'left' || last.hands === 'both') params.push(`hands=${last.hands}`)
    if (last.mode === 'learn') params.push('mode=learn')
    const learn = last.mode === 'learn'
    const parts = [learn ? 'Learn' : 'Play along', `${last.tempoPercent}% speed`]
    // The same two names as the score everywhere: Learn is "right first time", Play along is "notes right".
    if (last.percent !== undefined) parts.push(learn ? `${last.percent}% right first time` : `${last.percent}% notes right`)
    return {
      title,
      href: params.length > 0 ? `${base}?${params.join('&')}` : base,
      resume: `Carry on with ${title}${learn ? ', Learn' : ''}`,
      details: parts.join(' · ')
    }
  })()

  const addMenu = (
    <Menu
      label="Add a song"
      icon="plus"
      items={[
        { label: 'Import file', onSelect: importFile },
        { label: 'Scan sheet music', href: '#/scan' },
        { label: 'Import video', href: '#/video' }
      ]}
    />
  )

  const search = (
    <label className={styles.search}>
      <Icon name="search" />
      <input
        type="search"
        className={styles.searchInput}
        aria-label="Search songs"
        placeholder="Title or composer"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
    </label>
  )

  return (
    <Shell
      active={filter}
      songs={songs ?? NO_SONGS}
      stickyToolbar
      title={
        <h1 className={styles.title} id="songs-title" tabIndex={-1} ref={headingRef}>
          {FILTER_TITLE[filter]}
        </h1>
      }
      toolbar={
        <>
          {addMenu}
          {search}
        </>
      }
    >
      <main className={styles.screen}>
        <p className={styles.status} role="status" tabIndex={-1} ref={statusRef}>
          {importing ? 'Importing…' : message}
        </p>
        {continueCard || scans.length > 0 ? (
          <div className={styles.cards}>
            {continueCard ? (
              <section className={styles.card} aria-labelledby="continue-title">
                <div className={styles.cardText}>
                  <h2 className={styles.eyebrow} id="continue-title">
                    Continue practising
                  </h2>
                  <p className={styles.cardTitle}>{continueCard.title}</p>
                  <p className={styles.cardMeta}>{continueCard.details}</p>
                </div>
                <a href={continueCard.href} className={`button ${styles.resume}`} aria-label={continueCard.resume}>
                  <Icon name="play" size={14} />
                  Carry on
                </a>
              </section>
            ) : null}
            {scans.length > 0 ? (
              <section className={styles.scanCards} aria-labelledby="unfinished-title">
                <h2 className={a11y.visuallyHidden} id="unfinished-title">
                  Not finished yet
                </h2>
                <ul className={styles.cardList}>
                  {scans.map((scan) => {
                    const name = scanName(scan)
                    // What a screen reader says for the buttons, so two scans with one name are told apart.
                    const label = `${name}${scan.title ? `, ${scanWhen(scan)}` : ''}, ${pagesText(scan.pageCount, scan.video)}, ${stepText(scan)}`
                    const stepCount = scan.video ? VIDEO_STEP_COUNT : SCAN_STEPS.length
                    const step = scan.video ? VIDEO_STEP_COUNT : SCAN_STEPS.indexOf(scan.step) + 1
                    return (
                      <li key={scan.id} className={styles.card}>
                        <div className={styles.cardText}>
                          <p className={styles.eyebrow}>Unfinished {scanKind(scan)} · Step {step} of {stepCount}</p>
                          <p className={styles.cardTitle}>{name}</p>
                          <p className={styles.cardMeta}>
                            {scan.title ? `${scanWhen(scan)} · ` : ''}
                            {pagesText(scan.pageCount, scan.video)} · {stepText(scan)}
                          </p>
                          <div
                            className={styles.bar}
                            role="progressbar"
                            aria-valuemin={0}
                            aria-valuemax={stepCount}
                            aria-valuenow={step}
                            aria-label={`${scan.video ? 'Video' : 'Scan'} progress: step ${step} of ${stepCount}`}
                          >
                            <div className={styles.barFill} style={{ width: `${(step / stepCount) * 100}%` }} />
                          </div>
                        </div>
                        <span className={styles.rowActions}>
                          {confirmingScan === scan.id ? (
                            <>
                              <span className={styles.rowMeta}>{scan.video ? 'Remove this video and everything read from it?' : 'Remove this scan, its pages and everything read from it?'}</span>
                              <button type="button" className="button" aria-label={`Yes, remove scan ${label}`} onClick={() => removeScan(scan)}>
                                Yes, remove
                              </button>
                              <button
                                type="button"
                                className="button button-secondary"
                                autoFocus
                                aria-label={`Keep scan ${label}`}
                                onClick={() => {
                                  focusAfterScanKeep.current = scan.id
                                  setConfirmingScan(undefined)
                                }}
                              >
                                Keep
                              </button>
                            </>
                          ) : (
                            <>
                              <a
                                href={`#/scan/${scan.id}/${STEP_ROUTE[scan.step]}`}
                                className={`button button-secondary ${styles.softButton}`}
                                aria-label={`Carry on with ${label}`}
                              >
                                Carry on
                              </a>
                              <Menu
                                label={`More actions for scan ${label}`}
                                icon="more"
                                triggerRef={(el) => {
                                  if (el) scanRemoveButtons.current.set(scan.id, el)
                                  else scanRemoveButtons.current.delete(scan.id)
                                }}
                                items={[{ label: 'Remove', ariaLabel: `Remove scan ${label}`, onSelect: () => setConfirmingScan(scan.id) }]}
                              />
                            </>
                          )}
                        </span>
                      </li>
                    )
                  })}
                </ul>
              </section>
            ) : null}
          </div>
        ) : null}
        <section className={styles.panel} aria-labelledby="songs-title">
          <div className={styles.tableHead}>
            <span>Song</span>
          </div>
          <ul className={styles.list} aria-label="Songs">
            {sampleShown ? (
              <li className={styles.row}>
                <span className={`${styles.tile} ${styles.tileMidi}`}>
                  <Icon name="note" size={20} />
                </span>
                <div className={styles.rowText}>
                  <div>
                    <span className={styles.rowTitle} data-title="">
                      {sampleJson.title}
                    </span>
                    <span className={styles.rowMeta}> · Sample</span>
                  </div>
                  <div className={styles.rowMeta}>
                    {sampleJson.composer} · {notesText(SAMPLE_NOTES)}
                  </div>
                </div>
                <span className={styles.rowActions}>
                  <a href="#/play" className={`button ${styles.softButton}`} aria-label={`Play ${sampleJson.title}`}>
                    Play
                  </a>
                  {/* Where the other rows have their menu, so every Play button lines up. */}
                  <span className={styles.menuSlot} data-menu-slot="" aria-hidden="true" />
                </span>
              </li>
            ) : null}
            {rows.map((row) => {
              const fullId = fullIdOf(row)
              const runHere = run !== undefined && fullId !== undefined && run.songId === fullId
              const endedHere = ended !== undefined && fullId !== undefined && ended.songId === fullId
              const canMake = canMakeOf(row)
              const busyElsewhere = run !== undefined && !runHere
              const reasonId = `simplify-busy-${fullId}`
              const noteId = `simplify-note-${fullId}`
              const level = selectedLevel(row)
              const playId = (row.levels.find((item) => item.level === level) ?? row.levels[0]).id
              const details = [
                row.composer,
                KIND_LABEL[row.kind],
                notesText(row.noteCount),
                topLevelOf(row) !== 'full' ? `${LEVEL_LABEL[topLevelOf(row)]} only` : undefined
              ].filter((part): part is string => part !== undefined)
              return (
                <li key={row.groupId} className={styles.row}>
                  <span className={`${styles.tile} ${TILE_CLASS[row.kind]}`}>
                    <Icon name={TILE_ICON[row.kind]} size={20} />
                  </span>
                  <div className={styles.rowText}>
                    <div>
                      <span className={styles.rowTitle} data-title="">
                        {row.title}
                      </span>
                    </div>
                    <div className={styles.rowMeta}>
                      {details.map((part, index) => (
                        <span key={part}>
                          {index > 0 ? ' · ' : ''}
                          {part}
                        </span>
                      ))}
                      {canMake && !runHere ? (
                        <>
                          {' · '}
                          <button
                            type="button"
                            className={styles.linkButton}
                            aria-disabled={busyElsewhere}
                            aria-describedby={busyElsewhere ? `${noteId} ${reasonId}` : noteId}
                            onClick={() => makeSimpler(row)}
                          >
                            Make simpler versions
                          </button>
                          <span className={styles.planNote} aria-hidden="true">
                            {' · '}
                            <span>{PLAN_SHORT}</span>
                          </span>
                          <span id={noteId} className={a11y.visuallyHidden}>
                            {MAKE_NOTE}
                          </span>
                        </>
                      ) : null}
                    </div>
                    {runHere || endedHere || canMake ? (
                      <div className={styles.simplify}>
                        {runHere ? (
                          <button type="button" className="button button-secondary" onClick={stopSimpler}>
                            Stop making
                          </button>
                        ) : null}
                        {busyElsewhere && canMake ? (
                          <span id={reasonId} className={styles.rowMeta}>
                            Simpler versions of another song are being made. Wait for them to finish.
                          </span>
                        ) : null}
                        <p
                          role="status"
                          aria-live="polite"
                          tabIndex={-1}
                          className={styles.simplifyStatus}
                          ref={(el) => {
                            if (el && fullId) statusLines.current.set(fullId, el)
                            else if (fullId) statusLines.current.delete(fullId)
                          }}
                        >
                          {runHere ? runningText(run) : endedHere ? ended.message : ''}
                        </p>
                      </div>
                    ) : null}
                  </div>
                  <span className={styles.rowActions}>
                    {confirming === row.groupId ? (
                      <>
                        <span className={styles.rowMeta}>
                          {row.levels.length > 1 ? 'Remove this song and its simpler versions?' : 'Remove this song?'}
                        </span>
                        <button type="button" className="button" aria-label={`Yes, remove ${row.title}`} onClick={() => removeSong(row)}>
                          Yes, remove
                        </button>
                        <button
                          type="button"
                          className="button button-secondary"
                          autoFocus
                          aria-label={`Keep ${row.title}`}
                          onClick={() => {
                            focusAfterKeep.current = row.groupId
                            setConfirming(undefined)
                          }}
                        >
                          Keep
                        </button>
                      </>
                    ) : (
                      <>
                        {row.levels.length > 1 ? (
                          <span role="radiogroup" aria-label={`Level of ${row.title}`} className={styles.segmented}>
                            {row.levels.map((item) => {
                              const on = item.level === level
                              return (
                                <button
                                  key={item.id}
                                  type="button"
                                  role="radio"
                                  aria-checked={on}
                                  tabIndex={on ? 0 : -1}
                                  className={on ? `${styles.segment} ${styles.segmentOn}` : styles.segment}
                                  ref={(el) => {
                                    if (el) levelRadios.current.set(`${row.groupId}:${item.level}`, el)
                                    else levelRadios.current.delete(`${row.groupId}:${item.level}`)
                                  }}
                                  onClick={() => setPicked((old) => ({ ...old, [row.groupId]: item.level }))}
                                  onKeyDown={(event) => onLevelKey(row, event)}
                                >
                                  {LEVEL_LABEL[item.level]}
                                </button>
                              )
                            })}
                          </span>
                        ) : null}
                        <a
                          href={`#/play/${playId}`}
                          className={`button ${styles.softButton}`}
                          aria-label={row.levels.length > 1 ? `Play ${row.title}, ${LEVEL_LABEL[level]}` : `Play ${row.title}`}
                        >
                          Play
                        </a>
                        <Menu
                          label={`More actions for ${row.title}`}
                          icon="more"
                          triggerRef={(el) => {
                            if (el) removeButtons.current.set(row.groupId, el)
                            else removeButtons.current.delete(row.groupId)
                          }}
                          items={[{ label: 'Remove', ariaLabel: `Remove ${row.title}`, onSelect: () => setConfirming(row.groupId) }]}
                        />
                      </>
                    )}
                  </span>
                </li>
              )
            })}
          </ul>
          {listProblem ? <p className={styles.empty}>{listProblem}</p> : null}
          {searching && rows.length === 0 && !sampleShown ? <p className={styles.empty}>No songs match “{query.trim()}”.</p> : null}
          {!searching && filter !== 'all' && songs !== undefined && rows.length === 0 ? (
            <>
              <p className={styles.empty}>{FILTER_EMPTY[filter]}</p>
              <p className={styles.emptyAction}>
                {filter === 'scanned' ? (
                  <a href="#/scan" className="button button-secondary">
                    Scan sheet music
                  </a>
                ) : filter === 'video' ? (
                  <a href="#/video" className="button button-secondary">
                    Import video
                  </a>
                ) : (
                  <button type="button" className="button button-secondary" aria-disabled={importing} onClick={importFile}>
                    Import file
                  </button>
                )}
              </p>
            </>
          ) : null}
          {songs && songs.length === 0 && filter === 'all' && !searching ? (
            <>
              <p className={styles.empty}>
                You have no songs of your own yet. In the + menu, choose Import file to add a MIDI or MusicXML file, Scan sheet music to
                add a PDF or photos, or Import video to add a falling-note video.
              </p>
              <p className={styles.empty}>
                New to the piano? Start with the lessons. <a href="#/lessons" className="button button-secondary">Beginner lessons</a>
              </p>
            </>
          ) : null}
        </section>
      </main>
    </Shell>
  )
}
