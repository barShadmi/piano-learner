import { describe, expect, it } from 'vitest'
import {
  CLEAN_NOT_SAVED,
  LINES_NOT_SAVED,
  LINE_NOT_FOUND,
  PAGE_KIND_NOT_SAVED,
  PDF_TOO_MANY_PAGES,
  BAD_REQUEST,
  SCAN_NOT_FOUND,
  MAX_CLEAN_BYTES,
  MAX_LINE_BYTES,
  MAX_LINES_PER_PAGE,
  MAX_PICTURE_SIDE,
  MAX_SCAN_FILE_BYTES,
  MAX_SCAN_PAGES,
  TOO_MANY_LINES,
  checkLineRef,
  checkPageRef,
  checkSaveClean,
  checkSaveLines,
  checkSavePages,
  checkScanRef,
  checkScannerStart,
  countUnsure,
  isCleanPng,
  isPageExtension,
  isScanId,
  lineStatusText,
  countProblems,
  parseScanResult,
  readingText,
  scanFileType
} from './scans'
import type { LineReading } from './scanResult'
import type { ReadProblem } from './scanChecks'

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

describe('limits', () => {
  it('allows 40 pages in one scan and 50 MB per file', () => {
    expect(MAX_SCAN_PAGES).toBe(40)
    expect(MAX_SCAN_FILE_BYTES).toBe(50 * 1024 * 1024)
  })

  it('allows 12 lines on one page, 30 MB per line picture, and sides up to 20000 px', () => {
    expect(MAX_LINES_PER_PAGE).toBe(12)
    expect(MAX_LINE_BYTES).toBe(30 * 1024 * 1024)
    expect(MAX_PICTURE_SIDE).toBe(20000)
  })
})

describe('checkSaveLines', () => {
  const scanId = '6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6'
  const png = new Uint8Array([...PNG_SIGNATURE, 1, 2, 3])
  const box = { x: 10, y: 20, width: 300, height: 80 }
  const refused = { ok: false, error: 'The lines could not be saved.' }

  it('accepts a scan id, a page index from 0, and the lines in order with boxes and PNG bytes', () => {
    const lines = [
      { ...box, data: png },
      { ...box, y: 120, data: png }
    ]
    expect(checkSaveLines({ scanId, pageIndex: 1, lines })).toEqual({ ok: true, scanId, pageIndex: 1, lines })
  })

  it('accepts a page with no lines', () => {
    expect(checkSaveLines({ scanId, pageIndex: 0, lines: [] })).toEqual({ ok: true, scanId, pageIndex: 0, lines: [] })
  })

  it('refuses a scan id that is not a UUID, and a page index that is not a whole number from 0', () => {
    expect(checkSaveLines({ scanId: '../x', pageIndex: 0, lines: [] })).toEqual({
      ok: false,
      error: 'This scan could not be found.'
    })
    expect(checkSaveLines({ scanId, pageIndex: -1, lines: [] })).toEqual({
      ok: false,
      error: 'That page could not be found.'
    })
    expect(checkSaveLines({ scanId, pageIndex: 0.5, lines: [] }).ok).toBe(false)
  })

  it('refuses more than 12 lines on one page', () => {
    const lines = Array.from({ length: MAX_LINES_PER_PAGE + 1 }, () => ({ ...box, data: png }))
    expect(checkSaveLines({ scanId, pageIndex: 0, lines })).toEqual({ ok: false, error: TOO_MANY_LINES })
    expect(checkSaveLines({ scanId, pageIndex: 0, lines: lines.slice(0, MAX_LINES_PER_PAGE) }).ok).toBe(true)
  })

  it('refuses a box that is not whole numbers, has no size, is off the page, or is missing a side', () => {
    const badBoxes = [
      { ...box, x: -1 },
      { ...box, y: 1.5 },
      { ...box, width: 0 },
      { ...box, height: -4 },
      { ...box, width: MAX_PICTURE_SIDE + 1 },
      { ...box, x: '10' },
      { x: 1, y: 2, width: 3 }
    ]
    for (const bad of badBoxes) {
      expect(checkSaveLines({ scanId, pageIndex: 0, lines: [{ ...bad, data: png }] })).toEqual(refused)
    }
  })

  it('refuses a line picture that is not a PNG, or is over 30 MB', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2])
    expect(checkSaveLines({ scanId, pageIndex: 0, lines: [{ ...box, data: jpeg }] })).toEqual(refused)
    const big = new Uint8Array(MAX_LINE_BYTES + 1)
    big.set(PNG_SIGNATURE, 0)
    expect(checkSaveLines({ scanId, pageIndex: 0, lines: [{ ...box, data: big }] })).toEqual(refused)
  })

  it('refuses input that is not an object, and lines that are not a list of lines', () => {
    expect(checkSaveLines(undefined).ok).toBe(false)
    expect(checkSaveLines({ scanId, pageIndex: 0, lines: 'x' }).ok).toBe(false)
    expect(checkSaveLines({ scanId, pageIndex: 0, lines: [null] }).ok).toBe(false)
  })
})

describe('checkScanRef and checkLineRef', () => {
  const scanId = '6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6'

  it('accepts a scan id on its own', () => {
    expect(checkScanRef({ scanId })).toEqual({ ok: true, scanId })
    expect(checkScanRef({ scanId: '../x' }).ok).toBe(false)
    expect(checkScanRef(null).ok).toBe(false)
  })

  it('accepts a page index and a line index, both from 0, up to 12 lines', () => {
    expect(checkLineRef({ scanId, pageIndex: 0, lineIndex: 11 })).toEqual({ ok: true, scanId, pageIndex: 0, lineIndex: 11 })
  })

  it('refuses a line index that is not a whole number from 0, or is past the 12-line limit', () => {
    expect(checkLineRef({ scanId, pageIndex: 0, lineIndex: -1 })).toEqual({ ok: false, error: LINE_NOT_FOUND })
    expect(checkLineRef({ scanId, pageIndex: 0, lineIndex: 1.5 }).ok).toBe(false)
    expect(checkLineRef({ scanId, pageIndex: 0, lineIndex: '1' }).ok).toBe(false)
    expect(checkLineRef({ scanId, pageIndex: 0, lineIndex: MAX_LINES_PER_PAGE }).ok).toBe(false)
    expect(checkLineRef({ scanId: '../x', pageIndex: 0, lineIndex: 0 }).ok).toBe(false)
  })
})

describe('line wording', () => {
  it('gives the plain reasons for lines', () => {
    expect(LINES_NOT_SAVED).toBe('The lines could not be saved.')
    expect(LINE_NOT_FOUND).toBe('That line could not be found.')
    expect(TOO_MANY_LINES).toBe('A page can have at most 12 lines.')
  })
})

describe('isScanId', () => {
  it('accepts a lower-case random UUID', () => {
    expect(isScanId('6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6')).toBe(true)
  })

  it('refuses upper-case, paths, empty text and non-strings', () => {
    expect(isScanId('6F1C2A3E-1B2C-4D5E-8F90-A1B2C3D4E5F6')).toBe(false)
    expect(isScanId('../6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6')).toBe(false)
    expect(isScanId('..')).toBe(false)
    expect(isScanId('')).toBe(false)
    expect(isScanId(42)).toBe(false)
    expect(isScanId(undefined)).toBe(false)
  })
})

describe('isPageExtension', () => {
  it('accepts the picture types a page can be saved as', () => {
    for (const ext of ['png', 'jpg', 'jpeg', 'webp']) expect(isPageExtension(ext)).toBe(true)
  })

  it('refuses a PDF, other picture types and anything else', () => {
    expect(isPageExtension('pdf')).toBe(false)
    expect(isPageExtension('gif')).toBe(false)
    expect(isPageExtension('PNG')).toBe(false)
    expect(isPageExtension(undefined)).toBe(false)
  })
})

describe('scanFileType', () => {
  it('says a PDF is a pdf and a photo is an image, keeping its own type', () => {
    expect(scanFileType('score.pdf')).toEqual({ kind: 'pdf', ext: 'pdf' })
    expect(scanFileType('photo.JPEG')).toEqual({ kind: 'image', ext: 'jpeg' })
    expect(scanFileType('photo.jpg')).toEqual({ kind: 'image', ext: 'jpg' })
    expect(scanFileType('photo.png')).toEqual({ kind: 'image', ext: 'png' })
    expect(scanFileType('photo.webp')).toEqual({ kind: 'image', ext: 'webp' })
  })

  it('refuses other file types, a name with no extension, and MusicXML', () => {
    expect(scanFileType('tune.gif')).toBeUndefined()
    expect(scanFileType('tune.mid')).toBeUndefined()
    expect(scanFileType('tune.musicxml')).toBeUndefined()
    expect(scanFileType('noextension')).toBeUndefined()
  })
})

describe('checkSavePages', () => {
  const pageBytes = new Uint8Array([1, 2, 3])
  const scanId = '6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6'

  it('accepts a scan id and pages with picture types', () => {
    const checked = checkSavePages({ scanId, pages: [{ ext: 'png', data: pageBytes }] })
    expect(checked).toEqual({ ok: true, scanId, pages: [{ ext: 'png', data: pageBytes }] })
  })

  it('refuses a scan id that is not a UUID', () => {
    expect(checkSavePages({ scanId: '../x', pages: [{ ext: 'png', data: pageBytes }] }).ok).toBe(false)
  })

  it('refuses an empty list, a list over the page limit, and a page that is not bytes', () => {
    expect(checkSavePages({ scanId, pages: [] }).ok).toBe(false)
    const tooMany = Array.from({ length: MAX_SCAN_PAGES + 1 }, () => ({ ext: 'png', data: pageBytes }))
    expect(checkSavePages({ scanId, pages: tooMany }).ok).toBe(false)
    expect(checkSavePages({ scanId, pages: [{ ext: 'png', data: 'not bytes' }] }).ok).toBe(false)
  })

  it('refuses a page with a type that is not a picture', () => {
    expect(checkSavePages({ scanId, pages: [{ ext: 'pdf', data: pageBytes }] }).ok).toBe(false)
    expect(checkSavePages({ scanId, pages: [null] }).ok).toBe(false)
  })

  it('refuses input that is not an object', () => {
    expect(checkSavePages(undefined).ok).toBe(false)
    expect(checkSavePages('scan').ok).toBe(false)
  })
})

describe('checkPageRef', () => {
  const scanId = '6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6'

  it('accepts a scan id and a whole-number page index from 0', () => {
    expect(checkPageRef({ scanId, index: 0 })).toEqual({ ok: true, scanId, index: 0 })
    expect(checkPageRef({ scanId, index: 3 })).toEqual({ ok: true, scanId, index: 3 })
  })

  it('refuses a bad scan id, and a page index that is not a whole number from 0', () => {
    expect(checkPageRef({ scanId: 'x', index: 0 }).ok).toBe(false)
    expect(checkPageRef({ scanId, index: -1 }).ok).toBe(false)
    expect(checkPageRef({ scanId, index: 1.5 }).ok).toBe(false)
    expect(checkPageRef({ scanId, index: '1' }).ok).toBe(false)
    expect(checkPageRef(null).ok).toBe(false)
  })
})

describe('checkSaveClean', () => {
  const scanId = '6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6'
  const png = new Uint8Array([...PNG_SIGNATURE, 1, 2, 3])

  it('accepts a scan id, a page index from 0 and PNG bytes', () => {
    expect(checkSaveClean({ scanId, index: 2, data: png })).toEqual({ ok: true, scanId, index: 2, data: png })
  })

  it('refuses a scan id that is not a UUID', () => {
    expect(checkSaveClean({ scanId: '../x', index: 0, data: png })).toEqual({
      ok: false,
      error: 'This scan could not be found.'
    })
  })

  it('refuses a page index that is not a whole number from 0', () => {
    expect(checkSaveClean({ scanId, index: -1, data: png })).toEqual({ ok: false, error: 'That page could not be found.' })
    expect(checkSaveClean({ scanId, index: 0.5, data: png }).ok).toBe(false)
    expect(checkSaveClean({ scanId, index: '0', data: png }).ok).toBe(false)
  })

  it('refuses bytes that are not a PNG, including a JPEG', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2])
    expect(checkSaveClean({ scanId, index: 0, data: jpeg })).toEqual({ ok: false, error: CLEAN_NOT_SAVED })
    expect(checkSaveClean({ scanId, index: 0, data: 'not bytes' }).ok).toBe(false)
  })

  it('refuses a cleaned page over 30 MB', () => {
    const big = new Uint8Array(MAX_CLEAN_BYTES + 1)
    big.set(PNG_SIGNATURE, 0)
    expect(checkSaveClean({ scanId, index: 0, data: big })).toEqual({ ok: false, error: CLEAN_NOT_SAVED })
  })

  it('refuses input that is not an object', () => {
    expect(checkSaveClean(undefined).ok).toBe(false)
    expect(checkSaveClean('scan').ok).toBe(false)
  })
})

describe('isCleanPng', () => {
  it('is true only for bytes that start with the PNG signature', () => {
    expect(isCleanPng(new Uint8Array([...PNG_SIGNATURE, 9]))).toBe(true)
    expect(isCleanPng(new Uint8Array([0x89, 0x50]))).toBe(false)
    expect(isCleanPng(new Uint8Array([]))).toBe(false)
    expect(isCleanPng('png')).toBe(false)
  })
})

describe('shared wording', () => {
  it('gives the PDF page-limit reason, the page-kind reason and the cleaned-page reason', () => {
    expect(PDF_TOO_MANY_PAGES).toBe('That PDF has more than 40 pages. Scan it in parts.')
    expect(PAGE_KIND_NOT_SAVED).toBe('That kind of page cannot be saved.')
    expect(CLEAN_NOT_SAVED).toBe('The cleaned page could not be saved.')
  })

  it('allows 30 MB for one cleaned page', () => {
    expect(MAX_CLEAN_BYTES).toBe(30 * 1024 * 1024)
  })
})

const SCAN = '6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6'

function reading(unsure: Array<string | undefined> = []): LineReading {
  return {
    clef: { treble: 'treble', bass: 'bass' },
    keyFifths: 0,
    startMeasure: 1,
    measureCount: 1,
    staves: [
      {
        staff: 'treble',
        measures: [
          {
            number: 1,
            voices: [
              {
                voice: 1,
                items: unsure.map((u, i) => ({
                  kind: 'note' as const,
                  pitches: ['C4'],
                  start: i,
                  duration: 1,
                  ...(u ? { unsure: u } : {})
                }))
              }
            ]
          }
        ]
      }
    ]
  }
}

describe('checkScannerStart', () => {
  it('takes a scan id, and redo only when it is true or false', () => {
    expect(checkScannerStart({ scanId: SCAN })).toEqual({ ok: true, scanId: SCAN, redo: false })
    expect(checkScannerStart({ scanId: SCAN, redo: true })).toEqual({ ok: true, scanId: SCAN, redo: true })
    expect(checkScannerStart({ scanId: SCAN, redo: 'yes' })).toEqual({ ok: false, error: BAD_REQUEST })
  })

  it('refuses a missing input or an id that is not a UUID', () => {
    for (const bad of [undefined, null, 'x', { scanId: '../x' }, { scanId: 5 }]) {
      expect(checkScannerStart(bad)).toEqual({ ok: false, error: SCAN_NOT_FOUND })
    }
  })
})

describe('countUnsure', () => {
  it('counts the items that carry an unsure reason', () => {
    expect(countUnsure(reading([undefined, 'smudge', 'cut off']))).toBe(2)
    expect(countUnsure(reading([]))).toBe(0)
  })
})

describe('words for the Read screen', () => {
  it('says the line being read', () => {
    expect(readingText(3, 24)).toBe('Reading line 3 of 24')
  })

  it('says each line state in words', () => {
    expect(lineStatusText({ kind: 'waiting' })).toBe('Waiting')
    expect(lineStatusText({ kind: 'reading' })).toBe('Reading')
    expect(lineStatusText({ kind: 'ok', unsure: 0 })).toBe('Done')
    expect(lineStatusText({ kind: 'ok', unsure: 2 })).toBe('Done. Notes to check: 2')
    expect(lineStatusText({ kind: 'failed', error: 'It timed out.' })).toBe('Failed: It timed out.')
  })

  it('says how many bars may not add up, beside the unsure count', () => {
    expect(lineStatusText({ kind: 'ok', unsure: 0, problems: 0 })).toBe('Done')
    expect(lineStatusText({ kind: 'ok', unsure: 0, problems: 1 })).toBe('Done. 1 bar may not add up')
    expect(lineStatusText({ kind: 'ok', unsure: 0, problems: 3 })).toBe('Done. 3 bars may not add up')
    expect(lineStatusText({ kind: 'ok', unsure: 2, problems: 1 })).toBe(
      'Done. Notes to check: 2. 1 bar may not add up'
    )
  })

  it('says unusual notes and swapped hands in words', () => {
    expect(lineStatusText({ kind: 'ok', unsure: 0, problems: 0, unusual: 1 })).toBe('Done. 1 note looks unusual')
    expect(lineStatusText({ kind: 'ok', unsure: 0, problems: 0, unusual: 2 })).toBe('Done. 2 notes look unusual')
    expect(lineStatusText({ kind: 'ok', unsure: 0, swapped: true })).toBe('Done. The hands may be swapped')
    expect(lineStatusText({ kind: 'ok', unsure: 1, problems: 2, unusual: 1, swapped: true })).toBe(
      'Done. Notes to check: 1. 2 bars may not add up. 1 note looks unusual. The hands may be swapped'
    )
  })
})

describe('parseScanResult', () => {
  const good = {
    version: 1,
    model: 'opus',
    startedAt: '2026-11-28T10:00:00.000Z',
    lines: [
      { page: 1, line: 1, status: 'ok', reading: reading(['x']), attempts: 1, picture: 'ab' },
      { page: 1, line: 2, status: 'failed', error: 'It timed out.', attempts: 2 }
    ]
  }

  it('keeps a well formed file', () => {
    const parsed = parseScanResult(good)
    expect(parsed?.lines).toHaveLength(2)
    expect(parsed?.model).toBe('opus')
  })

  it('keeps the problems of an ok line, and drops them when they are not a list of short strings', () => {
    const withProblems = (problems: unknown) =>
      parseScanResult({ ...good, lines: [{ ...good.lines[0], problems }] })?.lines[0]
    expect(withProblems(['Bar 1, right hand: short.'])?.problems).toEqual(['Bar 1, right hand: short.'])
    expect(withProblems([])?.problems).toEqual([])
    expect(withProblems('Bar 1')?.problems).toBeUndefined()
    expect(withProblems(['ok', 5])?.problems).toBeUndefined()
    expect(withProblems(['x'.repeat(201)])?.problems).toBeUndefined()
    expect(withProblems(Array.from({ length: 21 }, (_, i) => `p${i}`))?.problems).toBeUndefined()
    expect(withProblems(undefined)).not.toHaveProperty('problems')
    expect(parseScanResult(good)?.lines[0]).not.toHaveProperty('problems')
  })

  it('keeps the problem counts of an ok line only when they are whole numbers and a flag', () => {
    const withCounts = (c: unknown) =>
      parseScanResult({ ...good, lines: [{ ...good.lines[0], problemCounts: c }] })?.lines[0].problemCounts
    expect(withCounts({ bars: 2, unusual: 1, swapped: true })).toEqual({ bars: 2, unusual: 1, swapped: true })
    expect(withCounts({ bars: -1, unusual: 1, swapped: true })).toBeUndefined()
    expect(withCounts({ bars: 1, unusual: 1.5, swapped: true })).toBeUndefined()
    expect(withCounts({ bars: 1, unusual: 1, swapped: 'yes' })).toBeUndefined()
    expect(withCounts('x')).toBeUndefined()
  })

  it('counts bars once per staff and measure, and notes and swaps apart', () => {
    const p = (kind: ReadProblem['kind'], staff: 'treble' | 'bass', measureIndex: number, voice = 1): ReadProblem => ({
      kind,
      measure: measureIndex + 1,
      measureIndex,
      staff,
      voice,
      message: 'm',
      reask: kind !== 'hand-range'
    })
    expect(countProblems([])).toEqual({ bars: 0, unusual: 0, swapped: false })
    expect(
      countProblems([
        p('bar-sum', 'treble', 0, 1),
        p('gap', 'treble', 0, 2),
        p('overlap', 'bass', 0),
        p('bar-sum', 'treble', 1),
        p('hand-range', 'treble', 0),
        p('hand-range', 'treble', 0),
        p('clef-swap', 'treble', 0)
      ])
    ).toEqual({ bars: 3, unusual: 2, swapped: true })
  })

  it('counts a wrong tie as one unusual note, never as swapped hands', () => {
    const tie = (itemIndex: number): ReadProblem => ({
      kind: 'tie',
      measure: 1,
      measureIndex: 0,
      staff: 'treble',
      voice: 1,
      itemIndex,
      message: 'Bar 1, right hand: the tie at beat 1 joins different notes (C4 to D4). It may be a slur.',
      reask: false
    })
    expect(countProblems([tie(0), tie(1)])).toEqual({ bars: 0, unusual: 1, swapped: false })
  })

  it('gives nothing for text that is not a result file', () => {
    for (const bad of [null, 'x', [], {}, { version: 2, model: 'a', startedAt: 'b', lines: [] }]) {
      expect(parseScanResult(bad)).toBeUndefined()
    }
  })

  it('drops an ok line whose reading does not pass the check, and entries with odd numbers', () => {
    const parsed = parseScanResult({
      ...good,
      lines: [
        { page: 1, line: 1, status: 'ok', reading: { nope: true }, attempts: 1 },
        { page: 0, line: 1, status: 'failed', error: 'x', attempts: 1 },
        { page: 1, line: 3, status: 'failed', error: 'x', attempts: 1.5 },
        { page: 2, line: 1, status: 'weird', attempts: 1 },
        good.lines[1]
      ]
    })
    expect(parsed?.lines.map((l) => [l.page, l.line])).toEqual([[1, 2]])
  })

  it('cuts a long error to 200 characters', () => {
    const parsed = parseScanResult({
      ...good,
      lines: [{ page: 1, line: 1, status: 'failed', error: 'e'.repeat(500), attempts: 1 }]
    })
    expect(parsed?.lines[0].error).toHaveLength(200)
  })
})
