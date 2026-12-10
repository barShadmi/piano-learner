/// <reference types="vite/client" />
import { useCallback, useEffect, useRef, useState } from 'react'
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
import { groupSongs, type LibraryRow } from '../library/groupSongs'
import styles from './Library.module.css'

const LEVEL_LABEL: Record<SongLevel, string> = {
  melody: 'Melody',
  'melody-bass': 'Melody and bass',
  full: 'Full'
}

const MAKE_NOTE = 'Claude Code makes these from your song. It uses your Claude plan.'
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

// The name of an unfinished scan: its title, or "Scan from <date and time>".
function scanName(scan: UnfinishedScan): string {
  return scan.title ? scan.title : `Scan from ${scanWhen(scan)}`
}

const pagesText = (count: number, video?: boolean): string =>
  video ? 'From a video' : `${count} ${count === 1 ? 'page' : 'pages'}`

function notesText(count: number): string {
  return `${count} ${count === 1 ? 'note' : 'notes'}`
}

// The bundled sample is always first in the list. It is not stored in the songs folder.
export default function Library() {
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

  const rows = groupSongs(songs ?? [])

  return (
    <main className={styles.screen}>
      <div className={styles.header}>
        <h1 className={styles.title} id="songs-title" tabIndex={-1} ref={headingRef}>
          Your songs
        </h1>
        <div className={styles.actions}>
          <button type="button" className="button" aria-disabled={importing} onClick={importFile}>
            Import file
          </button>
          <a href="#/scan" className="button button-secondary">
            Scan sheet music
          </a>
          <a href="#/video" className="button button-secondary">
            Import video
          </a>
          <a href="#/sound" className="button button-secondary">
            Sound
          </a>
          <a href="#/lessons" className="button button-secondary">
            Beginner lessons
          </a>
          <a href="#/progress" className="button button-secondary">
            Progress
          </a>
        </div>
      </div>
      <p className={styles.status} role="status" tabIndex={-1} ref={statusRef}>
        {importing ? 'Importing…' : message}
      </p>
      {scans.length > 0 ? (
        <section className={styles.panel} aria-labelledby="unfinished-title">
          <h2 className={styles.sectionTitle} id="unfinished-title">
            Not finished yet
          </h2>
          <ul className={styles.list}>
            {scans.map((scan) => {
              const name = scanName(scan)
              // What a screen reader says for the buttons, so two scans with one name are told apart.
              const label = `${name}${scan.title ? `, ${scanWhen(scan)}` : ''}, ${pagesText(scan.pageCount, scan.video)}, ${stepText(scan)}`
              return (
                <li key={scan.id} className={styles.row}>
                  <span className={styles.rowTitle}>
                    {name}
                    <span className={styles.rowMeta}>
                      {' '}
                      {scan.title ? `· ${scanWhen(scan)} ` : ''}· {pagesText(scan.pageCount, scan.video)} · {stepText(scan)}
                    </span>
                  </span>
                  <span className={styles.rowActions}>
                    {confirmingScan === scan.id ? (
                      <>
                        <span className={styles.rowMeta}>
                          Remove this scan? Its pages and everything read from it are deleted.
                        </span>
                        <button
                          type="button"
                          className="button"
                          aria-label={`Yes, remove scan ${label}`}
                          onClick={() => removeScan(scan)}
                        >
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
                        <button
                          type="button"
                          className={`button button-secondary ${styles.plain}`}
                          aria-label={`Remove scan ${label}`}
                          ref={(el) => {
                            if (el) scanRemoveButtons.current.set(scan.id, el)
                            else scanRemoveButtons.current.delete(scan.id)
                          }}
                          onClick={() => setConfirmingScan(scan.id)}
                        >
                          Remove
                        </button>
                        <a
                          href={`#/scan/${scan.id}/${STEP_ROUTE[scan.step]}`}
                          className={`button button-secondary ${styles.playButton}`}
                          aria-label={`Carry on with ${label}`}
                        >
                          Carry on
                        </a>
                      </>
                    )}
                  </span>
                </li>
              )
            })}
          </ul>
        </section>
      ) : null}
      <section className={styles.panel} aria-labelledby="songs-title">
        <ul className={styles.list}>
          <li className={styles.row}>
            <span className={styles.rowTitle}>
              {sampleJson.title}{' '}
              <span className={styles.rowMeta}>Sample</span>
            </span>
            <a
              href="#/play"
              className={`button ${styles.playButton}`}
              aria-label={`Play ${sampleJson.title}`}
            >
              Play
            </a>
          </li>
          {rows.map((row) => (
            <li key={row.groupId} className={styles.row}>
              <span className={styles.rowTitle}>
                {row.title}
                {row.composer ? <span className={styles.rowMeta}> · {row.composer}</span> : null}
                <span className={styles.rowMeta}>
                  {' '}
                  · {KIND_LABEL[row.kind]} · {notesText(row.noteCount)}
                </span>
                {topLevelOf(row) !== 'full' ? (
                  <span className={styles.rowMeta}>
                    {' '}
                    · {LEVEL_LABEL[topLevelOf(row)]} only
                  </span>
                ) : null}
              </span>
              <span className={styles.rowActions}>
                {confirming === row.groupId ? (
                  <>
                    <span className={styles.rowMeta}>
                      {row.levels.length > 1
                        ? 'Remove this song and its simpler versions?'
                        : 'Remove this song?'}
                    </span>
                    <button
                      type="button"
                      className="button"
                      aria-label={`Yes, remove ${row.title}`}
                      onClick={() => removeSong(row)}
                    >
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
                    <button
                      type="button"
                      className={`button button-secondary ${styles.plain}`}
                      aria-label={`Remove ${row.title}`}
                      ref={(el) => {
                        if (el) removeButtons.current.set(row.groupId, el)
                        else removeButtons.current.delete(row.groupId)
                      }}
                      onClick={() => setConfirming(row.groupId)}
                    >
                      Remove
                    </button>
                    {row.levels.length > 1 ? (
                      <span role="group" aria-label={`Versions of ${row.title}`} className={styles.levels}>
                        <span className={styles.rowMeta}>Play:</span>
                        {row.levels.map(({ level, id }, index) => (
                          <a
                            key={id}
                            href={`#/play/${id}`}
                            className={
                              index === 0 ? `button ${styles.playButton}` : `button button-secondary ${styles.playButton}`
                            }
                            aria-label={`Play ${row.title}, ${LEVEL_LABEL[level]}`}
                          >
                            {LEVEL_LABEL[level]}
                          </a>
                        ))}
                      </span>
                    ) : (
                      <a
                        href={`#/play/${row.levels[0].id}`}
                        className={`button ${styles.playButton}`}
                        aria-label={`Play ${row.title}`}
                      >
                        Play
                      </a>
                    )}
                  </>
                )}
              </span>
              {(() => {
                const fullId = fullIdOf(row)
                const runHere = run !== undefined && fullId !== undefined && run.songId === fullId
                const endedHere = ended !== undefined && fullId !== undefined && ended.songId === fullId
                const canMake = canMakeOf(row)
                // The block is kept while this row's run is going, so its status is not lost when the list refreshes.
                if (!runHere && !endedHere && !canMake) return null
                const busyElsewhere = run !== undefined && !runHere
                const reasonId = `simplify-busy-${fullId}`
                return (
                  <div className={styles.simplify}>
                    {runHere ? (
                      <button type="button" className="button button-secondary" onClick={stopSimpler}>
                        Stop making
                      </button>
                    ) : canMake ? (
                      <button
                        type="button"
                        className="button button-secondary"
                        aria-disabled={busyElsewhere}
                        aria-describedby={busyElsewhere ? reasonId : undefined}
                        onClick={() => makeSimpler(row)}
                      >
                        Make simpler versions
                      </button>
                    ) : null}
                    {canMake && !runHere ? <span className={styles.rowMeta}>{MAKE_NOTE}</span> : null}
                    {busyElsewhere && canMake ? (
                      <span id={reasonId} className={styles.rowMeta}>
                        Another song is being made.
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
                )
              })()}
            </li>
          ))}
        </ul>
        {listProblem ? <p className={styles.empty}>{listProblem}</p> : null}
        {songs && songs.length === 0 ? (
          <>
            <hr className={styles.separator} />
            <p className={styles.empty}>
              You have no songs of your own yet. Press Import file to add a MIDI or MusicXML file, or
              Scan sheet music to add a PDF or photos, or Import video to add a falling-note video.
            </p>
            <p className={styles.empty}>
              New to the piano? Start with the lessons. <a href="#/lessons" className="button button-secondary">Beginner lessons</a>
            </p>
          </>
        ) : null}
      </section>
    </main>
  )
}
