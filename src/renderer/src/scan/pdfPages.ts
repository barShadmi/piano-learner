/// <reference types="vite/client" />
// Draws the pages of a PDF as PNG pictures, in the screen. pdf.js and its worker are bundled with the
// app (the worker through Vite's ?url), so nothing is fetched from the network.
import * as pdfjs from 'pdfjs-dist'
import type { PDFPageProxy, PageViewport } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { MAX_SCAN_PAGES, PDF_NOT_OPENED, PDF_TOO_MANY_PAGES } from '../../../shared/scans'

/** Every PDF page is drawn this many pixels wide (scaled to fit), so every page has the same width. */
export const PDF_PAGE_WIDTH = 1800

export { PDF_NOT_OPENED }

export type PdfPagesResult = { ok: true; pages: Uint8Array[] } | { ok: false; error: string }

/** Draws one page at the given size and gives back the PNG bytes. */
export type PageRenderer = (page: PDFPageProxy, viewport: PageViewport) => Promise<Uint8Array>

export interface PdfPagesOptions {
  /** Called before each page is drawn: page number from 1, and the page count. */
  onProgress?: (page: number, total: number) => void
  /** Only the tests give this. The default draws on a canvas. */
  render?: PageRenderer
}

// The real drawing: a canvas the size of the page, saved as PNG.
const renderOnCanvas: PageRenderer = async (page, viewport) => {
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(viewport.width)
  canvas.height = Math.round(viewport.height)
  try {
    await page.render({ canvas, viewport }).promise
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('The page could not be saved as a picture.')
    return new Uint8Array(await blob.arrayBuffer())
  } finally {
    // Give the canvas memory back at once: a page this size is several megabytes.
    canvas.width = 0
    canvas.height = 0
  }
}

// pdf.js ships the decoders for scanned pictures (JBIG2, JPEG 2000), the standard fonts and the character
// maps as plain files. The build copies them next to the app (see electron.vite.config.ts), and they are
// read from there, never from the network. A browser window only: Node (the unit tests) finds them itself.
function dataFolder(name: string): string {
  return new URL(`./pdfjs/${name}/`, document.baseURI).href
}

// How long to wait for one picture to be decoded before the page counts as broken.
const IMAGE_WAIT_MS = 30_000

// When pdf.js cannot decode a picture on a page it only logs "Unable to decode image" and draws the page
// without it. For a scanned score that is a blank page with no error, so look at every picture the page
// uses: one that came back empty means the page cannot be trusted.
async function allPicturesDecoded(page: PDFPageProxy): Promise<boolean> {
  const list = await page.getOperatorList()
  const ids = new Set<string>()
  list.fnArray.forEach((fn, i) => {
    if (
      fn === pdfjs.OPS.paintImageXObject ||
      fn === pdfjs.OPS.paintImageXObjectRepeat ||
      fn === pdfjs.OPS.paintImageMaskXObject
    ) {
      const id: unknown = list.argsArray[i]?.[0]
      if (typeof id === 'string') ids.add(id)
    }
  })
  for (const id of ids) {
    const store = id.startsWith('g_') ? page.commonObjs : page.objs
    const picture = await new Promise<unknown>((resolve) => {
      const timer = setTimeout(() => resolve(null), IMAGE_WAIT_MS)
      store.get(id, (data: unknown) => {
        clearTimeout(timer)
        resolve(data)
      })
    })
    if (picture === null || picture === undefined) return false
  }
  return true
}

const SAFE_PDF_OPTIONS = { isEvalSupported: false, enableXfa: false }

// Turns a PDF into one PNG per page, in page order. A broken or password-protected PDF, or a page that
// cannot be drawn, gives "This PDF could not be opened."; a PDF over 40 pages is refused before any page is drawn.
export async function pdfToPngPages(data: Uint8Array, options: PdfPagesOptions = {}): Promise<PdfPagesResult> {
  const render = options.render ?? renderOnCanvas
  // Only a browser window gets the bundled worker. Without Worker (the unit tests run in Node) pdf.js
  // finds its own worker file.
  if (typeof Worker !== 'undefined') pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
  // pdf.js takes over the bytes it is given, so it gets a copy.
  const task = pdfjs.getDocument({
    data: data.slice(),
    // A PDF can carry scripts and forms; neither is wanted for reading music. (pdf.js 6 has no eval switch any
    // more, so isEvalSupported is not in its types; it is still passed so an older pdf.js would obey it.)
    ...SAFE_PDF_OPTIONS,
    ...(typeof Worker !== 'undefined'
      ? {
          wasmUrl: dataFolder('wasm'),
          standardFontDataUrl: dataFolder('standard_fonts'),
          cMapUrl: dataFolder('cmaps'),
          cMapPacked: true
        }
      : {})
  })
  try {
    const doc = await task.promise
    if (doc.numPages > MAX_SCAN_PAGES) return { ok: false, error: PDF_TOO_MANY_PAGES }
    const pages: Uint8Array[] = []
    for (let number = 1; number <= doc.numPages; number++) {
      options.onProgress?.(number, doc.numPages)
      const page = await doc.getPage(number)
      const width = page.getViewport({ scale: 1 }).width
      const viewport = page.getViewport({ scale: PDF_PAGE_WIDTH / width })
      if (!(await allPicturesDecoded(page))) throw new Error(`A picture on page ${number} could not be decoded.`)
      pages.push(await render(page, viewport))
      page.cleanup()
    }
    return { ok: true, pages }
  } catch (error) {
    console.error('The PDF could not be read:', error)
    return { ok: false, error: PDF_NOT_OPENED }
  } finally {
    await task.destroy().catch(() => undefined)
  }
}
