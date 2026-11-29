import { useEffect, useRef, useState } from 'react'
import { CLEAN_NOT_SAVED, MAX_SCAN_PAGES, SCAN_NOT_FOUND, type PageExtension } from '../../../shared/scans'
import {
  NO_STAFF_LINES,
  PAGE_NOT_CLEANED,
  TILT_STEP,
  cleanOnWorker,
  closeCleanWorker,
  encodePng,
  loadRgba,
  tiltFor,
  tiltWords
} from '../scan/cleanPages'
import styles from './Clean.module.css'

const MIME: Record<PageExtension, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp'
}

// What the screen knows about one page.
interface CleanPageState {
  originalUrl: string
  /** The cleaned picture (a blob address), once there is one. */
  cleanUrl?: string
  /** The same picture as PNG bytes, kept so "Use cleaned" can save it again. */
  cleanBytes?: Uint8Array
  /** Which picture the next steps will use. */
  use: 'cleaned' | 'original'
  /** The angle the clean-up found, once known. Bar's nudges are added to it. */
  found: number | null
  offset: number
  working: boolean
  /** Said under the pictures, e.g. that no staff lines were found. */
  note: string
}

interface Original {
  bytes: Uint8Array
  mime: string
}

export default function Clean({ scanId }: { scanId: string }) {
  const [pages, setPages] = useState<CleanPageState[]>([])
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState('Opening your pages…')
  // The original files, to start again from when the tilt changes.
  const originals = useRef<Original[]>([])
  // Every blob address made here, so they can all be given back when the screen closes.
  const urls = useRef(new Set<string>())
  const alive = useRef(true)
  // The blob address of each page's cleaned picture, so an old one can be given back outside React's updates.
  const cleanUrls = useRef<Array<string | undefined>>([])

  const makeUrl = (bytes: Uint8Array, mime: string): string => {
    const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mime }))
    urls.current.add(url)
    return url
  }
  const dropUrl = (url: string | undefined): void => {
    if (url === undefined) return
    URL.revokeObjectURL(url)
    urls.current.delete(url)
  }
  const patch = (index: number, change: Partial<CleanPageState>): void => {
    setPages((current) => current.map((page, i) => (i === index ? { ...page, ...change } : page)))
  }

  // Cleans one page from its original at the given angle (or finds the angle) and saves it.
  // Gives the found angle, or null when the page could not be cleaned.
  const cleanOne = async (
    index: number,
    tilt: number | undefined,
    stale: () => boolean
  ): Promise<void> => {
    const original = originals.current[index]
    const rgba = await loadRgba(original.bytes, original.mime)
    const result = await cleanOnWorker(rgba, tilt)
    const bytes = await encodePng(result.gray)
    const saved = await window.pianoLearner.scans.saveClean(scanId, index, bytes)
    if (!saved.ok) throw new Error(saved.error)
    if (stale()) return
    const url = makeUrl(bytes, 'image/png')
    const old = cleanUrls.current[index]
    cleanUrls.current[index] = url
    dropUrl(old)
    setPages((current) =>
      current.map((page, i) => {
        if (i !== index) return page
        return {
          ...page,
          cleanUrl: url,
          cleanBytes: bytes,
          use: 'cleaned',
          found: tilt === undefined ? result.angle : page.found,
          note: tilt === undefined && !result.confident ? NO_STAFF_LINES : page.note
        }
      })
    )
  }

  useEffect(() => {
    alive.current = true
    // This run only; a later run (or closing the screen) makes it stale.
    let cancelled = false
    originals.current = []
    cleanUrls.current = []
    const mine = urls.current
    void (async () => {
      const loaded: CleanPageState[] = []
      const todo: number[] = []
      for (let index = 0; index < MAX_SCAN_PAGES; index++) {
        const page = await window.pianoLearner.scans.page(scanId, index)
        if (cancelled) return
        if (!page.ok) {
          if (index === 0) setMessage(SCAN_NOT_FOUND)
          break
        }
        const mime = MIME[page.ext]
        originals.current.push({ bytes: page.data, mime })
        const existing = await window.pianoLearner.scans.cleanPage(scanId, index)
        if (cancelled) return
        const state: CleanPageState = {
          originalUrl: makeUrl(page.data, mime),
          use: 'cleaned',
          found: null,
          offset: 0,
          working: false,
          note: ''
        }
        if (existing.ok && 'choice' in existing) {
          // Bar chose the original on an earlier visit: keep that, and do not clean again.
          state.use = 'original'
        } else if (existing.ok) {
          state.cleanBytes = existing.data
          state.cleanUrl = makeUrl(existing.data, 'image/png')
          cleanUrls.current[index] = state.cleanUrl
        } else {
          state.working = true
          todo.push(index)
        }
        loaded.push(state)
      }
      setPages(loaded)
      setLoading(false)
      if (loaded.length === 0) return
      if (todo.length === 0) {
        setMessage('Your pages are ready. Choose the original or the cleaned page for each one.')
        return
      }
      let failed = 0
      for (const [n, index] of todo.entries()) {
        setMessage(`Cleaning page ${index + 1} (${n + 1} of ${todo.length})…`)
        try {
          await cleanOne(index, undefined, () => cancelled)
        } catch (error) {
          console.error('The page could not be cleaned:', error)
          failed++
          if (!cancelled) patch(index, { use: 'original', note: PAGE_NOT_CLEANED })
        }
        if (cancelled) return
        patch(index, { working: false })
      }
      setMessage(
        failed === 0
          ? 'Your pages are ready. Choose the original or the cleaned page for each one.'
          : PAGE_NOT_CLEANED
      )
    })()
    return () => {
      cancelled = true
      alive.current = false
      for (const url of mine) URL.revokeObjectURL(url)
      mine.clear()
      closeCleanWorker()
    }
    // cleanOne and patch only use refs and the stable setters, so the page loads once per scan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanId])

  const nudge = async (index: number, direction: -1 | 1): Promise<void> => {
    const page = pages[index]
    if (!page || page.working) return
    const offset = Math.round((page.offset + direction * TILT_STEP) * 10) / 10
    patch(index, { working: true })
    setMessage(`Turning page ${index + 1}…`)
    try {
      let found = page.found
      if (found === null) {
        // The page was cleaned on an earlier visit, so the angle that was found is not known. Look again.
        const rgba = await loadRgba(originals.current[index].bytes, originals.current[index].mime)
        found = (await cleanOnWorker(rgba, undefined)).angle
        if (!alive.current) return
        patch(index, { found })
      }
      await cleanOne(index, tiltFor(found, offset), () => !alive.current)
      if (!alive.current) return
      patch(index, { offset, working: false, note: '' })
      setMessage(`Page ${index + 1}: ${tiltWords(offset)}.`)
    } catch (error) {
      console.error('The page could not be turned:', error)
      if (!alive.current) return
      patch(index, { working: false })
      setMessage(error instanceof Error && error.message === CLEAN_NOT_SAVED ? CLEAN_NOT_SAVED : PAGE_NOT_CLEANED)
    }
  }

  const chooseOriginal = async (index: number): Promise<void> => {
    const page = pages[index]
    if (!page || page.working) return
    patch(index, { working: true })
    try {
      const reply = await window.pianoLearner.scans.removeClean(scanId, index)
      if (!alive.current) return
      if (!reply.ok) {
        patch(index, { working: false })
        setMessage(reply.error)
        return
      }
      patch(index, { working: false, use: 'original' })
      setMessage(`Page ${index + 1} will use the original.`)
    } catch (error) {
      console.error('The original could not be chosen:', error)
      if (!alive.current) return
      patch(index, { working: false })
      setMessage(PAGE_NOT_CLEANED)
    }
  }

  const chooseCleaned = async (index: number): Promise<void> => {
    const page = pages[index]
    if (!page || page.working) return
    patch(index, { working: true })
    try {
      if (page.cleanBytes === undefined) {
        // The page was never cleaned (or Bar chose the original before): clean it now and save it.
        setMessage(`Cleaning page ${index + 1}…`)
        await cleanOne(index, undefined, () => !alive.current)
        if (!alive.current) return
        patch(index, { working: false })
        setMessage(`Page ${index + 1} will use the cleaned page.`)
        return
      }
      const reply = await window.pianoLearner.scans.saveClean(scanId, index, page.cleanBytes)
      if (!alive.current) return
      if (!reply.ok) {
        patch(index, { working: false })
        setMessage(reply.error)
        return
      }
      patch(index, { working: false, use: 'cleaned' })
      setMessage(`Page ${index + 1} will use the cleaned page.`)
    } catch (error) {
      console.error('The cleaned page could not be chosen:', error)
      if (!alive.current) return
      patch(index, { working: false })
      setMessage(CLEAN_NOT_SAVED)
    }
  }

  return (
    <main className={styles.screen}>
      <div className={styles.header}>
        <h1 className={styles.title} id="clean-title">
          Clean up pages
        </h1>
        <div className={styles.actions}>
          <a href={`#/scan/${scanId}`} className="button button-secondary">
            Back to pages
          </a>
          {pages.length > 0 ? (
            <a href={`#/scan/${scanId}/lines`} className="button">
              Next: find the lines
            </a>
          ) : null}
        </div>
      </div>
      <p className={styles.status} role="status">
        {message}
      </p>
      <section className={styles.panel} aria-labelledby="clean-title">
        {!loading && pages.length === 0 ? (
          <p className={styles.empty}>There are no pages to clean up.</p>
        ) : (
          <ul className={styles.pages}>
            {pages.map((page, index) => {
              const number = index + 1
              return (
                <li key={page.originalUrl} className={styles.page}>
                  <h2 className={styles.pageTitle}>Page {number}</h2>
                  <div className={styles.pair}>
                    <figure
                      className={page.use === 'original' ? `${styles.figure} ${styles.chosen}` : styles.figure}
                      data-chosen={page.use === 'original' ? 'true' : undefined}
                    >
                      <img
                        className={styles.picture}
                        src={page.originalUrl}
                        alt={`Original of page ${number}`}
                      />
                      <figcaption className={styles.caption}>Original</figcaption>
                    </figure>
                    <figure
                      className={page.use === 'cleaned' ? `${styles.figure} ${styles.chosen}` : styles.figure}
                      data-chosen={page.use === 'cleaned' ? 'true' : undefined}
                    >
                      {page.cleanUrl ? (
                        <img
                          className={styles.picture}
                          src={page.cleanUrl}
                          alt={`Cleaned page ${number}`}
                        />
                      ) : (
                        <div className={styles.waiting}>{page.working ? 'Cleaning…' : 'No cleaned page'}</div>
                      )}
                      <figcaption className={styles.caption}>Cleaned</figcaption>
                    </figure>
                  </div>
                  <div className={styles.controls}>
                    <button
                      type="button"
                      className="button button-secondary"
                      aria-disabled={page.working}
                      aria-label={`Tilt left, page ${number}`}
                      onClick={() => void nudge(index, -1)}
                    >
                      Tilt left
                    </button>
                    <button
                      type="button"
                      className="button button-secondary"
                      aria-disabled={page.working}
                      aria-label={`Tilt right, page ${number}`}
                      onClick={() => void nudge(index, 1)}
                    >
                      Tilt right
                    </button>
                    <span className={styles.tilt}>{tiltWords(page.offset)}</span>
                  </div>
                  <div className={styles.controls}>
                    <button
                      type="button"
                      className="button button-secondary"
                      aria-disabled={page.working}
                      aria-pressed={page.use === 'original'}
                      aria-label={`Use original, page ${number}`}
                      onClick={() => void chooseOriginal(index)}
                    >
                      Use original
                    </button>
                    <button
                      type="button"
                      className="button button-secondary"
                      aria-disabled={page.working}
                      aria-pressed={page.use === 'cleaned'}
                      aria-label={`Use cleaned, page ${number}`}
                      onClick={() => void chooseCleaned(index)}
                    >
                      Use cleaned
                    </button>
                  </div>
                  <p className={styles.choice}>
                    Using: {page.use === 'cleaned' ? 'the cleaned page' : 'the original photo'}
                  </p>
                  {page.note ? <p className={styles.note}>{page.note}</p> : null}
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </main>
  )
}
