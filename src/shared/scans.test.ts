import { describe, expect, it } from 'vitest'
import {
  PAGE_KIND_NOT_SAVED,
  PDF_TOO_MANY_PAGES,
  MAX_SCAN_FILE_BYTES,
  MAX_SCAN_PAGES,
  checkPageRef,
  checkSavePages,
  isPageExtension,
  isScanId,
  scanFileType
} from './scans'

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

describe('shared wording', () => {
  it('gives the PDF page-limit reason and the page-kind reason', () => {
    expect(PDF_TOO_MANY_PAGES).toBe('That PDF has more than 40 pages. Scan it in parts.')
    expect(PAGE_KIND_NOT_SAVED).toBe('That kind of page cannot be saved.')
  })
})
