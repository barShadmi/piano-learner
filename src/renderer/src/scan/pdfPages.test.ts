import { describe, expect, it, vi } from 'vitest'
import { PDF_NOT_OPENED, PDF_PAGE_WIDTH, pdfToPngPages, type PageRenderer } from './pdfPages'
import { PDF_TOO_MANY_PAGES } from '../../../shared/scans'

// The unit tests run in Node, where pdf.js asks for its "legacy" build (the normal build needs newer
// browser features than Node 22 has). It is the same pdf.js code, only with those features added.
// The wrapper remembers what getDocument was asked, so a test can check the safety switches.
const seen = vi.hoisted(() => ({ options: [] as Array<Record<string, unknown>> }))
vi.mock('pdfjs-dist', async () => {
  const real = await import('pdfjs-dist/legacy/build/pdf.mjs')
  return {
    ...real,
    getDocument: (options: Record<string, unknown>) => {
      seen.options.push(options)
      return real.getDocument(options as never)
    }
  }
})

// Builds a tiny, valid PDF by hand: one empty page per size, with a correct cross-reference table.
function buildPdf(sizes: Array<[number, number]>): Uint8Array {
  const objects: string[] = []
  // 1 = catalog, 2 = page tree, then one page object per page.
  const kids = sizes.map((_, i) => `${3 + i} 0 R`).join(' ')
  objects.push('<< /Type /Catalog /Pages 2 0 R >>')
  objects.push(`<< /Type /Pages /Kids [${kids}] /Count ${sizes.length} >>`)
  for (const [w, h] of sizes) {
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] >>`)
  }
  let text = '%PDF-1.4\n'
  const offsets: number[] = []
  objects.forEach((body, i) => {
    offsets.push(text.length)
    text += `${i + 1} 0 obj\n${body}\nendobj\n`
  })
  const xref = text.length
  text += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const offset of offsets) text += `${String(offset).padStart(10, '0')} 00000 n \n`
  text += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return new TextEncoder().encode(text)
}

// A one-page PDF whose only content is an 8x8 picture with the given filter and bytes.
function buildImagePdf(filter: string, data: string): Uint8Array {
  const content = 'q 100 0 0 100 0 0 cm /Im1 Do Q'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Resources << /XObject << /Im1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    `<< /Type /XObject /Subtype /Image /Width 8 /Height 8 /BitsPerComponent 8 /ColorSpace /DeviceGray /Filter /${filter} /Length ${data.length} >>\nstream\n${data}\nendstream`
  ]
  let text = '%PDF-1.4\n'
  const offsets: number[] = []
  objects.forEach((body, i) => {
    offsets.push(text.length)
    text += `${i + 1} 0 obj\n${body}\nendobj\n`
  })
  const xref = text.length
  text += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const offset of offsets) text += `${String(offset).padStart(10, '0')} 00000 n \n`
  text += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return new TextEncoder().encode(text)
}

// A stand-in for the canvas: it records the size it was asked for and answers with PNG-looking bytes.
function recordingRenderer(): { render: PageRenderer; sizes: Array<[number, number]> } {
  const sizes: Array<[number, number]> = []
  const render: PageRenderer = async (_page, viewport) => {
    sizes.push([Math.round(viewport.width), Math.round(viewport.height)])
    return new Uint8Array([0x89, 0x50, 0x4e, 0x47, sizes.length])
  }
  return { render, sizes }
}

describe('pdfToPngPages', () => {
  it('opens the PDF with scripts and XFA forms switched off', async () => {
    seen.options.length = 0
    const { render } = recordingRenderer()
    await pdfToPngPages(buildPdf([[100, 100]]), { render })
    expect(seen.options).toHaveLength(1)
    expect(seen.options[0]).toMatchObject({ isEvalSupported: false, enableXfa: false })
  })

  it('gives one picture per page, in page order, each drawn 1800 px wide', async () => {
    const { render, sizes } = recordingRenderer()
    const result = await pdfToPngPages(buildPdf([[300, 400], [600, 300]]), { render })
    expect(result).toEqual({
      ok: true,
      pages: [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1]), new Uint8Array([0x89, 0x50, 0x4e, 0x47, 2])]
    })
    expect(PDF_PAGE_WIDTH).toBe(1800)
    expect(sizes).toEqual([
      [1800, 2400],
      [1800, 900]
    ])
  })

  it('tells the progress before each page is drawn', async () => {
    const { render } = recordingRenderer()
    const seen: Array<[number, number]> = []
    await pdfToPngPages(buildPdf([[100, 100], [100, 100], [100, 100]]), {
      render,
      onProgress: (page, total) => seen.push([page, total])
    })
    expect(seen).toEqual([
      [1, 3],
      [2, 3],
      [3, 3]
    ])
  })

  it('says a file that is not a PDF could not be opened', async () => {
    const { render } = recordingRenderer()
    const result = await pdfToPngPages(new TextEncoder().encode('this is not a pdf'), { render })
    expect(result).toEqual({ ok: false, error: 'This PDF could not be opened.' })
    expect(PDF_NOT_OPENED).toBe('This PDF could not be opened.')
  })

  it('refuses a PDF of more than 40 pages before drawing any', async () => {
    const { render, sizes } = recordingRenderer()
    const result = await pdfToPngPages(buildPdf(Array.from({ length: 41 }, () => [100, 100] as [number, number])), {
      render
    })
    expect(result).toEqual({ ok: false, error: PDF_TOO_MANY_PAGES })
    expect(sizes).toEqual([])
  })

  it('accepts a PDF of exactly 40 pages', async () => {
    const { render } = recordingRenderer()
    const result = await pdfToPngPages(buildPdf(Array.from({ length: 40 }, () => [100, 100] as [number, number])), {
      render
    })
    expect(result.ok && result.pages.length).toBe(40)
  })

  it('says the PDF could not be opened when a page cannot be drawn', async () => {
    const result = await pdfToPngPages(buildPdf([[100, 100]]), {
      render: () => Promise.reject(new Error('no canvas'))
    })
    expect(result).toEqual({ ok: false, error: 'This PDF could not be opened.' })
  })

  // pdf.js writes "Unable to decode image" to its log and carries on with a blank picture. A scanned page
  // that cannot be decoded must not come out as a blank page that looks fine.
  it('says the PDF could not be opened when a picture on a page cannot be decoded', async () => {
    const { render, sizes } = recordingRenderer()
    const result = await pdfToPngPages(buildImagePdf('JPXDecode', '\x00\x10\x01\x00'), { render })
    expect(result).toEqual({ ok: false, error: 'This PDF could not be opened.' })
    expect(sizes).toEqual([])
  })

  it('says the PDF could not be opened when a JBIG2 picture cannot be decoded', async () => {
    const { render } = recordingRenderer()
    const result = await pdfToPngPages(buildImagePdf('JBIG2Decode', '\x00\x10\x01\x00'), { render })
    expect(result).toEqual({ ok: false, error: 'This PDF could not be opened.' })
  })
})
