// Keeps the pages of each scan in the user data folder: one folder per scan, named by a random UUID,
// holding page-001.png, page-002.jpg and so on. Only the main process uses this. Every folder name is
// made here, and a scan id is checked as a UUID before any path is made from it.
import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  CLEAN_NOT_SAVED,
  LINES_NOT_SAVED,
  LINE_NOT_FOUND,
  MAX_LINES_PER_PAGE,
  MAX_REVIEW_BYTES,
  MAX_REVIEW_LINES,
  MAX_SCAN_PAGES,
  PAGE_KIND_NOT_SAVED,
  PAGE_NOT_FOUND,
  PAGE_NOT_REMOVED,
  PAGES_NOT_SAVED,
  DEFAULT_SCAN_TITLE,
  REVIEW_NOT_SAVED,
  SCAN_NOT_FOUND,
  SCAN_NOT_REMOVED,
  TOO_MANY_LINES,
  TOO_MANY_PAGES,
  isCleanPng,
  isLineBox,
  isLinePng,
  isPageExtension,
  isScanId,
  parseScanResult,
  type CleanReply,
  type LineBox,
  type LineImageReply,
  type LineToSave,
  type LinesListReply,
  type LinesReply,
  type PageExtension,
  type ReviewReadReply,
  type ReviewSaveReply,
  type ScanPage,
  type ScanPagesReply,
  type ScanRemoveReply,
  type ScanStep,
  type UnfinishedScan
} from '../shared/scans'
import { DEFAULT_VIDEO_TITLE, MAX_VIDEO_SOURCE_TEXT, checkVideoSource, type VideoSource } from '../shared/video'
import type { Draft, LineSpan } from '../shared/review'
import { draftFromSong } from '../shared/review'
import { validateSong, type Song } from '../shared/song'

// A page file is page-<number>.<type>, numbered from 001 in page order.
const PAGE_NAME = /^page-(\d{3})\.(png|jpg|jpeg|webp)$/

// The file name of the page with this number (1 is the first page).
function pageFileName(number: number, ext: PageExtension): string {
  return `page-${String(number).padStart(3, '0')}.${ext}`
}

// The cleaned copy of the page with this number is always a PNG named clean-<number>.png, next to the page.
function cleanFileName(number: number): string {
  return `clean-${String(number).padStart(3, '0')}.png`
}

// The marker "Bar chose the original for this page" is an empty file original-<number>, next to the page.
function originalMarkerName(number: number): string {
  return `original-${String(number).padStart(3, '0')}`
}

function parsePageName(name: string): { number: number; ext: PageExtension } | undefined {
  const match = PAGE_NAME.exec(name)
  if (!match || !isPageExtension(match[2])) return undefined
  return { number: Number(match[1]), ext: match[2] }
}

// Requests for one scan run one after another. Two saves (or a save and a remove) for the same scan
// would otherwise share the temporary names and count the pages at the same time.
const queues = new Map<string, Promise<unknown>>()

function inOrder<T>(scanId: string, task: () => Promise<T>): Promise<T> {
  const previous = queues.get(scanId) ?? Promise.resolve()
  const next = previous.catch(() => undefined).then(task)
  queues.set(scanId, next)
  // Forget the queue once its last request is done, so the map does not grow.
  const forget = (): void => {
    if (queues.get(scanId) === next) queues.delete(scanId)
  }
  next.then(forget, forget)
  return next
}

// True when the scan folder exists. A scan id that is not a UUID is never looked for.
export async function scanExists(folder: string, scanId: string): Promise<boolean> {
  if (!isScanId(scanId)) return false
  try {
    return (await stat(join(folder, scanId))).isDirectory()
  } catch {
    return false
  }
}

// Makes a new, empty scan and gives back its id.
export async function createScan(folder: string): Promise<string> {
  const scanId = randomUUID()
  await mkdir(join(folder, scanId), { recursive: true })
  return scanId
}

// The page file names of a scan, in page order. Anything else in the folder is ignored.
export async function listPages(folder: string, scanId: string): Promise<string[]> {
  if (!isScanId(scanId)) return []
  let entries
  try {
    entries = await readdir(join(folder, scanId), { withFileTypes: true })
  } catch {
    return []
  }
  return entries
    .filter((entry) => entry.isFile() && parsePageName(entry.name) !== undefined)
    .map((entry) => entry.name)
    .sort((a, b) => (parsePageName(a)?.number ?? 0) - (parsePageName(b)?.number ?? 0))
}

// Adds pages after the ones already in the scan, numbered after the highest page number there is.
// Each page is written to a temporary name and then renamed. If one page fails, the pages written by
// this call are removed again, so a save is all or nothing.
export function savePages(folder: string, scanId: string, pages: ScanPage[]): Promise<ScanPagesReply> {
  if (!isScanId(scanId)) return Promise.resolve({ ok: false, error: SCAN_NOT_FOUND })
  return inOrder(scanId, () => savePagesNow(folder, scanId, pages))
}

async function savePagesNow(folder: string, scanId: string, pages: ScanPage[]): Promise<ScanPagesReply> {
  if (!(await scanExists(folder, scanId))) return { ok: false, error: SCAN_NOT_FOUND }
  if (pages.some((page) => !isPageExtension(page.ext))) return { ok: false, error: PAGE_KIND_NOT_SAVED }
  const existing = await listPages(folder, scanId)
  const pageCount = existing.length + pages.length
  if (pageCount > MAX_SCAN_PAGES) return { ok: false, error: TOO_MANY_PAGES }
  const highest = existing.reduce((max, name) => Math.max(max, parsePageName(name)?.number ?? 0), 0)

  const dir = join(folder, scanId)
  const written: string[] = []
  try {
    for (const [i, page] of pages.entries()) {
      const target = join(dir, pageFileName(highest + i + 1, page.ext))
      const temp = target + '.tmp'
      try {
        await writeFile(temp, page.data)
        await rename(temp, target)
      } catch (error) {
        await rm(temp, { force: true }).catch(() => undefined)
        throw error
      }
      written.push(target)
      // A cleaned copy left under this number belongs to nothing now, so a new page never picks it up.
      await rm(join(dir, cleanFileName(highest + i + 1)), { force: true })
      await rm(join(dir, originalMarkerName(highest + i + 1)), { force: true })
    }
  } catch (error) {
    console.error('The pages could not be saved:', error)
    for (const file of written) await rm(file, { force: true }).catch(() => undefined)
    return { ok: false, error: PAGES_NOT_SAVED }
  }
  // The pages changed, so the lines found on them no longer match.
  await removeAllLines(dir)
  return { ok: true, pageCount }
}

// Removes one page (by its index from 0) and renumbers the pages left, so the numbers run 1, 2, 3 with no gap.
export function removePage(folder: string, scanId: string, index: number): Promise<ScanPagesReply> {
  if (!isScanId(scanId)) return Promise.resolve({ ok: false, error: SCAN_NOT_FOUND })
  return inOrder(scanId, () => removePageNow(folder, scanId, index))
}

async function removePageNow(folder: string, scanId: string, index: number): Promise<ScanPagesReply> {
  if (!(await scanExists(folder, scanId))) return { ok: false, error: SCAN_NOT_FOUND }
  const names = await listPages(folder, scanId)
  if (!Number.isInteger(index) || index < 0 || index >= names.length) {
    return { ok: false, error: PAGE_NOT_FOUND }
  }
  const dir = join(folder, scanId)
  try {
    const removed = parsePageName(names[index])
    if (!removed) throw new Error(`Not a page file: ${names[index]}`)
    await rm(join(dir, names[index]))
    await rm(join(dir, cleanFileName(removed.number)), { force: true })
    await rm(join(dir, originalMarkerName(removed.number)), { force: true })
    // The pages left, in order. Each one moves to its place 1, 2, 3... going up, so a page only ever
    // moves into a number that is already free (the removed one, or one that was just moved away).
    // Its cleaned copy, if it has one, moves with it.
    const left = names.filter((_, i) => i !== index)
    for (const [position, name] of left.entries()) {
      const parsed = parsePageName(name)
      if (!parsed) throw new Error(`Not a page file: ${name}`)
      const target = pageFileName(position + 1, parsed.ext)
      if (target !== name) await rename(join(dir, name), join(dir, target))
      await moveCleanIfThere(dir, parsed.number, position + 1)
      await moveIfThere(dir, originalMarkerName(parsed.number), originalMarkerName(position + 1))
    }
  } catch (error) {
    console.error('The page could not be removed:', error)
    return { ok: false, error: PAGE_NOT_REMOVED }
  }
  // The pages changed, so the lines found on them no longer match.
  await removeAllLines(dir)
  return { ok: true, pageCount: names.length - 1 }
}

// The type and bytes of one page by its index from 0. Undefined when there is no such page.
export function readPage(folder: string, scanId: string, index: number): Promise<ScanPage | undefined> {
  if (!isScanId(scanId)) return Promise.resolve(undefined)
  return inOrder(scanId, () => readPageNow(folder, scanId, index))
}

async function readPageNow(folder: string, scanId: string, index: number): Promise<ScanPage | undefined> {
  const names = await listPages(folder, scanId)
  if (!Number.isInteger(index) || index < 0 || index >= names.length) return undefined
  const ext = parsePageName(names[index])?.ext
  if (!ext) return undefined
  try {
    const bytes = await readFile(join(folder, scanId, names[index]))
    return { ext, data: new Uint8Array(bytes) }
  } catch {
    return undefined
  }
}

// Moves the cleaned copy of the page numbered `from` to the number `to`, when that page has one.
async function moveCleanIfThere(dir: string, from: number, to: number): Promise<void> {
  if (from === to) return
  await moveIfThere(dir, cleanFileName(from), cleanFileName(to))
}

// Renames a file in the scan folder, when it is there.
async function moveIfThere(dir: string, from: string, to: string): Promise<void> {
  if (from === to) return
  try {
    await rename(join(dir, from), join(dir, to))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}

// The number of the page at this index from 0, or undefined when there is no such page.
function pageNumberAt(names: string[], index: number): number | undefined {
  if (!Number.isInteger(index) || index < 0 || index >= names.length) return undefined
  return parsePageName(names[index])?.number
}

// Saves the cleaned copy (a PNG) of the page at this index from 0. It is written next to the page as
// clean-<number>.png, replacing any earlier cleaned copy. The original page is not changed.
export function saveClean(folder: string, scanId: string, index: number, data: Uint8Array): Promise<CleanReply> {
  if (!isScanId(scanId)) return Promise.resolve({ ok: false, error: SCAN_NOT_FOUND })
  return inOrder(scanId, () => saveCleanNow(folder, scanId, index, data))
}

async function saveCleanNow(folder: string, scanId: string, index: number, data: Uint8Array): Promise<CleanReply> {
  if (!(await scanExists(folder, scanId))) return { ok: false, error: SCAN_NOT_FOUND }
  const number = pageNumberAt(await listPages(folder, scanId), index)
  if (number === undefined) return { ok: false, error: PAGE_NOT_FOUND }
  if (!isCleanPng(data)) return { ok: false, error: CLEAN_NOT_SAVED }

  const target = join(folder, scanId, cleanFileName(number))
  const temp = target + '.tmp'
  try {
    await writeFile(temp, data)
    await rename(temp, target)
  } catch (error) {
    await rm(temp, { force: true }).catch(() => undefined)
    console.error('The cleaned page could not be saved:', error)
    return { ok: false, error: CLEAN_NOT_SAVED }
  }
  // A cleaned copy is the choice now, so the "use the original" marker goes.
  await rm(join(folder, scanId, originalMarkerName(number)), { force: true }).catch(() => undefined)
  return { ok: true }
}

// The bytes of the cleaned copy of the page at this index from 0. Undefined when the page has none.
export function readClean(folder: string, scanId: string, index: number): Promise<Uint8Array | undefined> {
  if (!isScanId(scanId)) return Promise.resolve(undefined)
  return inOrder(scanId, () => readCleanNow(folder, scanId, index))
}

async function readCleanNow(folder: string, scanId: string, index: number): Promise<Uint8Array | undefined> {
  const number = pageNumberAt(await listPages(folder, scanId), index)
  if (number === undefined) return undefined
  try {
    return new Uint8Array(await readFile(join(folder, scanId, cleanFileName(number))))
  } catch {
    return undefined
  }
}

// What is stored for the page at this index from 0: its cleaned copy, or the choice to use the original,
// or undefined when nothing is stored (the page has not been cleaned yet).
export function readCleanChoice(
  folder: string,
  scanId: string,
  index: number
): Promise<{ choice: 'cleaned'; data: Uint8Array } | { choice: 'original' } | undefined> {
  if (!isScanId(scanId)) return Promise.resolve(undefined)
  return inOrder(scanId, async () => {
    const data = await readCleanNow(folder, scanId, index)
    if (data) return { choice: 'cleaned' as const, data }
    const number = pageNumberAt(await listPages(folder, scanId), index)
    if (number === undefined) return undefined
    try {
      await stat(join(folder, scanId, originalMarkerName(number)))
      return { choice: 'original' as const }
    } catch {
      return undefined
    }
  })
}

// Removes the cleaned copy of the page at this index from 0, so the original is used again, and remembers
// that choice (an empty marker file, written to a temporary name and renamed). Fine when there is no copy.
export function removeClean(folder: string, scanId: string, index: number): Promise<CleanReply> {
  if (!isScanId(scanId)) return Promise.resolve({ ok: false, error: SCAN_NOT_FOUND })
  return inOrder(scanId, () => removeCleanNow(folder, scanId, index))
}

async function removeCleanNow(folder: string, scanId: string, index: number): Promise<CleanReply> {
  if (!(await scanExists(folder, scanId))) return { ok: false, error: SCAN_NOT_FOUND }
  const number = pageNumberAt(await listPages(folder, scanId), index)
  if (number === undefined) return { ok: false, error: PAGE_NOT_FOUND }
  try {
    const dir = join(folder, scanId)
    await rm(join(dir, cleanFileName(number)), { force: true })
    const marker = join(dir, originalMarkerName(number))
    await writeFile(marker + '.tmp', '')
    await rename(marker + '.tmp', marker)
  } catch (error) {
    console.error('The cleaned page could not be removed:', error)
    return { ok: false, error: PAGE_NOT_REMOVED }
  }
  return { ok: true }
}

// (The boxes are in the coordinates of the picture as the screen loaded it, at most 2400 px wide, not of the
// full-size original file.)
// The lines of the pages are kept in lines.json (the boxes of each page, in page order), and each cut picture
// is line-PPP-LL.png, where PPP is the page number and LL the line number, both from 1. Adding or removing
// pages deletes all of them, because the boxes no longer match the pages.
const LINES_FILE = 'lines.json'
const LINE_PICTURE = /^line-\d{3}-\d{2}\.png$/

// The file name of the picture of one line (line index from 0) of the page with this number (from 1).
function linePictureName(pageNumber: number, lineIndex: number): string {
  return `${linePicturePrefix(pageNumber)}${String(lineIndex + 1).padStart(2, '0')}.png`
}

// The start of every line picture name of one page.
function linePicturePrefix(pageNumber: number): string {
  return `line-${String(pageNumber).padStart(3, '0')}-`
}

// Writes the bytes to a temporary name and renames it over the target, so a reader never sees half a file.
async function writeFileAtomic(target: string, data: Uint8Array | string): Promise<void> {
  const temp = target + '.tmp'
  try {
    await writeFile(temp, data)
    await rename(temp, target)
  } catch (error) {
    await rm(temp, { force: true }).catch(() => undefined)
    throw error
  }
}

// The boxes of every page's lines, in page order. A missing or unreadable lines.json means no lines.
// A page whose list has any invalid box gives no lines at all, so the line numbers never shift.
async function readLinePages(dir: string): Promise<LineBox[][]> {
  try {
    const parsed = JSON.parse(await readFile(join(dir, LINES_FILE), 'utf8')) as { pages?: unknown }
    if (!Array.isArray(parsed.pages)) return []
    return parsed.pages.map((boxes: unknown) =>
      Array.isArray(boxes) && boxes.every(isLineBox) ? (boxes as LineBox[]) : []
    )
  } catch {
    return []
  }
}

// Removes the cut pictures of one page, including any left over from a save that failed.
async function removeLinePictures(dir: string, pageNumber: number): Promise<void> {
  const prefix = linePicturePrefix(pageNumber)
  for (const name of await readdir(dir)) {
    if (name.startsWith(prefix)) await rm(join(dir, name), { force: true })
  }
}

// Deletes every line picture and lines.json in a scan folder. Called after the pages change, which must not fail
// because of it, so a failure is only logged.
async function removeAllLines(dir: string): Promise<void> {
  try {
    for (const name of await readdir(dir)) {
      if (name === LINES_FILE || LINE_PICTURE.test(name)) await rm(join(dir, name), { force: true })
    }
  } catch (error) {
    console.error('The lines could not be cleared:', error)
  }
}

// Saves the lines of the page at this index from 0: each picture as line-PPP-LL.png, and the boxes in lines.json.
// The page's old pictures are replaced. If the save fails, this page's pictures and boxes are removed, so no
// picture is shown with the wrong box.
export function saveLines(folder: string, scanId: string, pageIndex: number, lines: LineToSave[]): Promise<LinesReply> {
  if (!isScanId(scanId)) return Promise.resolve({ ok: false, error: SCAN_NOT_FOUND })
  return inOrder<LinesReply>(scanId, () => saveLinesNow(folder, scanId, pageIndex, lines))
}

async function saveLinesNow(folder: string, scanId: string, pageIndex: number, lines: LineToSave[]): Promise<LinesReply> {
  if (!(await scanExists(folder, scanId))) return { ok: false, error: SCAN_NOT_FOUND }
  const number = pageNumberAt(await listPages(folder, scanId), pageIndex)
  if (number === undefined) return { ok: false, error: PAGE_NOT_FOUND }
  if (lines.length > MAX_LINES_PER_PAGE) return { ok: false, error: TOO_MANY_LINES }
  if (!lines.every((line) => isLinePng(line.data))) return { ok: false, error: LINES_NOT_SAVED }

  const dir = join(folder, scanId)
  const pages = await readLinePages(dir)
  while (pages.length <= pageIndex) pages.push([])
  pages[pageIndex] = lines.map(({ x, y, width, height }) => ({ x, y, width, height }))
  try {
    await removeLinePictures(dir, number)
    for (const [i, line] of lines.entries()) {
      await writeFileAtomic(join(dir, linePictureName(number, i)), line.data)
    }
    await writeFileAtomic(join(dir, LINES_FILE), JSON.stringify({ pages }))
  } catch (error) {
    console.error('The lines could not be saved:', error)
    await removeLinePictures(dir, number).catch(() => undefined)
    pages[pageIndex] = []
    await writeFileAtomic(join(dir, LINES_FILE), JSON.stringify({ pages })).catch(() => undefined)
    return { ok: false, error: LINES_NOT_SAVED }
  }
  return { ok: true }
}

// Deletes every line picture and lines.json of the scan, so the page has no lines. A scan that is not there is refused.
export function clearLines(folder: string, scanId: string): Promise<LinesReply> {
  if (!isScanId(scanId)) return Promise.resolve({ ok: false, error: SCAN_NOT_FOUND })
  return inOrder<LinesReply>(scanId, async () => {
    if (!(await scanExists(folder, scanId))) return { ok: false, error: SCAN_NOT_FOUND }
    const dir = join(folder, scanId)
    try {
      for (const name of await readdir(dir)) {
        if (name === LINES_FILE || LINE_PICTURE.test(name)) await rm(join(dir, name), { force: true })
      }
    } catch (error) {
      console.error('The lines could not be cleared:', error)
      return { ok: false, error: LINES_NOT_SAVED }
    }
    return { ok: true }
  })
}

// The boxes of every page's lines, in page order. A scan that is not there is refused.
export function readLines(folder: string, scanId: string): Promise<LinesListReply> {
  if (!isScanId(scanId)) return Promise.resolve({ ok: false, error: SCAN_NOT_FOUND })
  return inOrder<LinesListReply>(scanId, async () => {
    if (!(await scanExists(folder, scanId))) return { ok: false, error: SCAN_NOT_FOUND }
    return { ok: true, pages: await readLinePages(join(folder, scanId)) }
  })
}

// The cut picture of one line (line index from 0) of the page at this index from 0. Only a line that
// lines.json lists is given.
export function readLineImage(folder: string, scanId: string, pageIndex: number, lineIndex: number): Promise<LineImageReply> {
  if (!isScanId(scanId)) return Promise.resolve({ ok: false, error: SCAN_NOT_FOUND })
  return inOrder<LineImageReply>(scanId, () => readLineImageNow(folder, scanId, pageIndex, lineIndex))
}

async function readLineImageNow(folder: string, scanId: string, pageIndex: number, lineIndex: number): Promise<LineImageReply> {
  if (!(await scanExists(folder, scanId))) return { ok: false, error: SCAN_NOT_FOUND }
  const number = pageNumberAt(await listPages(folder, scanId), pageIndex)
  if (number === undefined) return { ok: false, error: PAGE_NOT_FOUND }
  const dir = join(folder, scanId)
  const boxes = (await readLinePages(dir))[pageIndex] ?? []
  if (!Number.isInteger(lineIndex) || lineIndex < 0 || lineIndex >= boxes.length) {
    return { ok: false, error: LINE_NOT_FOUND }
  }
  try {
    return { ok: true, data: new Uint8Array(await readFile(join(dir, linePictureName(number, lineIndex)))) }
  } catch {
    return { ok: false, error: LINE_NOT_FOUND }
  }
}

// The review draft: the song Claude read, its line spans and the next note id, kept in review-draft.json
// in the scan folder. It is saved on every change, so leaving the review screen loses nothing.
const REVIEW_FILE = 'review-draft.json'

const isWhole = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0
const isBeat = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

function isLineSpan(value: unknown): value is LineSpan {
  if (typeof value !== 'object' || value === null) return false
  const span = value as Record<string, unknown>
  return (
    isWhole(span.page) &&
    isWhole(span.line) &&
    isBeat(span.startBeat) &&
    isBeat(span.endBeat) &&
    isWhole(span.firstMeasure) &&
    isWhole(span.lastMeasure)
  )
}

type Plain = Record<string, unknown>

// Copies only the named fields (and drops the ones that are undefined).
function pick(from: object, keys: string[]): Plain {
  const out: Plain = {}
  for (const key of keys) {
    const value = (from as Plain)[key]
    if (value !== undefined) out[key] = value
  }
  return out
}

// A copy of the song with only the fields the song format has, so nothing unknown is ever saved.
function onlyKnownFields(song: Song): Song {
  return {
    ...pick(song, ['formatVersion', 'id', 'title', 'composer', 'keyFifths', 'level', 'groupId']),
    measures: song.measures.map((m) => ({
      ...pick(m, ['index', 'start']),
      timeSignature: pick(m.timeSignature, ['beats', 'beatUnit'])
    })),
    tempos: song.tempos.map((t) => pick(t, ['start', 'bpm'])),
    notes: song.notes.map((n) =>
      pick(n, ['id', 'pitch', 'start', 'duration', 'hand', 'finger', 'fingerSource', 'velocity', 'confidence', 'spelling'])
    ),
    source: pick(song.source, ['kind', 'fileName', 'url'])
  } as unknown as Song
}

// A draft is only trusted after its song passes validateSong and its lines are whole line spans. The next id is
// worked out from the notes (and a saved nextId can only raise it), so a new note never reuses an id.
export function checkReviewDraft(value: unknown): Draft | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const { song, lines, nextId } = value as { song?: unknown; lines?: unknown; nextId?: unknown }
  if (!Array.isArray(lines) || lines.length > MAX_REVIEW_LINES || !lines.every(isLineSpan)) return undefined
  const checked = validateSong(song)
  if (!checked.ok) return undefined
  const bars = checked.song.measures.length
  // Every span must sit inside the song and run forwards, so the screen never asks for a bar that is not there.
  if (!lines.every((l) => l.firstMeasure <= l.lastMeasure && l.lastMeasure < bars && l.endBeat > l.startBeat)) {
    return undefined
  }
  // Only the known fields are kept. draftFromSong works out the next id and stretches the last line to the
  // song's end (a saved draft already has that, so it changes nothing).
  const spans = lines.map(({ page, line, startBeat, endBeat, firstMeasure, lastMeasure }: LineSpan) => ({
    page,
    line,
    startBeat,
    endBeat,
    firstMeasure,
    lastMeasure
  }))
  const draft = draftFromSong(onlyKnownFields(checked.song), spans)
  return isWhole(nextId) ? { ...draft, nextId: Math.max(nextId, draft.nextId) } : draft
}

// Saves the draft of a scan. The draft is checked first and must fit in 5 MB, so a bad draft writes nothing and
// keeps the one saved before. The file is replaced atomically.
export function saveReviewDraft(folder: string, scanId: string, draft: unknown): Promise<ReviewSaveReply> {
  if (!isScanId(scanId)) return Promise.resolve({ ok: false, error: SCAN_NOT_FOUND })
  return inOrder<ReviewSaveReply>(scanId, async () => {
    if (!(await scanExists(folder, scanId))) return { ok: false, error: SCAN_NOT_FOUND }
    // The size is checked on the JSON before anything else looks at the draft.
    let sent: string | undefined
    try {
      sent = JSON.stringify(draft)
    } catch {
      return { ok: false, error: REVIEW_NOT_SAVED }
    }
    if (sent === undefined || Buffer.byteLength(sent, 'utf8') > MAX_REVIEW_BYTES) {
      return { ok: false, error: REVIEW_NOT_SAVED }
    }
    const checked = checkReviewDraft(JSON.parse(sent))
    if (!checked) return { ok: false, error: REVIEW_NOT_SAVED }
    const text = JSON.stringify(checked)
    if (Buffer.byteLength(text, 'utf8') > MAX_REVIEW_BYTES) return { ok: false, error: REVIEW_NOT_SAVED }
    try {
      await writeFileAtomic(join(folder, scanId, REVIEW_FILE), text)
    } catch (error) {
      console.error('The review could not be saved:', error)
      return { ok: false, error: REVIEW_NOT_SAVED }
    }
    return { ok: true }
  })
}

// The saved draft of a scan. A file that is missing, too big, broken or not a valid draft gives no draft (null).
export function readReviewDraft(folder: string, scanId: string): Promise<ReviewReadReply> {
  if (!isScanId(scanId)) return Promise.resolve({ ok: false, error: SCAN_NOT_FOUND })
  return inOrder<ReviewReadReply>(scanId, async () => {
    if (!(await scanExists(folder, scanId))) return { ok: false, error: SCAN_NOT_FOUND }
    const file = join(folder, scanId, REVIEW_FILE)
    try {
      const info = await lstat(file)
      if (!info.isFile() || info.size > MAX_REVIEW_BYTES) return { ok: true, draft: null }
      const draft = checkReviewDraft(JSON.parse(await readFile(file, 'utf8')))
      const video = draft ? (await readVideoSourceNow(join(folder, scanId))) !== undefined : false
      return { ok: true, draft: draft ?? null, ...(video ? { video: true as const } : {}) }
    } catch {
      return { ok: true, draft: null }
    }
  })
}

// A scan read from a video has no pages. A small file video.json, { source }, says so and keeps where the video came from.
const VIDEO_FILE = 'video.json'

async function readVideoSourceNow(dir: string): Promise<VideoSource | undefined> {
  try {
    const info = await lstat(join(dir, VIDEO_FILE))
    if (!info.isFile() || info.size > 4 * MAX_VIDEO_SOURCE_TEXT) return undefined
    return checkVideoSource((JSON.parse(await readFile(join(dir, VIDEO_FILE), 'utf8')) as { source?: unknown }).source)
  } catch {
    return undefined
  }
}

// The source saved in the video marker of a scan, or undefined when the scan is not from a video (or the marker is bad).
export function readVideoSource(folder: string, scanId: string): Promise<VideoSource | undefined> {
  if (!isScanId(scanId)) return Promise.resolve(undefined)
  return inOrder(scanId, () => readVideoSourceNow(join(folder, scanId)))
}

// Marks a scan as read from a video. The source is checked first (text up to 500 characters), so a bad one writes nothing.
export function saveVideoMarker(folder: string, scanId: string, source: unknown): Promise<ReviewSaveReply> {
  if (!isScanId(scanId)) return Promise.resolve({ ok: false, error: SCAN_NOT_FOUND })
  return inOrder<ReviewSaveReply>(scanId, async () => {
    if (!(await scanExists(folder, scanId))) return { ok: false, error: SCAN_NOT_FOUND }
    const checked = checkVideoSource(source)
    if (!checked) return { ok: false, error: REVIEW_NOT_SAVED }
    try {
      await writeFileAtomic(join(folder, scanId, VIDEO_FILE), JSON.stringify({ source: checked }))
    } catch (error) {
      console.error('The video marker could not be saved:', error)
      return { ok: false, error: REVIEW_NOT_SAVED }
    }
    return { ok: true }
  })
}

// ---------- unfinished scans ----------

// An empty file in the scan folder says "a song was saved from this scan", so the scan leaves the unfinished list.
const FINISHED_FILE = 'finished'
const RESULT_FILE = 'scan-result.json'
// A reading or a draft with one of these titles has no real title of its own.
const PLACEHOLDER_TITLES = new Set(['Untitled', DEFAULT_SCAN_TITLE, DEFAULT_VIDEO_TITLE])

async function fileExists(path: string): Promise<boolean> {
  try {
    return (await lstat(path)).isFile()
  } catch {
    return false
  }
}

// How many lines scan-result.json holds a good reading for, or undefined when the file cannot be used.
async function countLinesRead(dir: string): Promise<number | undefined> {
  try {
    const result = parseScanResult(JSON.parse(await readFile(join(dir, RESULT_FILE), 'utf8')))
    return result?.lines.filter((line) => line.status === 'ok').length
  } catch {
    return undefined
  }
}

// The step and title of one scan folder, or undefined when it is finished or holds nothing worth carrying on.
async function describeScan(folder: string, scanId: string): Promise<UnfinishedScan | undefined> {
  const dir = join(folder, scanId)
  if (await fileExists(join(dir, FINISHED_FILE))) return undefined
  const pageCount = (await listPages(folder, scanId)).length
  const video = (await readVideoSourceNow(dir)) !== undefined
  // A video scan has no pages, so it only counts once its draft is saved.
  if (pageCount === 0 && !video) return undefined
  let step: ScanStep = 'pages'
  let title: string | undefined
  let partial: Pick<UnfinishedScan, 'linesRead' | 'linesTotal'> = {}
  const linePages = await readLinePages(dir)
  if (linePages.some((boxes) => boxes.length > 0)) step = 'lines'
  if (await fileExists(join(dir, RESULT_FILE))) {
    step = 'read'
    // A read that stopped half way says how far it got.
    const total = linePages.reduce((sum, boxes) => sum + boxes.length, 0)
    const read = await countLinesRead(dir)
    if (read !== undefined && read < total) partial = { linesRead: read, linesTotal: total }
  }
  const draft = await readReviewDraft(folder, scanId)
  if (video && !(draft.ok && draft.draft)) return undefined
  if (draft.ok && draft.draft) {
    step = 'check'
    const named = draft.draft.song.title.trim()
    if (named && !PLACEHOLDER_TITLES.has(named)) title = named
  }
  let createdAt = Date.now()
  try {
    const info = await stat(dir)
    createdAt = info.birthtimeMs > 0 ? info.birthtimeMs : info.mtimeMs
  } catch {
    // The folder went away while it was looked at: the date stays "now".
  }
  return { id: scanId, ...(title ? { title } : {}), createdAt, pageCount, step, ...(step === 'read' ? partial : {}), ...(video ? { video: true as const } : {}) }
}

// The scans that were started and have no saved song, newest first. Only folders named by a UUID count, and a
// folder with no pages is left out. A folder that cannot be read is left out, never an error.
export async function listUnfinishedScans(folder: string): Promise<UnfinishedScan[]> {
  let entries
  try {
    entries = await readdir(folder, { withFileTypes: true })
  } catch {
    return []
  }
  const found: UnfinishedScan[] = []
  for (const entry of entries) {
    if (!entry.isDirectory() || !isScanId(entry.name)) continue
    const scan = await describeScan(folder, entry.name).catch(() => undefined)
    if (scan) found.push(scan)
  }
  return found.sort((a, b) => b.createdAt - a.createdAt)
}

// Marks a scan as finished (a song was saved from it). Does nothing for an id that is not a UUID or a scan that is not there.
export function markScanFinished(folder: string, scanId: string): Promise<void> {
  if (!isScanId(scanId)) return Promise.resolve()
  return inOrder(scanId, async () => {
    if (!(await scanExists(folder, scanId))) return
    try {
      await writeFileAtomic(join(folder, scanId, FINISHED_FILE), '')
    } catch (error) {
      console.error('The scan could not be marked as finished:', error)
    }
  })
}

// Deletes a whole scan folder. The id is checked as a UUID first, so no path outside the scans folder is ever made.
export function removeScan(folder: string, scanId: string): Promise<ScanRemoveReply> {
  if (!isScanId(scanId)) return Promise.resolve({ ok: false, error: SCAN_NOT_FOUND })
  return inOrder<ScanRemoveReply>(scanId, async () => {
    if (!(await scanExists(folder, scanId))) return { ok: false, error: SCAN_NOT_FOUND }
    try {
      await rm(join(folder, scanId), { recursive: true, force: true })
    } catch (error) {
      console.error('The scan could not be removed:', error)
      return { ok: false, error: SCAN_NOT_REMOVED }
    }
    return { ok: true }
  })
}
