/// <reference types="vite/client" />
import { useCallback, useEffect, useRef, useState } from 'react'
import sampleJson from '../../../shared/song/samples/canon-opening.json'
import type { SongLevel } from '../../../shared/song'
import type { SongSummary } from '../../../shared/songs'
import { groupSongs, type LibraryRow } from '../library/groupSongs'
import styles from './Library.module.css'

const LEVEL_LABEL: Record<SongLevel, string> = {
  melody: 'Melody',
  'melody-bass': 'Melody and bass',
  full: 'Full'
}

const KIND_LABEL: Record<SongSummary['kind'], string> = {
  sheet: 'Scanned',
  midi: 'Imported',
  musicxml: 'Imported',
  video: 'From video'
}

// The top level of a row (rows list their levels simplest first). A row with no full version shows it.
function topLevelOf(row: LibraryRow): SongLevel {
  return row.levels[row.levels.length - 1].level
}

function notesText(count: number): string {
  return `${count} ${count === 1 ? 'note' : 'notes'}`
}

// The bundled sample is always first in the list. It is not stored in the songs folder.
export default function Library() {
  // undefined until the first answer from the main process.
  const [songs, setSongs] = useState<SongSummary[] | undefined>(undefined)
  const [listProblem, setListProblem] = useState<string | undefined>(undefined)
  const [importing, setImporting] = useState(false)
  // What the last import said: "Added …" or the reason it failed. Empty before any import.
  const [message, setMessage] = useState('')

  // The family (row) waiting for "Remove it?" confirmation, if any.
  const [confirming, setConfirming] = useState<string | undefined>(undefined)
  // Keyboard focus: the status line after a removal, and the row's Remove button after Keep.
  const statusRef = useRef<HTMLParagraphElement>(null)
  const removeButtons = useRef(new Map<string, HTMLButtonElement>())
  const focusAfterKeep = useRef<string | undefined>(undefined)

  useEffect(() => {
    const groupId = focusAfterKeep.current
    if (groupId === undefined || confirming !== undefined) return
    focusAfterKeep.current = undefined
    removeButtons.current.get(groupId)?.focus()
  })

  const removeSong = (row: LibraryRow): void => {
    setConfirming(undefined)
    // Any song of the family removes the whole family in the main process.
    window.pianoLearner.songs.remove(row.levels[0].id).then(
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

  const rows = groupSongs(songs ?? [])

  return (
    <main className={styles.screen}>
      <div className={styles.header}>
        <h1 className={styles.title} id="songs-title">
          Your songs
        </h1>
        <div className={styles.actions}>
          <button type="button" className="button" aria-disabled={importing} onClick={importFile}>
            Import file
          </button>
          <a href="#/scan" className="button button-secondary">
            Scan sheet music
          </a>
          <a href="#/sound" className="button button-secondary">
            Sound
          </a>
        </div>
      </div>
      <p className={styles.status} role="status" tabIndex={-1} ref={statusRef}>
        {importing ? 'Importing…' : message}
      </p>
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
                      className="button button-secondary"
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
                        {row.levels.map(({ level, id }) => (
                          <a
                            key={id}
                            href={`#/play/${id}`}
                            className={`button ${styles.playButton}`}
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
            </li>
          ))}
        </ul>
        {listProblem ? <p className={styles.empty}>{listProblem}</p> : null}
        {songs && songs.length === 0 ? (
          <>
            <hr className={styles.separator} />
            <p className={styles.empty}>
              You have no songs of your own yet. Press Import file to add a MIDI or MusicXML file, or
              Scan sheet music to add a PDF or photos. Videos come later.
            </p>
          </>
        ) : null}
      </section>
    </main>
  )
}
