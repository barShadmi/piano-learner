// Shared between the main process and the screens: the rules for a scan (sheet music photos and PDFs).
// The renderer never gives a file path. The main process opens the dialog, reads the files and makes
// every path from a random UUID.

/** One scan holds at most this many pages. */
export const MAX_SCAN_PAGES = 40

/** A file chosen for a scan may be at most this many bytes (50 MB). */
export const MAX_SCAN_FILE_BYTES = 50 * 1024 * 1024

/** The file types a scan takes, lower case and without the dot. */
export const SCAN_FILE_EXTENSIONS: readonly string[] = ['pdf', 'jpg', 'jpeg', 'png', 'webp']

/** The picture types a page can be saved as. A photo keeps its own type; a PDF page is drawn as png. */
export const PAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp'] as const
export type PageExtension = (typeof PAGE_EXTENSIONS)[number]

export type ScanKind = 'pdf' | 'image'

/** A file the main process read for a scan. A PDF is turned into page pictures by the screen. */
export interface ScanFile {
  name: string
  kind: ScanKind
  ext: string
  data: Uint8Array
}

/** One page picture, sent by the screen to be saved in order. */
export interface ScanPage {
  ext: PageExtension
  data: Uint8Array
}

// The plain reasons Bar sees. The store and the IPC both answer with these.
export const SCAN_NOT_FOUND = 'This scan could not be found.'
export const PAGE_NOT_FOUND = 'That page could not be found.'
export const PAGES_NOT_SAVED = 'The pages could not be saved.'
export const PAGE_NOT_REMOVED = 'The page could not be removed.'
export const TOO_MANY_PAGES = `This scan would have more than ${MAX_SCAN_PAGES} pages. Scan it in parts.`
export const PDF_TOO_MANY_PAGES = `That PDF has more than ${MAX_SCAN_PAGES} pages. Scan it in parts.`
export const PAGE_KIND_NOT_SAVED = 'That kind of page cannot be saved.'
export const FILE_TOO_BIG = 'That file is too big.'
export const FILE_NOT_SCANNABLE = 'That kind of file cannot be scanned.'
export const FILE_NOT_READ = 'That file could not be read.'
export const SCAN_NOT_STARTED = 'The scan could not be started.'
export const CLEAN_NOT_SAVED = 'The cleaned page could not be saved.'

/** A cleaned page is a PNG and may be at most this many bytes (30 MB). */
export const MAX_CLEAN_BYTES = 30 * 1024 * 1024

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

/** A scan id is a lower-case random UUID, the only kind of name a scan folder ever has. */
const SCAN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export function isScanId(value: unknown): value is string {
  return typeof value === 'string' && SCAN_ID.test(value)
}

export function isPageExtension(value: unknown): value is PageExtension {
  return typeof value === 'string' && (PAGE_EXTENSIONS as readonly string[]).includes(value)
}

/** The kind of a file by its name, or undefined when a scan cannot take it. */
export function scanFileType(name: string): { kind: ScanKind; ext: string } | undefined {
  const dot = name.lastIndexOf('.')
  if (dot < 0) return undefined
  const ext = name.slice(dot + 1).toLowerCase()
  if (!SCAN_FILE_EXTENSIONS.includes(ext)) return undefined
  return { kind: ext === 'pdf' ? 'pdf' : 'image', ext }
}

export type ScanChooseReply =
  | { ok: true; scanId: string; files: ScanFile[] }
  | { ok: false; error: string }
  | { ok: false; cancelled: true }

/** The page count of the scan after a save or a removal. */
export type ScanPagesReply = { ok: true; pageCount: number } | { ok: false; error: string }

export type ScanPageReply = { ok: true; ext: PageExtension; data: Uint8Array } | { ok: false; error: string }

/** What is stored for a page: its cleaned copy (a PNG), or the choice to use the original. */
export type CleanPageReply =
  | { ok: true; ext: 'png'; data: Uint8Array }
  | { ok: true; choice: 'original' }
  | { ok: false; error: string }

/** The result of saving or removing one cleaned copy. */
export type CleanReply = { ok: true } | { ok: false; error: string }

export type CheckedSavePages = { ok: true; scanId: string; pages: ScanPage[] } | { ok: false; error: string }
export type CheckedPageRef = { ok: true; scanId: string; index: number } | { ok: false; error: string }
export type CheckedSaveClean =
  | { ok: true; scanId: string; index: number; data: Uint8Array }
  | { ok: false; error: string }

/** True when the bytes are a PNG (they start with the PNG signature) and fit in MAX_CLEAN_BYTES. */
export function isCleanPng(data: unknown): data is Uint8Array {
  if (!(data instanceof Uint8Array) || data.length > MAX_CLEAN_BYTES) return false
  return data.length >= PNG_SIGNATURE.length && PNG_SIGNATURE.every((byte, i) => data[i] === byte)
}

// Checks the request from the screen to save pages. Anything odd is refused before the store is called.
export function checkSavePages(input: unknown): CheckedSavePages {
  if (typeof input !== 'object' || input === null) return { ok: false, error: PAGES_NOT_SAVED }
  const { scanId, pages } = input as { scanId?: unknown; pages?: unknown }
  if (!isScanId(scanId)) return { ok: false, error: SCAN_NOT_FOUND }
  if (!Array.isArray(pages) || pages.length === 0 || pages.length > MAX_SCAN_PAGES) {
    return { ok: false, error: PAGES_NOT_SAVED }
  }
  const checked: ScanPage[] = []
  for (const page of pages) {
    if (typeof page !== 'object' || page === null) return { ok: false, error: PAGES_NOT_SAVED }
    const { ext, data } = page as { ext?: unknown; data?: unknown }
    if (!isPageExtension(ext) || !(data instanceof Uint8Array)) {
      return { ok: false, error: PAGE_KIND_NOT_SAVED }
    }
    checked.push({ ext, data })
  }
  return { ok: true, scanId, pages: checked }
}

// Checks the request for one page (remove or read): a scan id and a whole-number index from 0.
export function checkPageRef(input: unknown): CheckedPageRef {
  if (typeof input !== 'object' || input === null) return { ok: false, error: PAGE_NOT_FOUND }
  const { scanId, index } = input as { scanId?: unknown; index?: unknown }
  if (!isScanId(scanId)) return { ok: false, error: SCAN_NOT_FOUND }
  if (typeof index !== 'number' || !Number.isInteger(index) || index < 0) {
    return { ok: false, error: PAGE_NOT_FOUND }
  }
  return { ok: true, scanId, index }
}

// Checks the request from the screen to save the cleaned copy of one page: a scan id, a page index
// from 0 (checked as for remove and read), and PNG bytes no bigger than MAX_CLEAN_BYTES.
export function checkSaveClean(input: unknown): CheckedSaveClean {
  if (typeof input !== 'object' || input === null) return { ok: false, error: CLEAN_NOT_SAVED }
  const { data } = input as { data?: unknown }
  const ref = checkPageRef(input)
  if (!ref.ok) return ref
  if (!isCleanPng(data)) return { ok: false, error: CLEAN_NOT_SAVED }
  return { ok: true, scanId: ref.scanId, index: ref.index, data }
}
