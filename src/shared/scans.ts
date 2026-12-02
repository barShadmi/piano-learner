// Shared between the main process and the screens: the rules for a scan (sheet music photos and PDFs).
// The renderer never gives a file path. The main process opens the dialog, reads the files and makes
// every path from a random UUID.
import type { ReadProblem } from './scanChecks'
import type { Draft } from './review'
import { checkLineReading, type LineReading } from './scanResult'
import type { SongSummary } from './songs'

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
export const PDF_NOT_OPENED = 'This PDF could not be opened.'
// A photo that is damaged (it cannot be drawn) is refused instead of being saved as a page.
export const PHOTO_NOT_READ = `${FILE_NOT_READ} Try another photo.`
export const SCAN_NOT_STARTED = 'The scan could not be started.'
export const CLEAN_NOT_SAVED = 'The cleaned page could not be saved.'
export const LINES_NOT_SAVED = 'The lines could not be saved.'
export const LINE_NOT_FOUND = 'That line could not be found.'

/** A cleaned page is a PNG and may be at most this many bytes (30 MB). */
export const MAX_CLEAN_BYTES = 30 * 1024 * 1024

/** A page can have at most this many lines of music. */
export const MAX_LINES_PER_PAGE = 12
export const TOO_MANY_LINES = `A page can have at most ${MAX_LINES_PER_PAGE} lines.`

/** A line picture is a PNG and may be at most this many bytes (30 MB). */
export const MAX_LINE_BYTES = 30 * 1024 * 1024

/** A line box's sides and position may be at most this many pixels. */
export const MAX_PICTURE_SIDE = 20000

/** A line on a page: its box in pixels on the page picture used (x and y from the top left). */
export interface LineBox {
  x: number
  y: number
  width: number
  height: number
}

/** A line sent by the screen to be saved: its box and its cut picture (a PNG). */
export interface LineToSave extends LineBox {
  data: Uint8Array
}

/** The reply that gives the boxes of every page's lines, in page order (pages[0] is page 1). */
export type LinesListReply = { ok: true; pages: LineBox[][] } | { ok: false; error: string }

/** The reply that gives one line picture (a PNG). */
export type LineImageReply = { ok: true; data: Uint8Array } | { ok: false; error: string }

/** The result of saving the lines of one page. */
export type LinesReply = { ok: true } | { ok: false; error: string }

// ---------- the review screen: saving the draft and the song made from it ----------

export const REVIEW_NOT_SAVED = 'The review could not be saved.'
export const REVIEW_NOT_FOUND = 'There is no saved review for this scan yet.'
export const SONG_NOT_SAVED = 'The song could not be saved.'
/** The saved draft file may be at most this big (5 MB). */
export const MAX_REVIEW_BYTES = 5 * 1024 * 1024
/** A draft has at most this many lines. */
export const MAX_REVIEW_LINES = 1000
/** A title or composer is at most this many characters. */
export const MAX_SONG_TEXT = 200
/** The title and file name of a reviewed song when Bar leaves the title empty. */
export const DEFAULT_SCAN_TITLE = 'Scanned sheet'

// ---------- unfinished scans: scans in the scans folder that have no saved song yet ----------

export const SCAN_NOT_REMOVED = 'The scan could not be removed.'

/** The furthest step a scan has reached: pages saved, lines found, music read, or the notes checked. */
export type ScanStep = 'pages' | 'lines' | 'read' | 'check'

/** One scan that was started and not saved as a song. `createdAt` is in ms; `title` is only known from a saved review. */
export interface UnfinishedScan {
  id: string
  title?: string
  createdAt: number
  pageCount: number
  step: ScanStep
  /** Only when a read stopped half way: how many lines are read, and how many there are. */
  linesRead?: number
  linesTotal?: number
  /** Only there (true) for a scan read from a video. It has no pages. */
  video?: true
}

/** The result of removing a whole scan. */
export type ScanRemoveReply = { ok: true } | { ok: false; error: string }

/** The result of saving the review draft of a scan. */
export type ReviewSaveReply = { ok: true } | { ok: false; error: string }
/** The saved draft of a scan, or null when none was saved (or the file was broken). */
/** `video` is only there (true) when the draft was read from a video, so there is no sheet picture. */
export type ReviewReadReply = { ok: true; draft: Draft | null; video?: true } | { ok: false; error: string }
/** The result of saving the reviewed song to the library. */
export type SaveReviewedReply = { ok: true; song: SongSummary } | { ok: false; error: string }

export type CheckedSaveReview = { ok: true; scanId: string; draft: unknown } | { ok: false; error: string }
export type CheckedSaveReviewed =
  | { ok: true; scanId: string; title: string; composer?: string }
  | { ok: false; error: string }

// Checks the request to save a draft: a scan id and something to check later (the store checks the draft).
export function checkSaveReview(input: unknown): CheckedSaveReview {
  if (typeof input !== 'object' || input === null) return { ok: false, error: REVIEW_NOT_SAVED }
  const { scanId, draft } = input as { scanId?: unknown; draft?: unknown }
  if (!isScanId(scanId)) return { ok: false, error: SCAN_NOT_FOUND }
  return { ok: true, scanId, draft }
}

// Checks the request to save the reviewed song: a scan id, a title (may be blank) and an optional composer.
// Nothing else is taken from the request, so it can never carry a path.
export function checkSaveReviewed(input: unknown): CheckedSaveReviewed {
  if (typeof input !== 'object' || input === null) return { ok: false, error: BAD_REQUEST }
  const { scanId, title, composer } = input as { scanId?: unknown; title?: unknown; composer?: unknown }
  if (!isScanId(scanId)) return { ok: false, error: SCAN_NOT_FOUND }
  if (typeof title !== 'string' || title.length > MAX_SONG_TEXT) return { ok: false, error: BAD_REQUEST }
  if (composer !== undefined && (typeof composer !== 'string' || composer.length > MAX_SONG_TEXT)) {
    return { ok: false, error: BAD_REQUEST }
  }
  const trimmed = typeof composer === 'string' ? composer.trim() : ''
  return { ok: true, scanId, title: title.trim(), ...(trimmed ? { composer: trimmed } : {}) }
}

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

// True when the bytes start with the PNG signature. The size is checked by the caller.
function startsAsPng(data: Uint8Array): boolean {
  return data.length >= PNG_SIGNATURE.length && PNG_SIGNATURE.every((byte, i) => data[i] === byte)
}

/** True when the bytes are a PNG (they start with the PNG signature) and fit in MAX_CLEAN_BYTES. */
export function isCleanPng(data: unknown): data is Uint8Array {
  return data instanceof Uint8Array && data.length <= MAX_CLEAN_BYTES && startsAsPng(data)
}

/** True when the bytes are a PNG (they start with the PNG signature) and fit in MAX_LINE_BYTES. */
export function isLinePng(data: unknown): data is Uint8Array {
  return data instanceof Uint8Array && data.length <= MAX_LINE_BYTES && startsAsPng(data)
}

/** True when the value is a line box: whole numbers, x and y from 0, width and height from 1, each at most MAX_PICTURE_SIDE. */
export function isLineBox(value: unknown): value is LineBox {
  if (typeof value !== 'object' || value === null) return false
  const { x, y, width, height } = value as Record<string, unknown>
  const whole = (n: unknown, min: number): boolean =>
    typeof n === 'number' && Number.isInteger(n) && n >= min && n <= MAX_PICTURE_SIDE
  return whole(x, 0) && whole(y, 0) && whole(width, 1) && whole(height, 1)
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

export type CheckedScanRef = { ok: true; scanId: string } | { ok: false; error: string }
export type CheckedSaveLines =
  | { ok: true; scanId: string; pageIndex: number; lines: LineToSave[] }
  | { ok: false; error: string }
export type CheckedLineRef =
  | { ok: true; scanId: string; pageIndex: number; lineIndex: number }
  | { ok: false; error: string }

// Checks a request about one scan (its lines list): a scan id.
export function checkScanRef(input: unknown): CheckedScanRef {
  if (typeof input !== 'object' || input === null) return { ok: false, error: SCAN_NOT_FOUND }
  const { scanId } = input as { scanId?: unknown }
  if (!isScanId(scanId)) return { ok: false, error: SCAN_NOT_FOUND }
  return { ok: true, scanId }
}

// Checks the request from the screen to save the lines of one page: a scan id, a page index from 0 (checked as
// for a page), at most MAX_LINES_PER_PAGE lines in order, each with a box and a PNG picture of at most MAX_LINE_BYTES.
export function checkSaveLines(input: unknown): CheckedSaveLines {
  if (typeof input !== 'object' || input === null) return { ok: false, error: LINES_NOT_SAVED }
  const { scanId, pageIndex, lines } = input as { scanId?: unknown; pageIndex?: unknown; lines?: unknown }
  const page = checkPageRef({ scanId, index: pageIndex })
  if (!page.ok) return page
  if (!Array.isArray(lines)) return { ok: false, error: LINES_NOT_SAVED }
  if (lines.length > MAX_LINES_PER_PAGE) return { ok: false, error: TOO_MANY_LINES }
  const checked: LineToSave[] = []
  for (const line of lines) {
    if (typeof line !== 'object' || line === null) return { ok: false, error: LINES_NOT_SAVED }
    const { data } = line as { data?: unknown }
    if (!isLineBox(line) || !isLinePng(data)) return { ok: false, error: LINES_NOT_SAVED }
    checked.push({ x: line.x, y: line.y, width: line.width, height: line.height, data })
  }
  return { ok: true, scanId: page.scanId, pageIndex: page.index, lines: checked }
}

// Checks the request for one line picture: a scan id, a page index from 0, and a line index from 0 below
// MAX_LINES_PER_PAGE.
export function checkLineRef(input: unknown): CheckedLineRef {
  if (typeof input !== 'object' || input === null) return { ok: false, error: LINE_NOT_FOUND }
  const { scanId, pageIndex, lineIndex } = input as { scanId?: unknown; pageIndex?: unknown; lineIndex?: unknown }
  const page = checkPageRef({ scanId, index: pageIndex })
  if (!page.ok) return page
  if (typeof lineIndex !== 'number' || !Number.isInteger(lineIndex) || lineIndex < 0 || lineIndex >= MAX_LINES_PER_PAGE) {
    return { ok: false, error: LINE_NOT_FOUND }
  }
  return { ok: true, scanId: page.scanId, pageIndex: page.index, lineIndex }
}

// ---------- reading the music with Claude (the scanner) ----------

/** How long a failure reason may be (it is kept short on purpose). */
export const MAX_SCAN_ERROR = 200
/** At most this many problems are kept for a line, each at most MAX_SCAN_ERROR characters. */
export const MAX_SCAN_PROBLEMS = 20

export const READING_ALREADY_RUNNING = 'Reading is already going on. Stop it first, or wait until it is done.'
export const READING_NOTHING_TO_DO = 'There is nothing left to read.'
export const READING_NO_LINES = 'There are no lines to read yet. Find the lines on the pages first.'
export const BAD_REQUEST = 'That request could not be understood.'
export const READING_NOT_STARTED = 'Reading could not be started.'

/** What the app's own check found in a line: bars that do not add up, odd notes, and swapped hands. */
export interface ProblemCounts {
  bars: number
  unusual: number
  swapped: boolean
}

/** Counts the problems: a bar counts once (per staff and measure) however many voices are wrong. */
export function countProblems(problems: ReadProblem[]): ProblemCounts {
  const bars = new Set<string>()
  let unusual = 0
  let swapped = false
  // A wrong tie reports both of its notes; it counts once, as one unusual note.
  const ties = new Set<string>()
  for (const p of problems) {
    if (p.kind === 'bar-sum' || p.kind === 'gap' || p.kind === 'overlap') bars.add(`${p.staff}:${p.measureIndex}`)
    else if (p.kind === 'hand-range') unusual++
    else if (p.kind === 'tie') ties.add(`${p.staff}:${p.measureIndex}:${p.voice ?? 0}:${p.message}`)
    else swapped = true
  }
  return { bars: bars.size, unusual: unusual + ties.size, swapped }
}

/** One line's answer in scan-result.json. Page and line are numbered from 1, like the picture names. */
export interface ScanLineResult {
  page: number
  line: number
  status: 'ok' | 'failed'
  reading?: LineReading
  error?: string
  attempts: number
  /** What the app's own check still found wrong in the reading, in plain words (ok lines only). */
  problems?: string[]
  /** The same problems as numbers, for the Read screen. */
  problemCounts?: ProblemCounts
  /** SHA-256 of the line picture that was read, so a changed line is read again. */
  picture?: string
}

/** The file scan-result.json of a scan. */
export interface ScanResultFile {
  version: 1
  model: string
  startedAt: string
  lines: ScanLineResult[]
}

/** Why a run ended. */
export type ScanEndReason = 'done' | 'stopped' | 'limit' | 'not-signed-in' | 'error'

/** What the main process tells the window while Claude reads. Page and line are numbered from 1. */
export type ScanProgress =
  | { type: 'line'; scanId: string; page: number; line: number; position: number; total: number }
  | {
      type: 'result'
      scanId: string
      page: number
      line: number
      status: 'ok' | 'failed'
      unsure: number
      /** How many bars still do not add up. */
      problems: number
      /** Notes that look unusual for their hand. */
      unusual: number
      /** The clefs look swapped. */
      swapped: boolean
      error?: string
    }
  | { type: 'end'; scanId: string; reason: ScanEndReason; message: string }

/** What the check of Claude Code says (the same shape as the main process's ClaudeCheck). */
export interface ScannerCheckReply {
  status: 'ready' | 'not-installed' | 'not-signed-in' | 'limit' | 'unknown'
  /** Plain words for Bar. */
  text: string
  /** Where Claude Code was found. Never anything about the account. */
  path?: string
}

export type ScannerStartReply = { ok: true; total: number; toRead: number } | { ok: false; error: string }
export type ScannerStopReply = { ok: true }
/** The line being read right now (page and line from 1, and "line 3 of 24"). */
export interface ScanCurrent {
  page: number
  line: number
  position: number
  total: number
}

/** What was read so far (null before the first reading), and whether this scan is being read right now. */
export type ScannerResultReply =
  | { ok: true; result: ScanResultFile | null; running: boolean; current?: ScanCurrent }
  | { ok: false; error: string }

export type CheckedScannerStart =
  | { ok: true; scanId: string; redo: boolean }
  | { ok: false; error: string }

// Checks the request to start reading: a scan id, and `redo` (only the failed lines again) when it is given.
export function checkScannerStart(input: unknown): CheckedScannerStart {
  const ref = checkScanRef(input)
  if (!ref.ok) return ref
  const { redo } = input as { redo?: unknown }
  if (redo !== undefined && typeof redo !== 'boolean') return { ok: false, error: BAD_REQUEST }
  return { ok: true, scanId: ref.scanId, redo: redo === true }
}

/** How many notes of a reading Claude was not sure about. */
export function countUnsure(reading: LineReading): number {
  let count = 0
  for (const staff of reading.staves) {
    for (const measure of staff.measures) {
      for (const voice of measure.voices) {
        for (const item of voice.items) if (item.unsure !== undefined) count++
      }
    }
  }
  return count
}

export function readingText(position: number, total: number): string {
  return `Reading line ${position} of ${total}`
}

export type LineState =
  | { kind: 'waiting' }
  | { kind: 'reading' }
  | { kind: 'ok'; unsure: number; problems?: number; unusual?: number; swapped?: boolean }
  | { kind: 'failed'; error: string }

/** The state of one line in words (never colour alone). */
export function lineStatusText(state: LineState): string {
  if (state.kind === 'waiting') return 'Waiting'
  if (state.kind === 'reading') return 'Reading'
  if (state.kind === 'failed') return `Failed: ${state.error}`
  const parts = ['Done']
  if (state.unsure > 0) parts.push(`Notes to check: ${state.unsure}`)
  const problems = state.problems ?? 0
  if (problems > 0) parts.push(`${problems} ${problems === 1 ? 'bar' : 'bars'} may not add up`)
  const unusual = state.unusual ?? 0
  if (unusual > 0) parts.push(unusual === 1 ? '1 note looks unusual' : `${unusual} notes look unusual`)
  if (state.swapped === true) parts.push('The hands may be swapped')
  return parts.join('. ')
}

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 100000

const goodProblems = (value: unknown): value is string[] =>
  Array.isArray(value) &&
  value.length <= MAX_SCAN_PROBLEMS &&
  value.every((v) => typeof v === 'string' && v.length <= MAX_SCAN_ERROR)

const goodCounts = (value: unknown): value is ProblemCounts => {
  if (typeof value !== 'object' || value === null) return false
  const c = value as Record<string, unknown>
  const count = (n: unknown): boolean => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 100000
  return count(c.bars) && count(c.unusual) && typeof c.swapped === 'boolean'
}

// Reads scan-result.json after it was parsed. An entry that does not look right is dropped (so that line is
// simply read again). Gives undefined when the file is not a result file at all.
export function parseScanResult(value: unknown): ScanResultFile | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const file = value as Record<string, unknown>
  if (file.version !== 1 || typeof file.model !== 'string' || typeof file.startedAt !== 'string') return undefined
  if (!Array.isArray(file.lines)) return undefined
  const lines: ScanLineResult[] = []
  for (const entry of file.lines) {
    if (typeof entry !== 'object' || entry === null) continue
    const e = entry as Record<string, unknown>
    if (!isCount(e.page) || !isCount(e.line) || !isCount(e.attempts)) continue
    const picture = typeof e.picture === 'string' ? { picture: e.picture } : {}
    if (e.status === 'ok') {
      const checked = checkLineReading(e.reading)
      if (checked.ok) {
        const problems = {
          ...(goodProblems(e.problems) ? { problems: e.problems } : {}),
          ...(goodCounts(e.problemCounts) ? { problemCounts: e.problemCounts } : {})
        }
        lines.push({
          page: e.page,
          line: e.line,
          status: 'ok',
          reading: checked.reading,
          attempts: e.attempts,
          ...problems,
          ...picture
        })
      }
    } else if (e.status === 'failed' && typeof e.error === 'string') {
      lines.push({
        page: e.page,
        line: e.line,
        status: 'failed',
        error: e.error.slice(0, MAX_SCAN_ERROR),
        attempts: e.attempts,
        ...picture
      })
    }
  }
  return { version: 1, model: file.model.slice(0, 40), startedAt: file.startedAt.slice(0, 40), lines }
}
