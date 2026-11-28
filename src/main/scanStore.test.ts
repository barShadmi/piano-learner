import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MAX_SCAN_PAGES, type ScanPage } from '../shared/scans'
import { createScan, listPages, readPage, removePage, savePages, scanExists } from './scanStore'

let root: string
let folder: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'scans-'))
  folder = join(root, 'scans')
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

function page(ext: ScanPage['ext'], ...bytes: number[]): ScanPage {
  return { ext, data: new Uint8Array(bytes) }
}

describe('createScan', () => {
  it('makes a new scan folder named by a random UUID, with no pages yet', async () => {
    const scanId = await createScan(folder)
    expect(scanId).toMatch(UUID)
    expect(statSync(join(folder, scanId)).isDirectory()).toBe(true)
    expect(await listPages(folder, scanId)).toEqual([])
  })

  it('gives every scan its own id', async () => {
    expect(await createScan(folder)).not.toBe(await createScan(folder))
  })
})

describe('savePages', () => {
  it('writes each page as page-001, page-002 and so on, keeping its own type', async () => {
    const scanId = await createScan(folder)
    const result = await savePages(folder, scanId, [page('png', 1), page('jpeg', 2), page('webp', 3)])
    expect(result).toEqual({ ok: true, pageCount: 3 })
    expect(await listPages(folder, scanId)).toEqual(['page-001.png', 'page-002.jpeg', 'page-003.webp'])
  })

  it('adds pages after the ones already there, so the order the files were chosen in is kept', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1)])
    const result = await savePages(folder, scanId, [page('jpg', 2), page('png', 3)])
    expect(result).toEqual({ ok: true, pageCount: 3 })
    expect(await listPages(folder, scanId)).toEqual(['page-001.png', 'page-002.jpg', 'page-003.png'])
    expect(await readPage(folder, scanId, 1)).toEqual({ ext: 'jpg', data: new Uint8Array([2]) })
  })

  it('leaves only page files behind, with no temporary file', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1), page('png', 2)])
    expect(readdirSync(join(folder, scanId))).toEqual(['page-001.png', 'page-002.png'])
  })

  it('refuses a scan id that is not a UUID, and writes nothing outside the scans folder', async () => {
    mkdirSync(folder, { recursive: true })
    const result = await savePages(folder, '../escape', [page('png', 1)])
    expect(result.ok).toBe(false)
    expect(readdirSync(root)).toEqual(['scans'])
    expect(readdirSync(folder)).toEqual([])
  })

  it('refuses a scan that was never created, and makes no folder for it', async () => {
    const unknown = '6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6'
    mkdirSync(folder, { recursive: true })
    const result = await savePages(folder, unknown, [page('png', 1)])
    expect(result).toEqual({ ok: false, error: 'This scan could not be found.' })
    expect(readdirSync(folder)).toEqual([])
  })

  it('refuses a page whose type is not a picture, and writes nothing', async () => {
    const scanId = await createScan(folder)
    const bad = { ext: 'pdf', data: new Uint8Array([1]) } as unknown as ScanPage
    const result = await savePages(folder, scanId, [page('png', 1), bad])
    expect(result.ok).toBe(false)
    expect(await listPages(folder, scanId)).toEqual([])
  })

  it('refuses to go over 40 pages in one scan, and keeps the pages already saved', async () => {
    const scanId = await createScan(folder)
    const full = Array.from({ length: MAX_SCAN_PAGES }, () => page('png', 1))
    expect(await savePages(folder, scanId, full)).toEqual({ ok: true, pageCount: MAX_SCAN_PAGES })

    const result = await savePages(folder, scanId, [page('png', 2)])
    expect(result).toEqual({ ok: false, error: 'This scan would have more than 40 pages. Scan it in parts.' })
    expect(await listPages(folder, scanId)).toHaveLength(MAX_SCAN_PAGES)
  })

  it('gives "The pages could not be saved." when a page cannot be written, and rolls back this call', async () => {
    const scanId = await createScan(folder)
    // A folder with the name of the second page makes the rename of that page fail.
    mkdirSync(join(folder, scanId, 'page-002.png'))
    const result = await savePages(folder, scanId, [page('png', 1), page('png', 2)])
    expect(result).toEqual({ ok: false, error: 'The pages could not be saved.' })
    expect(readdirSync(join(folder, scanId))).toEqual(['page-002.png'])
  })
})

describe('listPages and readPage', () => {
  it('lists nothing for a scan id that is not a UUID', async () => {
    expect(await listPages(folder, '../x')).toEqual([])
  })

  it('reads one page back by its index, with its type and bytes', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 7, 8), page('webp', 9)])
    expect(await readPage(folder, scanId, 0)).toEqual({ ext: 'png', data: new Uint8Array([7, 8]) })
    expect(await readPage(folder, scanId, 1)).toEqual({ ext: 'webp', data: new Uint8Array([9]) })
  })

  it('gives nothing for an index that is out of range, or a scan id that is not a UUID', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1)])
    expect(await readPage(folder, scanId, 1)).toBeUndefined()
    expect(await readPage(folder, scanId, -1)).toBeUndefined()
    expect(await readPage(folder, '../x', 0)).toBeUndefined()
  })
})

describe('removePage', () => {
  it('removes one page and renumbers the pages after it', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1), page('jpg', 2), page('webp', 3)])

    const result = await removePage(folder, scanId, 1)
    expect(result).toEqual({ ok: true, pageCount: 2 })
    expect(await listPages(folder, scanId)).toEqual(['page-001.png', 'page-002.webp'])
    expect(await readPage(folder, scanId, 1)).toEqual({ ext: 'webp', data: new Uint8Array([3]) })
  })

  it('removes the first page and renumbers the rest from 1', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1), page('png', 2)])
    expect(await removePage(folder, scanId, 0)).toEqual({ ok: true, pageCount: 1 })
    expect(await readPage(folder, scanId, 0)).toEqual({ ext: 'png', data: new Uint8Array([2]) })
    expect(await listPages(folder, scanId)).toEqual(['page-001.png'])
  })

  it('refuses an index that is not a page, and removes nothing', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1)])
    expect(await removePage(folder, scanId, 1)).toEqual({ ok: false, error: 'That page could not be found.' })
    expect(await removePage(folder, scanId, -1)).toEqual({ ok: false, error: 'That page could not be found.' })
    expect(await listPages(folder, scanId)).toEqual(['page-001.png'])
  })

  it('refuses a scan id that is not a UUID', async () => {
    writeFileSync(join(root, 'keep.png'), 'x')
    expect((await removePage(folder, '../..', 0)).ok).toBe(false)
    expect(readdirSync(root)).toContain('keep.png')
  })
})

describe('scanExists', () => {
  it('is true only for a created scan with a UUID id', async () => {
    const scanId = await createScan(folder)
    expect(await scanExists(folder, scanId)).toBe(true)
    expect(await scanExists(folder, '6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6')).toBe(false)
    expect(await scanExists(folder, '..')).toBe(false)
  })
})

describe('numbering after a gap', () => {
  it('numbers a new page after the highest page number, so a saved page is never overwritten', async () => {
    const scanId = await createScan(folder)
    const dir = join(folder, scanId)
    writeFileSync(join(dir, 'page-001.png'), Buffer.from([1]))
    writeFileSync(join(dir, 'page-003.png'), Buffer.from([3]))

    const result = await savePages(folder, scanId, [page('png', 4)])
    expect(result).toEqual({ ok: true, pageCount: 3 })
    expect(readdirSync(dir)).toEqual(['page-001.png', 'page-003.png', 'page-004.png'])
    expect(readFileSync(join(dir, 'page-003.png'))).toEqual(Buffer.from([3]))
  })

  it('renumbers the pages after a removal so the numbers have no gap', async () => {
    const scanId = await createScan(folder)
    const dir = join(folder, scanId)
    writeFileSync(join(dir, 'page-001.png'), Buffer.from([1]))
    writeFileSync(join(dir, 'page-003.png'), Buffer.from([3]))
    writeFileSync(join(dir, 'page-005.jpg'), Buffer.from([5]))

    expect(await removePage(folder, scanId, 0)).toEqual({ ok: true, pageCount: 2 })
    expect(readdirSync(dir)).toEqual(['page-001.png', 'page-002.jpg'])
    expect(readFileSync(join(dir, 'page-001.png'))).toEqual(Buffer.from([3]))
    expect(readFileSync(join(dir, 'page-002.jpg'))).toEqual(Buffer.from([5]))
  })
})

describe('one request at a time per scan', () => {
  it('runs two saves started together one after the other, so both pages are kept', async () => {
    const scanId = await createScan(folder)
    const [first, second] = await Promise.all([
      savePages(folder, scanId, [page('png', 1)]),
      savePages(folder, scanId, [page('png', 2)])
    ])
    expect(first).toEqual({ ok: true, pageCount: 1 })
    expect(second).toEqual({ ok: true, pageCount: 2 })
    expect(await readPage(folder, scanId, 0)).toEqual({ ext: 'png', data: new Uint8Array([1]) })
    expect(await readPage(folder, scanId, 1)).toEqual({ ext: 'png', data: new Uint8Array([2]) })
  })

  it('runs a remove that starts during a save after the save, so it removes a page that is there', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1)])
    const [saved, removed] = await Promise.all([
      savePages(folder, scanId, [page('png', 2), page('png', 3)]),
      removePage(folder, scanId, 0)
    ])
    expect(saved).toEqual({ ok: true, pageCount: 3 })
    expect(removed).toEqual({ ok: true, pageCount: 2 })
    expect(await readPage(folder, scanId, 0)).toEqual({ ext: 'png', data: new Uint8Array([2]) })
    expect(await readPage(folder, scanId, 1)).toEqual({ ext: 'png', data: new Uint8Array([3]) })
  })
})
