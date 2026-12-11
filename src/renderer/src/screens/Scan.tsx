import { useEffect, useRef, useState } from 'react'
import {
  MAX_SCAN_PAGES,
  PAGES_NOT_SAVED,
  PHOTO_NOT_READ,
  PAGE_NOT_REMOVED,
  PDF_NOT_OPENED,
  SCAN_NOT_FOUND,
  SCAN_NOT_STARTED,
  TOO_MANY_PAGES,
  isPageExtension,
  type PageExtension,
  type ScanPage
} from '../../../shared/scans'
import { canDecodeImage } from '../scan/canDecode'
import { ScreenTitle, ScreenTools } from '../ShellSlots'
import page from '../styles/page.module.css'
import FlowSteps from './FlowSteps'
import styles from './Scan.module.css'

// One page picture on the screen. `url` is a blob address made here and given back when the page goes.
interface Thumb {
  key: number
  url: string
}

const MIME: Record<PageExtension, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp'
}

function thumbFor(key: number, page: ScanPage): Thumb {
  const bytes = new Uint8Array(page.data)
  return { key, url: URL.createObjectURL(new Blob([bytes], { type: MIME[page.ext] })) }
}

export default function Scan({ scanId: startId }: { scanId?: string }) {
  // The scan folder in the main process. Made by the first "Choose a file"; later files are added to it.
  // Coming back from the clean-up screen, it is in the address (#/scan/<id>) and the pages are read again.
  const [scanId, setScanId] = useState<string | undefined>(startId)
  const [pages, setPages] = useState<Thumb[]>([])
  const [busy, setBusy] = useState(startId !== undefined)
  // "Reading page 3 of 6…" while a PDF is drawn.
  const [progress, setProgress] = useState('')
  // The last result: the reason something failed, or "Removed page 2.". Empty at the start.
  const [message, setMessage] = useState('')
  const nextKey = useRef(1)
  const chooseButton = useRef<HTMLButtonElement>(null)
  // The pages now shown, so their blob addresses can be given back when the screen closes.
  const shown = useRef<Thumb[]>([])

  useEffect(() => {
    shown.current = pages
  }, [pages])

  // Back from the clean-up screen: read the pages of this scan again.
  useEffect(() => {
    if (startId === undefined) return
    let cancelled = false
    void (async () => {
      const found: Thumb[] = []
      try {
        for (let index = 0; index < MAX_SCAN_PAGES; index++) {
          const reply = await window.pianoLearner.scans.page(startId, index)
          if (!reply.ok) {
            if (index === 0 && !cancelled) setMessage(reply.error)
            break
          }
          found.push(thumbFor(nextKey.current++, reply))
        }
      } catch (error) {
        console.error('The pages could not be read:', error)
        if (!cancelled) setMessage(SCAN_NOT_FOUND)
      }
      if (cancelled) {
        for (const thumb of found) URL.revokeObjectURL(thumb.url)
        return
      }
      setPages(found)
      setBusy(false)
    })()
    return () => {
      cancelled = true
    }
  }, [startId])

  useEffect(() => {
    return () => {
      for (const thumb of shown.current) URL.revokeObjectURL(thumb.url)
    }
  }, [])

  const choose = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setMessage('')
    setProgress('')
    try {
      const reply = await window.pianoLearner.scans.choose(scanId)
      // A cancelled dialog says nothing.
      if (!reply.ok) {
        if ('error' in reply) setMessage(reply.error)
        return
      }
      setScanId(reply.scanId)
      // Keep the scan id in the address, so coming back from the clean-up screen finds the pages.
      // (replaceState: no page change, and no new entry in the history.)
      window.history.replaceState(null, '', `#/scan/${reply.scanId}`)

      // Files in the order they were chosen; a PDF's pages in page order.
      const added: ScanPage[] = []
      // A PDF that cannot be read is left out and says why; the other files chosen with it are kept.
      const problems = new Set<string>()
      for (const file of reply.files) {
        if (file.kind === 'pdf') {
          // pdf.js is big, so it is only loaded when a PDF is really chosen.
          let drawn: Awaited<ReturnType<typeof import('../scan/pdfPages').pdfToPngPages>>
          try {
            const { pdfToPngPages } = await import('../scan/pdfPages')
            drawn = await pdfToPngPages(file.data, {
              onProgress: (page, total) => setProgress(`Reading page ${page} of ${total}…`)
            })
          } catch (error) {
            // The PDF code could not be loaded: this file is left out, the others stay.
            console.error('The PDF code could not be loaded:', error)
            problems.add(PDF_NOT_OPENED)
            continue
          }
          if (!drawn.ok) {
            problems.add(drawn.error)
            continue
          }
          for (const data of drawn.pages) added.push({ ext: 'png', data })
        } else if (isPageExtension(file.ext)) {
          if (!(await canDecodeImage(file.data, MIME[file.ext]))) {
            problems.add(PHOTO_NOT_READ)
            continue
          }
          added.push({ ext: file.ext, data: file.data })
        }
      }
      setProgress('')
      const problemText = [...problems].join(' ')
      if (added.length === 0) {
        setMessage(problemText)
        return
      }
      if (pages.length + added.length > MAX_SCAN_PAGES) {
        setMessage(TOO_MANY_PAGES)
        return
      }

      const saved = await window.pianoLearner.scans.savePages(reply.scanId, added)
      if (!saved.ok) {
        setMessage(saved.error)
        return
      }
      setPages((current) => [...current, ...added.map((page) => thumbFor(nextKey.current++, page))])
      setMessage(problemText)
    } catch (error) {
      console.error('The scan failed:', error)
      setMessage(scanId === undefined ? SCAN_NOT_STARTED : PAGES_NOT_SAVED)
    } finally {
      setProgress('')
      setBusy(false)
    }
  }

  const remove = async (index: number): Promise<void> => {
    if (busy || scanId === undefined) return
    setBusy(true)
    setMessage('')
    try {
      const reply = await window.pianoLearner.scans.removePage(scanId, index)
      if (!reply.ok) {
        setMessage(reply.error)
        return
      }
      const gone = pages[index]
      if (gone) URL.revokeObjectURL(gone.url)
      setPages((current) => current.filter((_, i) => i !== index))
      setMessage(`Removed page ${index + 1}.`)
      // The button that was pressed is gone, so keep the keyboard's place on the screen.
      chooseButton.current?.focus()
    } catch (error) {
      console.error('The page could not be removed:', error)
      setMessage(PAGE_NOT_REMOVED)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className={page.page}>
      <ScreenTitle id="scan-title">Scan sheet music</ScreenTitle>
      <ScreenTools>
        <a href="#/" className={`button button-secondary ${page.soft}`}>
          Back to your songs
        </a>
        {pages.length > 0 && scanId !== undefined ? (
          <a href={`#/scan/${scanId}/clean`} className="button">
            Next: clean up pages
          </a>
        ) : null}
      </ScreenTools>
      <FlowSteps flow="scan" current="pages" />
      <p className={page.status} role="status">
        {progress || message}
      </p>
      <section className={page.group} aria-labelledby="scan-title">
        <div className={page.row}>
          <button
            type="button"
            ref={chooseButton}
            className="button"
            aria-disabled={busy}
            onClick={() => void choose()}
          >
            {pages.length === 0 ? 'Choose a file' : 'Choose another file'}
          </button>
        </div>
        <div className={styles.body}>
          {pages.length === 0 ? (
            <p className={styles.empty}>
              Choose a PDF or photos of your sheet music. Every page shows up here. A scan can have up to{' '}
              {MAX_SCAN_PAGES} pages.
            </p>
          ) : (
            <ul className={styles.pages}>
              {pages.map((thumb, index) => (
                <li key={thumb.key} className={styles.page}>
                  <img className={styles.thumb} src={thumb.url} alt={`Sheet music page ${index + 1}`} />
                  <span className={styles.pageLabel}>Page {index + 1}</span>
                  <button
                    type="button"
                    className={`button button-secondary ${page.soft}`}
                    aria-disabled={busy}
                    aria-label={`Remove page ${index + 1}`}
                    onClick={() => void remove(index)}
                  >
                    Remove page
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </main>
  )
}
