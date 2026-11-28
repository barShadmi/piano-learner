import { describe, expect, it } from 'vitest'
import {
  CLEAN_NOT_SAVED,
  PAGE_KIND_NOT_SAVED,
  PDF_TOO_MANY_PAGES,
  MAX_CLEAN_BYTES,
  MAX_SCAN_FILE_BYTES,
  MAX_SCAN_PAGES,
  checkPageRef,
  checkSaveClean,
  checkSavePages,
  isCleanPng,
  isPageExtension,
  isScanId,
  scanFileType
} from './scans'

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

describe('limits', () => {
  it('allows 40 pages in one scan and 50 MB per file', () => {
    expect(MAX_SCAN_PAGES).toBe(40)
    expect(MAX_SCAN_FILE_BYTES).toBe(50 * 1024 * 1024)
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
