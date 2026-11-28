// Keeps the pages of each scan in the user data folder: one folder per scan, named by a random UUID,
// holding page-001.png, page-002.jpg and so on. Only the main process uses this. Every folder name is
// made here, and a scan id is checked as a UUID before any path is made from it.
import { randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  CLEAN_NOT_SAVED,
  MAX_SCAN_PAGES,
  PAGE_KIND_NOT_SAVED,
  PAGE_NOT_FOUND,
  PAGE_NOT_REMOVED,
  PAGES_NOT_SAVED,
  SCAN_NOT_FOUND,
  TOO_MANY_PAGES,
  isCleanPng,
  isPageExtension,
  isScanId,
  type CleanReply,
  type PageExtension,
  type ScanPage,
  type ScanPagesReply
} from '../shared/scans'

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
