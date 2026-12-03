import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildDraft, type Draft } from '../shared/review'
import type { LineReading } from '../shared/scanResult'
import {
  CLEAN_NOT_SAVED,
  LINES_NOT_SAVED,
  MAX_SCAN_PAGES,
  REVIEW_NOT_SAVED,
  SCAN_NOT_FOUND,
  type LineBox,
  type LineToSave,
  type ScanPage
} from '../shared/scans'
import {
  createScan,
  listPages,
  listUnfinishedScans,
  markScanFinished,
  removeScan,
  clearLines,
  readClean,
  readCleanChoice,
  readLineImage,
  readLines,
  readPage,
  readReviewDraft,
  readVideoSource,
  removeClean,
  removePage,
  saveClean,
  saveLines,
  savePages,
  saveReviewDraft,
  saveVideoMarker,
  scanExists
} from './scanStore'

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

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

// The bytes of a cleaned page: a PNG signature followed by the payload numbers.
function cleanPng(...payload: number[]): Uint8Array {
  return new Uint8Array([...PNG_SIGNATURE, ...payload])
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

describe('saveClean, readClean and removeClean', () => {
  it('writes the cleaned copy of a page as clean-001.png, leaving only page and clean files', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('jpg', 1), page('png', 2)])
    expect(await saveClean(folder, scanId, 1, cleanPng(7))).toEqual({ ok: true })
    expect(readdirSync(join(folder, scanId)).sort()).toEqual(['clean-002.png', 'page-001.jpg', 'page-002.png'])
    expect(await readClean(folder, scanId, 1)).toEqual(cleanPng(7))
  })

  it('does not list the cleaned copies as pages', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1)])
    await saveClean(folder, scanId, 0, cleanPng(1))
    expect(await listPages(folder, scanId)).toEqual(['page-001.png'])
  })

  it('replaces an earlier cleaned copy of the same page', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1)])
    await saveClean(folder, scanId, 0, cleanPng(1))
    await saveClean(folder, scanId, 0, cleanPng(2))
    expect(await readClean(folder, scanId, 0)).toEqual(cleanPng(2))
    expect(readdirSync(join(folder, scanId)).sort()).toEqual(['clean-001.png', 'page-001.png'])
  })

  it('refuses an index that is not a page, and writes nothing', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1)])
    expect(await saveClean(folder, scanId, 1, cleanPng(1))).toEqual({ ok: false, error: 'That page could not be found.' })
    expect(await saveClean(folder, scanId, -1, cleanPng(1))).toEqual({ ok: false, error: 'That page could not be found.' })
    expect(readdirSync(join(folder, scanId))).toEqual(['page-001.png'])
  })

  it('refuses bytes that are not a PNG, and writes nothing', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1)])
    expect(await saveClean(folder, scanId, 0, new Uint8Array([0xff, 0xd8, 1]))).toEqual({
      ok: false,
      error: CLEAN_NOT_SAVED
    })
    expect(readdirSync(join(folder, scanId))).toEqual(['page-001.png'])
  })

  it('refuses a scan id that is not a UUID, and writes nothing outside the scans folder', async () => {
    mkdirSync(folder, { recursive: true })
    expect(await saveClean(folder, '../escape', 0, cleanPng(1))).toEqual({
      ok: false,
      error: 'This scan could not be found.'
    })
    expect(readdirSync(root)).toEqual(['scans'])
    expect(readdirSync(folder)).toEqual([])
  })

  it('gives "The cleaned page could not be saved." when the file cannot be written, and leaves no temporary file', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1)])
    // A folder with the name of the cleaned copy makes the rename fail.
    mkdirSync(join(folder, scanId, 'clean-001.png'))
    expect(await saveClean(folder, scanId, 0, cleanPng(1))).toEqual({ ok: false, error: CLEAN_NOT_SAVED })
    expect(readdirSync(join(folder, scanId)).sort()).toEqual(['clean-001.png', 'page-001.png'])
  })

  it('gives nothing for a page with no cleaned copy, and removes the cleaned copy on request', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1)])
    expect(await readClean(folder, scanId, 0)).toBeUndefined()
    expect(await removeClean(folder, scanId, 0)).toEqual({ ok: true })

    await saveClean(folder, scanId, 0, cleanPng(1))
    expect(await removeClean(folder, scanId, 0)).toEqual({ ok: true })
    expect(await readClean(folder, scanId, 0)).toBeUndefined()
    // The choice "use the original" is kept as a marker file.
    expect(readdirSync(join(folder, scanId)).sort()).toEqual(['original-001', 'page-001.png'])
  })

  it('refuses to remove the cleaned copy of a page that is not there', async () => {
    const scanId = await createScan(folder)
    expect(await removeClean(folder, scanId, 0)).toEqual({ ok: false, error: 'That page could not be found.' })
  })

  it('removes the cleaned copy of a removed page, and renumbers the cleaned copies after it', async () => {
    const scanId = await createScan(folder)
    const dir = join(folder, scanId)
    await savePages(folder, scanId, [page('png', 1), page('png', 2), page('png', 3)])
    await saveClean(folder, scanId, 0, cleanPng(11))
    await saveClean(folder, scanId, 2, cleanPng(33))

    expect(await removePage(folder, scanId, 0)).toEqual({ ok: true, pageCount: 2 })
    expect(readdirSync(dir).sort()).toEqual(['clean-002.png', 'page-001.png', 'page-002.png'])
    expect(await readClean(folder, scanId, 0)).toBeUndefined()
    expect(await readClean(folder, scanId, 1)).toEqual(cleanPng(33))
  })

  it('keeps the cleaned copies with their pages when a page with no cleaned copy is removed', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1), page('png', 2)])
    await saveClean(folder, scanId, 1, cleanPng(22))

    expect(await removePage(folder, scanId, 0)).toEqual({ ok: true, pageCount: 1 })
    expect(readdirSync(join(folder, scanId)).sort()).toEqual(['clean-001.png', 'page-001.png'])
    expect(await readClean(folder, scanId, 0)).toEqual(cleanPng(22))
  })

  it('gives nothing for a scan id that is not a UUID', async () => {
    expect(await readClean(folder, '../x', 0)).toBeUndefined()
  })
})

describe('cleaned copies with two requests at once', () => {
  it('keeps a clean save and a page removal that start together', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1), page('png', 2)])
    const [saved, removed] = await Promise.all([
      saveClean(folder, scanId, 1, cleanPng(22)),
      removePage(folder, scanId, 0)
    ])
    expect(saved).toEqual({ ok: true })
    expect(removed).toEqual({ ok: true, pageCount: 1 })
    expect(await readClean(folder, scanId, 0)).toEqual(cleanPng(22))
  })
})

describe('a new page never picks up a leftover cleaned copy', () => {
  it('deletes a leftover clean-NNN.png for each page number a save writes', async () => {
    const scanId = await createScan(folder)
    const dir = join(folder, scanId)
    await savePages(folder, scanId, [page('png', 1)])
    // A cleaned copy with no page beside it, left behind by an earlier job.
    writeFileSync(join(dir, 'clean-002.png'), cleanPng(9))

    expect(await savePages(folder, scanId, [page('jpg', 2)])).toEqual({ ok: true, pageCount: 2 })
    expect(readdirSync(dir).sort()).toEqual(['page-001.png', 'page-002.jpg'])
    expect(await readClean(folder, scanId, 1)).toBeUndefined()
  })
})

describe('the choice to use the original is kept on disk', () => {
  it('says nothing for a page with no choice, the cleaned bytes for a cleaned page, and original after removeClean', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1)])
    expect(await readCleanChoice(folder, scanId, 0)).toBeUndefined()
    await saveClean(folder, scanId, 0, cleanPng(4))
    expect(await readCleanChoice(folder, scanId, 0)).toEqual({ choice: 'cleaned', data: cleanPng(4) })
    await removeClean(folder, scanId, 0)
    expect(await readCleanChoice(folder, scanId, 0)).toEqual({ choice: 'original' })
    expect(await readClean(folder, scanId, 0)).toBeUndefined()
  })

  it('saving a cleaned copy clears the marker', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1)])
    await removeClean(folder, scanId, 0)
    await saveClean(folder, scanId, 0, cleanPng(5))
    expect(readdirSync(join(folder, scanId)).sort()).toEqual(['clean-001.png', 'page-001.png'])
  })

  it('does not list the marker as a page, and refuses a page that is not there', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1)])
    await removeClean(folder, scanId, 0)
    expect(await listPages(folder, scanId)).toEqual(['page-001.png'])
    expect(await readCleanChoice(folder, scanId, 3)).toBeUndefined()
    expect(await readCleanChoice(folder, '../x', 0)).toBeUndefined()
  })

  it('removes the marker with its page and renumbers the markers after it', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1), page('png', 2), page('png', 3)])
    await removeClean(folder, scanId, 0)
    await removeClean(folder, scanId, 2)
    await removePage(folder, scanId, 0)
    expect(readdirSync(join(folder, scanId)).sort()).toEqual(['original-002', 'page-001.png', 'page-002.png'])
    expect(await readCleanChoice(folder, scanId, 0)).toBeUndefined()
    expect(await readCleanChoice(folder, scanId, 1)).toEqual({ choice: 'original' })
  })

  it('a new page never picks up a leftover marker', async () => {
    const scanId = await createScan(folder)
    const dir = join(folder, scanId)
    await savePages(folder, scanId, [page('png', 1)])
    writeFileSync(join(dir, 'original-002'), '')
    await savePages(folder, scanId, [page('png', 2)])
    expect(readdirSync(dir).sort()).toEqual(['page-001.png', 'page-002.png'])
  })

  it('two choices at once leave one marker and no temporary files', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1)])
    await Promise.all([removeClean(folder, scanId, 0), removeClean(folder, scanId, 0)])
    expect(readdirSync(join(folder, scanId)).sort()).toEqual(['original-001', 'page-001.png'])
  })
})

describe('saveLines, readLines and readLineImage', () => {
  // A line made from a box and a cleaned-style PNG (the payload numbers follow the signature).
  function line(box: Partial<LineBox> = {}, ...payload: number[]): LineToSave {
    return { x: 0, y: 0, width: 10, height: 10, ...box, data: cleanPng(...payload) }
  }

  it('writes each line picture as line-PPP-LL.png and the boxes to lines.json, and reads both back', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1), page('png', 2)])
    const first = line({ x: 1, y: 2, width: 30, height: 40 }, 7)
    const second = line({ x: 1, y: 50, width: 30, height: 40 }, 8)

    expect(await saveLines(folder, scanId, 1, [first, second])).toEqual({ ok: true })
    expect(readdirSync(join(folder, scanId)).sort()).toEqual([
      'line-002-01.png',
      'line-002-02.png',
      'lines.json',
      'page-001.png',
      'page-002.png'
    ])
    expect(await readLines(folder, scanId)).toEqual({
      ok: true,
      pages: [
        [],
        [
          { x: 1, y: 2, width: 30, height: 40 },
          { x: 1, y: 50, width: 30, height: 40 }
        ]
      ]
    })
    expect(await readLineImage(folder, scanId, 1, 1)).toEqual({ ok: true, data: cleanPng(8) })
  })

  it('a second save for the same page replaces its lines and removes the pictures no longer used', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1)])
    await saveLines(folder, scanId, 0, [line({}, 1), line({ y: 20 }, 2)])
    expect(await saveLines(folder, scanId, 0, [line({ y: 5 }, 3)])).toEqual({ ok: true })

    expect(readdirSync(join(folder, scanId)).sort()).toEqual(['line-001-01.png', 'lines.json', 'page-001.png'])
    expect(await readLineImage(folder, scanId, 0, 0)).toEqual({ ok: true, data: cleanPng(3) })
    expect(await readLineImage(folder, scanId, 0, 1)).toEqual({ ok: false, error: 'That line could not be found.' })
  })

  it('keeps the lines of the other pages when one page is saved', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1), page('png', 2)])
    await saveLines(folder, scanId, 1, [line({ y: 9 }, 4)])
    await saveLines(folder, scanId, 0, [line({ y: 3 }, 5)])

    expect(await readLines(folder, scanId)).toEqual({
      ok: true,
      pages: [[{ x: 0, y: 3, width: 10, height: 10 }], [{ x: 0, y: 9, width: 10, height: 10 }]]
    })
    expect(await readLineImage(folder, scanId, 1, 0)).toEqual({ ok: true, data: cleanPng(4) })
  })

  it('refuses a scan id that is not a UUID, and writes nothing outside the scans folder', async () => {
    mkdirSync(folder, { recursive: true })
    expect(await saveLines(folder, '../escape', 0, [line()])).toEqual({ ok: false, error: 'This scan could not be found.' })
    expect(readdirSync(root)).toEqual(['scans'])
    expect(readdirSync(folder)).toEqual([])
  })

  it('refuses a page that is not there, and writes nothing', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1)])
    expect(await saveLines(folder, scanId, 1, [line()])).toEqual({ ok: false, error: 'That page could not be found.' })
    expect(readdirSync(join(folder, scanId))).toEqual(['page-001.png'])
  })

  it('refuses a line picture that is not a PNG, and writes nothing', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1)])
    const jpeg = { x: 0, y: 0, width: 10, height: 10, data: new Uint8Array([0xff, 0xd8, 1]) }
    expect(await saveLines(folder, scanId, 0, [jpeg])).toEqual({ ok: false, error: LINES_NOT_SAVED })
    expect(readdirSync(join(folder, scanId))).toEqual(['page-001.png'])
  })

  it('gives "The lines could not be saved.", removes this page\'s pictures and leaves no temporary file when a write fails', async () => {
    const scanId = await createScan(folder)
    const dir = join(folder, scanId)
    await savePages(folder, scanId, [page('png', 1)])
    // A folder with the name of lines.json makes the rename of the new lines.json fail.
    mkdirSync(join(dir, 'lines.json'))
    expect(await saveLines(folder, scanId, 0, [line({}, 1)])).toEqual({ ok: false, error: LINES_NOT_SAVED })
    expect(readdirSync(dir).sort()).toEqual(['lines.json', 'page-001.png'])
  })

  it('keeps the lines when a page save is refused, because the pages did not change', async () => {
    const scanId = await createScan(folder)
    const dir = join(folder, scanId)
    await savePages(folder, scanId, [page('png', 1)])
    await saveLines(folder, scanId, 0, [line({ y: 4 }, 1)])
    // A folder with the name of the new page makes the page save fail.
    mkdirSync(join(dir, 'page-002.png'))
    expect(await savePages(folder, scanId, [page('png', 2)])).toEqual({ ok: false, error: 'The pages could not be saved.' })
    expect(await readLines(folder, scanId)).toEqual({ ok: true, pages: [[{ x: 0, y: 4, width: 10, height: 10 }]] })
  })

  it('two saves for the same page at once leave the second one, with no temporary files', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1)])
    const [first, second] = await Promise.all([
      saveLines(folder, scanId, 0, [line({ y: 1 }, 1)]),
      saveLines(folder, scanId, 0, [line({ y: 2 }, 2), line({ y: 30 }, 3)])
    ])
    expect(first).toEqual({ ok: true })
    expect(second).toEqual({ ok: true })
    expect(readdirSync(join(folder, scanId)).sort()).toEqual([
      'line-001-01.png',
      'line-001-02.png',
      'lines.json',
      'page-001.png'
    ])
    expect(await readLines(folder, scanId)).toEqual({
      ok: true,
      pages: [
        [
          { x: 0, y: 2, width: 10, height: 10 },
          { x: 0, y: 30, width: 10, height: 10 }
        ]
      ]
    })
  })

  it('gives no lines for a scan that has none, and refuses a scan id that is not a UUID or a scan that is not there', async () => {
    const scanId = await createScan(folder)
    expect(await readLines(folder, scanId)).toEqual({ ok: true, pages: [] })
    expect(await readLines(folder, '../x')).toEqual({ ok: false, error: 'This scan could not be found.' })
    expect(await readLines(folder, '6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6')).toEqual({
      ok: false,
      error: 'This scan could not be found.'
    })
  })

  it('treats a lines.json that cannot be read as no lines', async () => {
    const scanId = await createScan(folder)
    writeFileSync(join(folder, scanId, 'lines.json'), 'not json')
    expect(await readLines(folder, scanId)).toEqual({ ok: true, pages: [] })
  })

  it('refuses a line picture that is not in the lines list, or a line past the list, or a scan id that is not a UUID', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1)])
    await saveLines(folder, scanId, 0, [line({}, 1)])
    expect(await readLineImage(folder, scanId, 0, 1)).toEqual({ ok: false, error: 'That line could not be found.' })
    expect(await readLineImage(folder, scanId, 3, 0)).toEqual({ ok: false, error: 'That page could not be found.' })
    expect(await readLineImage(folder, '../x', 0, 0)).toEqual({ ok: false, error: 'This scan could not be found.' })
  })

  it('deletes every line picture and lines.json when pages are added, since the lines no longer match', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1)])
    await saveLines(folder, scanId, 0, [line({}, 1), line({ y: 20 }, 2)])
    expect(await savePages(folder, scanId, [page('png', 2)])).toEqual({ ok: true, pageCount: 2 })
    expect(readdirSync(join(folder, scanId)).sort()).toEqual(['page-001.png', 'page-002.png'])
    expect(await readLines(folder, scanId)).toEqual({ ok: true, pages: [] })
  })

  it('deletes every line picture and lines.json when a page is removed, since the lines no longer match', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1), page('png', 2)])
    await saveLines(folder, scanId, 1, [line({}, 3)])
    expect(await removePage(folder, scanId, 0)).toEqual({ ok: true, pageCount: 1 })
    expect(readdirSync(join(folder, scanId)).sort()).toEqual(['page-001.png'])
    expect(await readLines(folder, scanId)).toEqual({ ok: true, pages: [] })
  })
})

describe('a page whose lines.json has a bad box, and clearing the lines', () => {
  const good = { x: 0, y: 1, width: 10, height: 10 }
  function line(box: Partial<LineBox> = {}, ...payload: number[]): LineToSave {
    return { x: 0, y: 0, width: 10, height: 10, ...box, data: cleanPng(...payload) }
  }

  it('treats the whole list of a page as no lines when any box in it is invalid, and keeps the other pages', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1), page('png', 2)])
    writeFileSync(
      join(folder, scanId, 'lines.json'),
      JSON.stringify({ pages: [[good], [good, { ...good, x: -1 }]] })
    )
    expect(await readLines(folder, scanId)).toEqual({ ok: true, pages: [[good], []] })
  })

  it('saving an empty set for a page clears its pictures and boxes, and keeps the other pages', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1), page('png', 2)])
    await saveLines(folder, scanId, 0, [line({}, 1)])
    await saveLines(folder, scanId, 1, [line({ y: 1 }, 2)])
    expect(await saveLines(folder, scanId, 0, [])).toEqual({ ok: true })
    expect(readdirSync(join(folder, scanId)).sort()).toEqual(['line-002-01.png', 'lines.json', 'page-001.png', 'page-002.png'])
    expect(await readLines(folder, scanId)).toEqual({ ok: true, pages: [[], [good]] })
  })

  it('clearLines deletes every line picture and lines.json, and refuses a scan that is not there', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1)])
    await saveLines(folder, scanId, 0, [line({}, 1)])
    expect(await clearLines(folder, scanId)).toEqual({ ok: true })
    expect(readdirSync(join(folder, scanId)).sort()).toEqual(['page-001.png'])
    expect(await readLines(folder, scanId)).toEqual({ ok: true, pages: [] })
    expect(await clearLines(folder, '../x')).toEqual({ ok: false, error: 'This scan could not be found.' })
  })
})

// One line with two bars of 4/4: C4 and an unsure E4, then G4.
function reviewDraft(title = 'Test piece'): Draft {
  const reading: LineReading = {
    clef: { treble: 'treble', bass: 'bass' },
    keyFifths: 0,
    startMeasure: 1,
    measureCount: 2,
    staves: [
      {
        staff: 'treble',
        measures: [
          {
            number: 1,
            voices: [
              {
                voice: 1,
                items: [
                  { kind: 'note', pitches: ['C4'], start: 0, duration: 2 },
                  { kind: 'note', pitches: ['E4'], start: 2, duration: 2, unsure: 'blurry' }
                ]
              }
            ]
          },
          { number: 2, voices: [{ voice: 1, items: [{ kind: 'note', pitches: ['G4'], start: 0, duration: 4 }] }] }
        ]
      }
    ]
  } as LineReading
  return buildDraft([{ page: 1, line: 1, reading }], { id: 'scan-1', title, fileName: 'scan.pdf' })
}

describe('review draft', () => {
  const DRAFT_FILE = 'review-draft.json'

  it('reads back what was saved, including the unsure notes and the lines', async () => {
    const scanId = await createScan(folder)
    const draft = reviewDraft()
    expect(await saveReviewDraft(folder, scanId, draft)).toEqual({ ok: true })
    const reply = await readReviewDraft(folder, scanId)
    expect(reply).toEqual({ ok: true, draft })
    expect(draft.song.notes.some((n) => (n.confidence ?? 1) < 1)).toBe(true)
    expect(draft.lines.length).toBeGreaterThan(0)
  })

  it('keeps the flat or sharp spelling of a black key', async () => {
    const scanId = await createScan(folder)
    const draft = reviewDraft()
    draft.song.notes[0] = { ...draft.song.notes[0], pitch: 70, spelling: 'flat' }
    expect(await saveReviewDraft(folder, scanId, draft)).toEqual({ ok: true })
    const reply = await readReviewDraft(folder, scanId)
    expect(reply.ok && reply.draft?.song.notes[0].spelling).toBe('flat')
  })

  it('gives no draft (not an error) when none was saved', async () => {
    const scanId = await createScan(folder)
    expect(await readReviewDraft(folder, scanId)).toEqual({ ok: true, draft: null })
  })

  it('refuses a scan id that is not a UUID, and makes no path from it', async () => {
    expect(await saveReviewDraft(folder, '../x', reviewDraft())).toEqual({ ok: false, error: SCAN_NOT_FOUND })
    expect(await readReviewDraft(folder, '../x')).toEqual({ ok: false, error: SCAN_NOT_FOUND })
    expect(readdirSync(root)).toEqual([])
  })

  it('refuses a scan that is not there, and creates nothing', async () => {
    const missing = '6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6'
    expect(await saveReviewDraft(folder, missing, reviewDraft())).toEqual({ ok: false, error: SCAN_NOT_FOUND })
    expect(await readReviewDraft(folder, missing)).toEqual({ ok: false, error: SCAN_NOT_FOUND })
    expect(readdirSync(root)).toEqual([])
  })

  it('refuses a draft whose song is not valid, and keeps the draft saved before', async () => {
    const scanId = await createScan(folder)
    const good = reviewDraft()
    await saveReviewDraft(folder, scanId, good)
    const bad = { ...good, song: { ...good.song, notes: [{ ...good.song.notes[0], pitch: 5 }] } }
    expect(await saveReviewDraft(folder, scanId, bad)).toEqual({ ok: false, error: REVIEW_NOT_SAVED })
    expect(await readReviewDraft(folder, scanId)).toEqual({ ok: true, draft: good })
  })

  it('refuses a draft whose lines are not a list of whole line spans', async () => {
    const scanId = await createScan(folder)
    const good = reviewDraft()
    const span = good.lines[0]
    for (const lines of [
      'nope',
      [{ ...span, startBeat: 'zero' }],
      [{ ...span, endBeat: Number.NaN }],
      [{ ...span, page: 1.5 }],
      [{ ...span, lastMeasure: undefined }],
      [null],
      Array.from({ length: 1001 }, () => span)
    ]) {
      expect(await saveReviewDraft(folder, scanId, { ...good, lines })).toEqual({ ok: false, error: REVIEW_NOT_SAVED })
    }
    expect(readdirSync(join(folder, scanId))).toEqual([])
  })

  it('refuses something that is not a draft at all', async () => {
    const scanId = await createScan(folder)
    for (const value of [undefined, null, 'x', 7, [], {}]) {
      expect(await saveReviewDraft(folder, scanId, value)).toEqual({ ok: false, error: REVIEW_NOT_SAVED })
    }
  })

  it('refuses a draft over 5 MB and writes nothing', async () => {
    const scanId = await createScan(folder)
    const big = reviewDraft('x'.repeat(5 * 1024 * 1024 + 1))
    expect(await saveReviewDraft(folder, scanId, big)).toEqual({ ok: false, error: REVIEW_NOT_SAVED })
    expect(readdirSync(join(folder, scanId))).toEqual([])
  })

  it('writes atomically: no temporary file is left, and the file is the only thing added', async () => {
    const scanId = await createScan(folder)
    await saveReviewDraft(folder, scanId, reviewDraft())
    expect(readdirSync(join(folder, scanId))).toEqual([DRAFT_FILE])
  })

  it('keeps the last save when several come at once', async () => {
    const scanId = await createScan(folder)
    const saves = ['one', 'two', 'three', 'four'].map((title) => saveReviewDraft(folder, scanId, reviewDraft(title)))
    expect((await Promise.all(saves)).every((reply) => reply.ok)).toBe(true)
    const reply = await readReviewDraft(folder, scanId)
    expect(reply.ok && reply.draft?.song.title).toBe('four')
    expect(readdirSync(join(folder, scanId))).toEqual([DRAFT_FILE])
  })

  it('ignores a file that is not JSON, not a valid song, or has bad lines', async () => {
    const scanId = await createScan(folder)
    const file = join(folder, scanId, DRAFT_FILE)
    const good = reviewDraft()
    const broken = [
      '{not json',
      JSON.stringify({ ...good, song: { ...good.song, notes: [{ ...good.song.notes[0], duration: 0 }] } }),
      JSON.stringify({ ...good, lines: [{ page: 'one' }] }),
      JSON.stringify([1, 2])
    ]
    for (const text of broken) {
      writeFileSync(file, text)
      expect(await readReviewDraft(folder, scanId)).toEqual({ ok: true, draft: null })
    }
  })

  it('ignores a file over 5 MB', async () => {
    const scanId = await createScan(folder)
    writeFileSync(join(folder, scanId, DRAFT_FILE), JSON.stringify(reviewDraft('x'.repeat(5 * 1024 * 1024 + 1))))
    expect(await readReviewDraft(folder, scanId)).toEqual({ ok: true, draft: null })
  })

  it('keeps next ids moving up when the saved file has no usable nextId', async () => {
    const scanId = await createScan(folder)
    const good = reviewDraft()
    writeFileSync(join(folder, scanId, DRAFT_FILE), JSON.stringify({ ...good, nextId: undefined }))
    const reply = await readReviewDraft(folder, scanId)
    expect(reply.ok && reply.draft?.nextId).toBe(good.nextId)
  })

  it('refuses a line span outside the song, or one that runs backwards', async () => {
    const scanId = await createScan(folder)
    const good = reviewDraft()
    const span = good.lines[0]
    const bars = good.song.measures.length
    for (const bad of [
      { ...span, lastMeasure: bars },
      { ...span, firstMeasure: -1 },
      { ...span, firstMeasure: 1, lastMeasure: 0 },
      { ...span, endBeat: span.startBeat },
      { ...span, startBeat: 5, endBeat: 2 }
    ]) {
      expect(await saveReviewDraft(folder, scanId, { ...good, lines: [bad] })).toEqual({ ok: false, error: REVIEW_NOT_SAVED })
    }
    expect(readdirSync(join(folder, scanId))).toEqual([])
  })

  it('treats a saved file with a bad span as broken', async () => {
    const scanId = await createScan(folder)
    const good = reviewDraft()
    const bad = { ...good, lines: [{ ...good.lines[0], lastMeasure: 99 }] }
    writeFileSync(join(folder, scanId, 'review-draft.json'), JSON.stringify(bad))
    expect(await readReviewDraft(folder, scanId)).toEqual({ ok: true, draft: null })
  })

  it('drops fields the song and its notes do not have', async () => {
    const scanId = await createScan(folder)
    const good = reviewDraft()
    const extra = {
      ...good,
      secret: 1,
      song: { ...good.song, extra: 'x', notes: good.song.notes.map((n) => ({ ...n, extra: 'y' })) }
    }
    expect(await saveReviewDraft(folder, scanId, extra)).toEqual({ ok: true })
    const text = readFileSync(join(folder, scanId, 'review-draft.json'), 'utf8')
    expect(text).not.toContain('secret')
    expect(text).not.toContain('"extra"')
    expect(await readReviewDraft(folder, scanId)).toEqual({ ok: true, draft: good })
  })

  it('keeps the level and the group of the song', async () => {
    const scanId = await createScan(folder)
    const group = '6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6'
    const base = reviewDraft()
    const grouped = { ...base, song: { ...base.song, level: 'melody' as const, groupId: group } }
    expect(await saveReviewDraft(folder, scanId, grouped)).toEqual({ ok: true })
    const text = readFileSync(join(folder, scanId, 'review-draft.json'), 'utf8')
    expect(text).toContain('"level":"melody"')
    expect(text).toContain(`"groupId":"${group}"`)
    expect(await readReviewDraft(folder, scanId)).toEqual({ ok: true, draft: grouped })
  })

  it('ignores a draft file that is a symbolic link', async () => {
    const scanId = await createScan(folder)
    const target = join(root, 'real.json')
    writeFileSync(target, JSON.stringify(reviewDraft()))
    symlinkSync(target, join(folder, scanId, 'review-draft.json'))
    expect(await readReviewDraft(folder, scanId)).toEqual({ ok: true, draft: null })
  })

  it('refuses a draft that cannot be turned into JSON, without throwing', async () => {
    const scanId = await createScan(folder)
    const loop: Record<string, unknown> = {}
    loop.self = loop
    expect(await saveReviewDraft(folder, scanId, loop)).toEqual({ ok: false, error: REVIEW_NOT_SAVED })
  })
})

describe('unfinished scans', () => {
  const lineBox = { x: 0, y: 0, width: 10, height: 10 }

  it('lists nothing when there is no scans folder yet', async () => {
    expect(await listUnfinishedScans(folder)).toEqual([])
  })

  it('lists a scan with pages as the pages step, with its page count and a date', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1), page('png', 2)])
    const [only, ...rest] = await listUnfinishedScans(folder)
    expect(rest).toEqual([])
    expect(only).toMatchObject({ id: scanId, pageCount: 2, step: 'pages' })
    expect(only.title).toBeUndefined()
    expect(only.createdAt).toBeGreaterThan(Date.now() - 60_000)
  })

  it('does not list a scan with no pages and nothing else', async () => {
    await createScan(folder)
    expect(await listUnfinishedScans(folder)).toEqual([])
  })

  it('names the furthest step: lines, then read, then check', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1)])
    await saveLines(folder, scanId, 0, [{ ...lineBox, data: cleanPng(1) }])
    expect((await listUnfinishedScans(folder))[0].step).toBe('lines')

    writeFileSync(join(folder, scanId, 'scan-result.json'), '{}')
    expect((await listUnfinishedScans(folder))[0].step).toBe('read')

    await saveReviewDraft(folder, scanId, reviewDraft('Moon Song'))
    const [checked] = await listUnfinishedScans(folder)
    expect(checked.step).toBe('check')
    // The title comes from the saved draft.
    expect(checked.title).toBe('Moon Song')
  })

  it('says how many lines are read when a read stopped half way, and nothing when all are read', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1)])
    await saveLines(folder, scanId, 0, [
      { ...lineBox, data: cleanPng(1) },
      { ...lineBox, y: 20, data: cleanPng(2) },
      { ...lineBox, y: 40, data: cleanPng(3) }
    ])
    const reading = {
      clef: { treble: 'treble', bass: 'bass' },
      keyFifths: 0,
      startMeasure: 1,
      measureCount: 1,
      staves: [
        {
          staff: 'treble',
          measures: [{ number: 1, voices: [{ voice: 1, items: [{ kind: 'note', pitches: ['C4'], start: 0, duration: 4 }] }] }]
        }
      ]
    }
    const result = (count: number): string =>
      JSON.stringify({
        version: 1,
        model: 'opus',
        startedAt: '2026-11-29T10:00:00.000Z',
        lines: Array.from({ length: count }, (_, i) => ({ page: 1, line: i + 1, status: 'ok', reading, attempts: 1 }))
      })
    writeFileSync(join(folder, scanId, 'scan-result.json'), result(1))
    const [partial] = await listUnfinishedScans(folder)
    expect(partial).toMatchObject({ step: 'read', linesRead: 1, linesTotal: 3 })
    writeFileSync(join(folder, scanId, 'scan-result.json'), result(3))
    const [whole] = await listUnfinishedScans(folder)
    expect(whole.step).toBe('read')
    expect(whole.linesRead).toBeUndefined()
    expect(whole.linesTotal).toBeUndefined()
  })

  it('does not call a scan with no lines found the lines step', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1)])
    await saveLines(folder, scanId, 0, [])
    expect((await listUnfinishedScans(folder))[0].step).toBe('pages')
  })

  it('gives no title for the placeholder titles', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1)])
    await saveReviewDraft(folder, scanId, reviewDraft('Untitled'))
    expect((await listUnfinishedScans(folder))[0].title).toBeUndefined()
  })

  it('leaves out a scan once it is marked finished, and keeps its folder', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1)])
    await markScanFinished(folder, scanId)
    expect(await listUnfinishedScans(folder)).toEqual([])
    expect(await scanExists(folder, scanId)).toBe(true)
  })

  it('ignores anything in the folder that is not a scan folder named by a UUID', async () => {
    const scanId = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1)])
    mkdirSync(join(folder, 'not-a-scan'))
    writeFileSync(join(folder, '6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6'), 'a file, not a folder')
    expect((await listUnfinishedScans(folder)).map((scan) => scan.id)).toEqual([scanId])
  })

  it('lists the newest scan first', async () => {
    const older = await createScan(folder)
    await savePages(folder, older, [page('png', 1)])
    await new Promise((resolve) => setTimeout(resolve, 20))
    const newer = await createScan(folder)
    await savePages(folder, newer, [page('png', 1)])
    expect((await listUnfinishedScans(folder)).map((scan) => scan.id)).toEqual([newer, older])
  })

  it('markScanFinished refuses a scan id that is not a UUID and makes nothing', async () => {
    mkdirSync(folder, { recursive: true })
    await markScanFinished(folder, '../x')
    expect(readdirSync(root)).toEqual(['scans'])
    expect(readdirSync(folder)).toEqual([])
  })
})

describe('removeScan', () => {
  it('deletes the whole scan folder with everything in it', async () => {
    const scanId = await createScan(folder)
    const other = await createScan(folder)
    await savePages(folder, scanId, [page('png', 1)])
    await saveReviewDraft(folder, scanId, reviewDraft())
    expect(await removeScan(folder, scanId)).toEqual({ ok: true })
    expect(await scanExists(folder, scanId)).toBe(false)
    expect(await scanExists(folder, other)).toBe(true)
  })

  it('refuses an id that is not a UUID and deletes nothing outside the scans folder', async () => {
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(root, 'keep.txt'), 'x')
    expect(await removeScan(folder, '..')).toEqual({ ok: false, error: SCAN_NOT_FOUND })
    expect(await removeScan(folder, '../keep.txt')).toEqual({ ok: false, error: SCAN_NOT_FOUND })
    expect(readdirSync(root).sort()).toEqual(['keep.txt', 'scans'])
  })

  it('refuses a scan that is not there', async () => {
    mkdirSync(folder, { recursive: true })
    expect(await removeScan(folder, '6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6')).toEqual({ ok: false, error: SCAN_NOT_FOUND })
  })
})

describe('video scans', () => {
  it('saves the marker and reads the source back', async () => {
    const scanId = await createScan(folder)
    expect(await saveVideoMarker(folder, scanId, { url: 'https://youtu.be/abc', fileName: 'clip.mp4' })).toEqual({ ok: true })
    expect(await readVideoSource(folder, scanId)).toEqual({ url: 'https://youtu.be/abc', fileName: 'clip.mp4' })
    expect(JSON.parse(readFileSync(join(folder, scanId, 'video.json'), 'utf8'))).toEqual({
      source: { url: 'https://youtu.be/abc', fileName: 'clip.mp4' }
    })
  })

  it('has no source for a scan without the marker, a broken marker or a bad id', async () => {
    const scanId = await createScan(folder)
    expect(await readVideoSource(folder, scanId)).toBeUndefined()
    writeFileSync(join(folder, scanId, 'video.json'), '{ nope')
    expect(await readVideoSource(folder, scanId)).toBeUndefined()
    writeFileSync(join(folder, scanId, 'video.json'), JSON.stringify({ source: { fileName: 'x'.repeat(501) } }))
    expect(await readVideoSource(folder, scanId)).toBeUndefined()
    expect(await readVideoSource(folder, '../x')).toBeUndefined()
  })

  it('refuses a source that is too long, not text, or a scan that is not there', async () => {
    const scanId = await createScan(folder)
    expect(await saveVideoMarker(folder, scanId, { fileName: 'x'.repeat(501) })).toEqual({ ok: false, error: REVIEW_NOT_SAVED })
    expect(await saveVideoMarker(folder, scanId, { url: 5 as unknown as string })).toEqual({ ok: false, error: REVIEW_NOT_SAVED })
    expect(await saveVideoMarker(folder, scanId, {})).toEqual({ ok: false, error: REVIEW_NOT_SAVED })
    expect(await saveVideoMarker(folder, scanId, { url: '  ', fileName: '' })).toEqual({ ok: false, error: REVIEW_NOT_SAVED })
    expect(await saveVideoMarker(folder, scanId, 'x' as never)).toEqual({ ok: false, error: REVIEW_NOT_SAVED })
    expect(readdirSync(join(folder, scanId))).toEqual([])
    expect(await saveVideoMarker(folder, '../x', { fileName: 'a.mp4' })).toEqual({ ok: false, error: SCAN_NOT_FOUND })
    expect(await saveVideoMarker(folder, '6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6', { fileName: 'a.mp4' })).toEqual({ ok: false, error: SCAN_NOT_FOUND })
  })

  it('keeps only the known text fields of the source', async () => {
    const scanId = await createScan(folder)
    await saveVideoMarker(folder, scanId, { fileName: 'a.mp4', path: 'C:/secret' } as never)
    expect(await readVideoSource(folder, scanId)).toEqual({ fileName: 'a.mp4' })
  })

  it('tells the review that the draft is from a video', async () => {
    const scanId = await createScan(folder)
    await saveReviewDraft(folder, scanId, reviewDraft())
    expect(await readReviewDraft(folder, scanId)).toEqual({ ok: true, draft: reviewDraft() })
    await saveVideoMarker(folder, scanId, { fileName: 'a.mp4' })
    expect(await readReviewDraft(folder, scanId)).toEqual({ ok: true, draft: reviewDraft(), video: true })
  })

  it('lists a video scan with a draft as a scan to check, with its title and no pages', async () => {
    const scanId = await createScan(folder)
    await saveReviewDraft(folder, scanId, reviewDraft('My video tune'))
    await saveVideoMarker(folder, scanId, { fileName: 'a.mp4' })
    const found = await listUnfinishedScans(folder)
    expect(found).toEqual([
      { id: scanId, title: 'My video tune', createdAt: expect.any(Number), pageCount: 0, step: 'check', video: true }
    ])
  })

  it('leaves a video scan out once a song is saved from it, and still leaves out an empty folder', async () => {
    const scanId = await createScan(folder)
    await createScan(folder)
    await saveReviewDraft(folder, scanId, reviewDraft())
    await saveVideoMarker(folder, scanId, { url: 'https://youtu.be/abc' })
    expect(await listUnfinishedScans(folder)).toHaveLength(1)
    await markScanFinished(folder, scanId)
    expect(await listUnfinishedScans(folder)).toEqual([])
  })
})
