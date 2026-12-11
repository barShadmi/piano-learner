import { useEffect, useRef, useState } from 'react'
import {
  LINES_NOT_SAVED,
  MAX_LINES_PER_PAGE,
  MAX_SCAN_PAGES,
  SCAN_NOT_FOUND,
  type PageExtension
} from '../../../shared/scans'
import type { Gray, Rect } from '../scan/cleanup'
import { toGray } from '../scan/cleanup'
import { loadRgba } from '../scan/cleanPages'
import {
  LINES_NOT_FOUND,
  addBox,
  boxesFit,
  closeLinesWorker,
  cutToPng,
  findOnWorker,
  moveEdge,
  removeBox,
  sameCut
} from '../scan/cutLines'
import { ScreenTitle, ScreenTools } from '../ShellSlots'
import page from '../styles/page.module.css'
import FlowSteps from './FlowSteps'
import flow from './flow.module.css'
import styles from './Lines.module.css'

const MIME: Record<PageExtension, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp'
}

export const NO_LINES = 'No music found on this page.'
export const PAGE_CHANGED = 'The page changed, so the lines were found again.'
const NOT_SURE = 'The app was not sure about these lines. Please check them, and move the edges where they are wrong.'

// One line: its box on the page picture, its cut picture (PNG bytes) and a blob address to show it.
interface LineItem {
  box: Rect
  data: Uint8Array
  url: string
}

type Edge = 'top' | 'bottom'

export default function Lines({ scanId }: { scanId: string }) {
  const [pageCount, setPageCount] = useState(0)
  const [pageIndex, setPageIndex] = useState(0)
  const [lines, setLines] = useState<LineItem[]>([])
  const [pictureUrl, setPictureUrl] = useState<string | undefined>()
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [busy, setBusy] = useState(true)
  const [message, setMessage] = useState('Opening your pages…')
  const [note, setNote] = useState('')
  const [loaded, setLoaded] = useState(false)

  // The grey pixels of the picture shown, and every blob address made here (all given back when the screen closes).
  const gray = useRef<Gray | undefined>(undefined)
  const urls = useRef(new Set<string>())
  const alive = useRef(true)
  // The blob address of the page picture shown, so the old one is given back outside React's updates.
  const pictureRef = useRef<string | undefined>(undefined)
  const current = useRef({ lines: [] as LineItem[] })
  current.current.lines = lines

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

  // Cuts every box from the picture (reusing the pictures of boxes that did not change), saves them as the
  // page's lines, and shows them. Gives false when the lines could not be saved (the old ones stay shown).
  const commit = async (boxes: Rect[], index: number, stale: () => boolean): Promise<boolean> => {
    const picture = gray.current
    if (!picture) return false
    const old = current.current.lines
    const items: Array<{ box: Rect; data: Uint8Array; url?: string }> = []
    for (const box of boxes) {
      const same = old.find((item) => item.box === box)
      items.push(same ?? { box, data: await cutToPng(picture, box) })
    }
    if (stale()) return false
    // The boxes saved here are in the coordinates of the picture as loaded (at most 2400 px wide, see
    // loadRgba), not of the full-size original file.
    const saved = await window.pianoLearner.scans.saveLines(
      scanId,
      index,
      items.map(({ box, data }) => ({ ...box, data }))
    )
    if (stale()) return false
    if (!saved.ok) {
      setMessage(saved.error)
      return false
    }
    const next: LineItem[] = items.map((item) => ({
      box: item.box,
      data: item.data,
      url: item.url ?? makeUrl(item.data, 'image/png')
    }))
    for (const item of old) if (!next.some((n) => n.url === item.url)) dropUrl(item.url)
    setLines(next)
    return true
  }

  // Finds the lines on the picture shown and saves them. `prefix` is what to say first.
  const findAndSave = async (index: number, prefix: string, stale: () => boolean): Promise<void> => {
    const picture = gray.current
    if (!picture) return
    const found = await findOnWorker(picture)
    if (stale()) return
    // The boxes are all new, so every line is cut again and the old pictures are given back.
    const ok = await commit(found.lines, index, stale)
    if (stale()) return
    if (!ok) return
    setNote(found.lines.length > 0 && !found.confident ? NOT_SURE : '')
    setMessage(`${prefix}${countWords(index, found.lines.length)}`)
  }

  const countWords = (index: number, count: number): string =>
    count === 0
      ? `Page ${index + 1} has no lines.`
      : `Page ${index + 1} has ${count} ${count === 1 ? 'line' : 'lines'}.`

  // How many pages there are.
  useEffect(() => {
    alive.current = true
    const mine = urls.current
    void (async () => {
      let count = 0
      for (; count < MAX_SCAN_PAGES; count++) {
        const page = await window.pianoLearner.scans.page(scanId, count)
        if (!alive.current) return
        if (!page.ok) break
      }
      setPageCount(count)
      if (count === 0) {
        setMessage(SCAN_NOT_FOUND)
        setBusy(false)
        setLoaded(true)
      }
    })()
    return () => {
      alive.current = false
      for (const url of mine) URL.revokeObjectURL(url)
      mine.clear()
      closeLinesWorker()
    }
  }, [scanId])

  // Opens the page: its picture, then the saved lines when they still match, otherwise a new search.
  useEffect(() => {
    if (pageCount === 0) return
    let cancelled = false
    const stale = (): boolean => cancelled || !alive.current
    void (async () => {
      try {
        const page = await window.pianoLearner.scans.page(scanId, pageIndex)
        if (stale()) return
        if (!page.ok) {
          setMessage(SCAN_NOT_FOUND)
          return
        }
        // The picture the next steps use: the cleaned page when there is one, else the original.
        const cleaned = await window.pianoLearner.scans.cleanPage(scanId, pageIndex)
        if (stale()) return
        const useCleaned = cleaned.ok && !('choice' in cleaned)
        const bytes = cleaned.ok && !('choice' in cleaned) ? cleaned.data : page.data
        const mime = useCleaned ? 'image/png' : MIME[page.ext]
        const picture = toGray(await loadRgba(bytes, mime))
        if (stale()) return
        gray.current = picture
        for (const item of current.current.lines) dropUrl(item.url)
        setLines([])
        current.current.lines = []
        dropUrl(pictureRef.current)
        pictureRef.current = makeUrl(bytes, mime)
        setPictureUrl(pictureRef.current)
        setSize({ width: picture.width, height: picture.height })
        setLoaded(true)

        const saved = await window.pianoLearner.scans.lines(scanId)
        if (stale()) return
        const boxes = saved.ok ? (saved.pages[pageIndex] ?? []) : []
        if (boxes.length > 0) {
          const items = await readSaved(boxes, picture, pageIndex)
          if (stale()) return
          if (items) {
            setLines(items)
            current.current.lines = items
            setMessage(countWords(pageIndex, items.length))
            return
          }
        }
        await findAndSave(pageIndex, boxes.length > 0 ? `${PAGE_CHANGED} ` : '', stale)
      } catch (error) {
        console.error('The page could not be split into lines:', error)
        if (!stale()) setMessage(LINES_NOT_FOUND)
      } finally {
        if (!stale()) setBusy(false)
      }
    })()
    return () => {
      cancelled = true
    }
    // The helpers only use refs and stable setters, so a page opens once per scan and page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanId, pageCount, pageIndex])

  // The saved lines, when each saved picture is what its box cuts from the picture now. Otherwise null.
  const readSaved = async (boxes: Rect[], picture: Gray, index: number): Promise<LineItem[] | null> => {
    if (!boxesFit(boxes, picture.width, picture.height)) return null
    const items: LineItem[] = []
    for (const [i, box] of boxes.entries()) {
      const reply = await window.pianoLearner.scans.lineImage(scanId, index, i)
      if (!reply.ok) return discard(items)
      const savedGray = toGray(await loadRgba(reply.data, 'image/png'))
      if (!sameCut(picture, box, savedGray)) return discard(items)
      items.push({ box, data: reply.data, url: makeUrl(reply.data, 'image/png') })
    }
    return items
  }
  const discard = (items: LineItem[]): null => {
    for (const item of items) dropUrl(item.url)
    return null
  }

  // Runs one change while the buttons wait.
  const change = async (work: (stale: () => boolean) => Promise<void>): Promise<void> => {
    if (busy || !loaded) return
    const index = pageIndex
    const stale = (): boolean => !alive.current || index !== pageIndex
    setBusy(true)
    try {
      await work(stale)
    } catch (error) {
      console.error('The lines could not be changed:', error)
      if (alive.current) setMessage(error instanceof Error && error.message === LINES_NOT_FOUND ? LINES_NOT_FOUND : LINES_NOT_SAVED)
    } finally {
      if (alive.current) setBusy(false)
    }
  }

  const boxes = (): Rect[] => current.current.lines.map((item) => item.box)

  const moveLineEdge = (i: number, edge: Edge, direction: -1 | 1): Promise<void> =>
    change(async (stale) => {
      const result = moveEdge(boxes(), i, edge, direction, size.height)
      if (!result.boxes) {
        setMessage(
          result.tooSmall !== null
            ? `Line ${result.tooSmall + 1} cannot get any smaller.`
            : `Line ${i + 1} cannot move any further that way.`
        )
        return
      }
      if (await commit(result.boxes, pageIndex, stale)) {
        setNote('')
        const way = direction === 1 ? 'down' : 'up'
        if (result.shared) {
          const upper = edge === 'top' ? i : i + 1
          setMessage(`Moved the edge between line ${upper} and line ${upper + 1} ${way}.`)
        } else {
          setMessage(`Moved the ${edge} edge of line ${i + 1} of page ${pageIndex + 1}.`)
        }
      }
    })

  const removeLine = (i: number): Promise<void> =>
    change(async (stale) => {
      if (await commit(removeBox(boxes(), i), pageIndex, stale)) {
        setNote('')
        setMessage(`Removed line ${i + 1} of page ${pageIndex + 1}.`)
      }
    })

  const addLine = (): Promise<void> =>
    change(async (stale) => {
      const next = addBox(boxes(), size.width, size.height)
      if (!next) {
        setMessage(
          boxes().length >= MAX_LINES_PER_PAGE
            ? `A page can have at most ${MAX_LINES_PER_PAGE} lines.`
            : 'There is no room left on this page for another line.'
        )
        return
      }
      if (await commit(next, pageIndex, stale)) {
        setNote('')
        setMessage(`Added a line to page ${pageIndex + 1}. Move its edges to fit.`)
      }
    })

  const findAgain = (): Promise<void> =>
    change(async (stale) => {
      setMessage(`Finding the lines on page ${pageIndex + 1}…`)
      await findAndSave(pageIndex, '', stale)
    })

  const goTo = (index: number): void => {
    if (busy || index < 0 || index >= pageCount) return
    setBusy(true)
    setLoaded(false)
    setNote('')
    setMessage(`Opening page ${index + 1}…`)
    setPageIndex(index)
  }

  const number = pageIndex + 1
  const atMax = lines.length >= MAX_LINES_PER_PAGE

  const soft = `button button-secondary ${page.soft}`

  return (
    <main className={page.page}>
      <ScreenTitle id="lines-title">Find the lines</ScreenTitle>
      <ScreenTools>
        <a href={`#/scan/${scanId}`} className={soft}>
          Back to pages
        </a>
        {pageCount > 0 ? (
          <a href={`#/scan/${scanId}/read`} className="button">
            Next: read the music
          </a>
        ) : null}
      </ScreenTools>
      <FlowSteps flow="scan" current="lines" empty={loaded && pageCount === 0} />
      <p className={page.status} role="status">
        {message}
      </p>
      {pageCount > 0 ? <p className={`${flow.note} ${styles.explain}`}>A line is one row of music, both hands together. Each press moves an edge.</p> : null}
      <section className={page.group} aria-labelledby="lines-title">
        {pageCount === 0 ? (
          <div className={flow.body}>
            <p className={flow.empty}>There are no pages to find lines on.</p>
          </div>
        ) : (
          <>
            <div className={page.row}>
              <h2 className={page.rowTitle}>
                Page {number} of {pageCount}
              </h2>
              <div className={flow.controls}>
                <button
                  type="button"
                  className={soft}
                  aria-disabled={busy || pageIndex === 0}
                  onClick={() => goTo(pageIndex - 1)}
                >
                  Previous page
                </button>
                <button
                  type="button"
                  className={soft}
                  aria-disabled={busy || pageIndex >= pageCount - 1}
                  onClick={() => goTo(pageIndex + 1)}
                >
                  Next page
                </button>
              </div>
            </div>
            <div className={`${page.row} ${page.stack}`}>
              {pictureUrl && loaded ? (
                <div className={styles.stage}>
                  <img className={`${flow.picture} ${styles.picture}`} src={pictureUrl} alt={`Page ${number}`} />
                  {lines.map((item, i) => (
                    <div
                      key={item.url}
                      className={styles.box}
                      data-testid="line-box"
                      style={{
                        left: `${(item.box.x / size.width) * 100}%`,
                        top: `${(item.box.y / size.height) * 100}%`,
                        width: `${(item.box.width / size.width) * 100}%`,
                        height: `${(item.box.height / size.height) * 100}%`
                      }}
                    >
                      <span className={styles.label}>{i + 1}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className={styles.waiting}>Opening the page…</div>
              )}
              <div className={flow.controls}>
                <button
                  type="button"
                  className={soft}
                  aria-disabled={busy || !loaded || atMax}
                  onClick={() => void addLine()}
                >
                  Add a line
                </button>
                <button
                  type="button"
                  className={soft}
                  aria-disabled={busy || !loaded}
                  onClick={() => void findAgain()}
                >
                  Find the lines again
                </button>
              </div>
              {note ? <p className={flow.note}>{note}</p> : null}
              {loaded && lines.length === 0 && !busy ? <p className={flow.note}>{NO_LINES}</p> : null}
            </div>
            <ol className={styles.list}>
              {lines.map((item, i) => {
                const where = `line ${i + 1}, page ${number}`
                const edgeButton = (edge: Edge, direction: -1 | 1, words: string) => (
                  <button
                    type="button"
                    className={soft}
                    aria-disabled={busy}
                    aria-label={`${words}, ${where}`}
                    onClick={() => void moveLineEdge(i, edge, direction)}
                  >
                    {words}
                  </button>
                )
                return (
                  <li key={item.url} className={`${page.row} ${page.stack}`}>
                    <h3 className={page.rowTitle}>Line {i + 1}</h3>
                    <img
                      className={`${flow.picture} ${styles.linePicture}`}
                      src={item.url}
                      alt={`Line ${i + 1} of page ${number}`}
                    />
                    <div className={flow.controls}>
                      {edgeButton('top', -1, 'Move top edge up')}
                      {edgeButton('top', 1, 'Move top edge down')}
                      {edgeButton('bottom', -1, 'Move bottom edge up')}
                      {edgeButton('bottom', 1, 'Move bottom edge down')}
                      <button
                        type="button"
                        className={soft}
                        aria-disabled={busy}
                        aria-label={`Remove line, ${where}`}
                        onClick={() => void removeLine(i)}
                      >
                        Remove line
                      </button>
                    </div>
                  </li>
                )
              })}
            </ol>
          </>
        )}
      </section>
    </main>
  )
}
