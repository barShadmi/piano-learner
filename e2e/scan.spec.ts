import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { launch, TINY_PNG } from './helpers'

// A PDF built by hand with one empty page per size, for the scan tests.
function writePdfFixture(dir: string, name: string, sizes: Array<[number, number]>): string {
  const objects: string[] = ['<< /Type /Catalog /Pages 2 0 R >>']
  objects.push(`<< /Type /Pages /Kids [${sizes.map((_, i) => `${3 + i} 0 R`).join(' ')}] /Count ${sizes.length} >>`)
  for (const [w, h] of sizes) objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] >>`)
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
  const file = path.join(dir, name)
  fs.writeFileSync(file, text)
  return file
}

test('the Scan screen opens from the library and goes back', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')

    await window.getByRole('link', { name: 'Scan sheet music' }).click()
    await expect(window.getByRole('heading', { name: 'Scan sheet music', level: 1 })).toBeFocused()
    expect(await window.title()).toBe('Scan sheet music · PianoLearner')
    await expect(window.getByRole('button', { name: 'Choose a file' })).toBeVisible()
    await expect(window.getByRole('button', { name: 'Remove page' })).toHaveCount(0)

    await window.getByRole('link', { name: 'Back to your songs' }).click()
    await expect(window.getByRole('heading', { name: 'Your songs' })).toBeVisible()
  } finally {
    await app.close()
  }
})

test('a PDF and a photo become pages in order, and Remove page takes one away', async () => {
  test.setTimeout(60_000)
  const fixtures = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-fixture-'))
  const pdf = writePdfFixture(fixtures, 'score.pdf', [
    [300, 400],
    [300, 400]
  ])
  const photo = path.join(fixtures, 'photo.png')
  fs.writeFileSync(photo, TINY_PNG)
  const app = await launch(undefined, {
    PIANO_LEARNER_E2E: '1',
    PIANO_LEARNER_E2E_SCAN_FILES: [pdf, photo].join(path.delimiter)
  })
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await window.getByRole('link', { name: 'Scan sheet music' }).click()

    await window.getByRole('button', { name: 'Choose a file' }).click()
    await expect(window.getByText('Page 3', { exact: true })).toBeVisible({ timeout: 30_000 })
    await expect(window.getByRole('button', { name: 'Remove page', exact: false })).toHaveCount(3)
    await expect(window.getByRole('button', { name: 'Choose another file' })).toBeVisible()
    // The pictures really loaded (the page picture and its blob address passed the CSP).
    const loaded = await window.locator('img').evaluateAll((imgs) =>
      imgs.map((img) => (img as HTMLImageElement).naturalWidth)
    )
    expect(loaded).toEqual([1800, 1800, 1])

    // The pages are files in the user data folder, in order: the PDF drawn as png, then the photo.
    const userData = await app.evaluate(({ app: electronApp }) => electronApp.getPath('userData'))
    const scans = path.join(userData, 'scans')
    const [scanId] = fs.readdirSync(scans)
    expect(fs.readdirSync(path.join(scans, scanId)).sort()).toEqual(['page-001.png', 'page-002.png', 'page-003.png'])

    // Light and dark screenshots with pages shown.
    const shots = process.env['SCAN_SHOTS']
    for (const theme of ['light', 'dark'] as const) {
      await window.evaluate((t) => {
        document.documentElement.dataset.theme = t
      }, theme)
      if (shots) await window.screenshot({ path: path.join(shots, `scan-${theme}.png`) })
    }

    // Every button is at least 44 px tall.
    for (const button of await window.getByRole('button').all()) {
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    }

    await window.getByRole('button', { name: 'Remove page 2' }).click()
    await expect(window.getByText('Page 3', { exact: true })).toHaveCount(0)
    await expect(window.getByText('Page 2', { exact: true })).toBeVisible()
    await expect(window.getByRole('status').filter({ hasText: 'Removed page 2.' })).toBeVisible()
    await expect.poll(() => fs.readdirSync(path.join(scans, scanId)).sort()).toEqual(['page-001.png', 'page-002.png'])
    // The photo moved up to page 2.
    expect(fs.readFileSync(path.join(scans, scanId, 'page-002.png')).equals(TINY_PNG)).toBe(true)
  } finally {
    await app.close()
    fs.rmSync(fixtures, { recursive: true, force: true })
  }
})

test('a PDF that cannot be opened says so and adds no pages', async () => {
  const fixtures = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-fixture-'))
  const pdf = path.join(fixtures, 'broken.pdf')
  fs.writeFileSync(pdf, '%PDF-1.4 this is not really a pdf')
  const app = await launch(undefined, { PIANO_LEARNER_E2E: '1', PIANO_LEARNER_E2E_SCAN_FILES: pdf })
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await window.getByRole('link', { name: 'Scan sheet music' }).click()
    await window.getByRole('button', { name: 'Choose a file' }).click()
    await expect(window.getByRole('status').filter({ hasText: 'This PDF could not be opened.' })).toBeVisible({
      timeout: 20_000
    })
    await expect(window.getByRole('button', { name: 'Choose a file' })).toBeVisible()
  } finally {
    await app.close()
    fs.rmSync(fixtures, { recursive: true, force: true })
  }
})

test('the pdf.js decoders, fonts and character maps are shipped with the app and load from it', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    const sizes = await window.evaluate(async () => {
      const sizeOf = async (file: string): Promise<number> => {
        const response = await fetch(new URL(`./pdfjs/${file}`, document.baseURI).href)
        return response.ok ? (await response.arrayBuffer()).byteLength : -1
      }
      return [await sizeOf('wasm/jbig2.wasm'), await sizeOf('wasm/openjpeg.wasm'), await sizeOf('standard_fonts/FoxitSerif.pfb'), await sizeOf('cmaps/H.bcmap')]
    })
    for (const size of sizes) expect(size).toBeGreaterThan(0)
  } finally {
    await app.close()
  }
})

test('a broken PDF chosen with a photo keeps the photo and says why the PDF was left out', async () => {
  const fixtures = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-fixture-'))
  const pdf = path.join(fixtures, 'broken.pdf')
  fs.writeFileSync(pdf, '%PDF-1.4 this is not really a pdf')
  const photo = path.join(fixtures, 'photo.png')
  fs.writeFileSync(photo, TINY_PNG)
  const app = await launch(undefined, {
    PIANO_LEARNER_E2E: '1',
    PIANO_LEARNER_E2E_SCAN_FILES: [pdf, photo].join(path.delimiter)
  })
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await window.getByRole('link', { name: 'Scan sheet music' }).click()
    await window.getByRole('button', { name: 'Choose a file' }).click()
    await expect(window.getByText('Page 1', { exact: true })).toBeVisible({ timeout: 20_000 })
    await expect(window.getByRole('status').filter({ hasText: 'This PDF could not be opened.' })).toBeVisible()
  } finally {
    await app.close()
    fs.rmSync(fixtures, { recursive: true, force: true })
  }
})

// A one-page PDF whose only content is a 16x16 mid-grey JPEG 2000 picture (a scanned-score kind of picture).
const JPX_PDF_BASE64 =
  'JVBERi0xLjQKMSAwIG9iago8PCAvVHlwZSAvQ2F0YWxvZyAvUGFnZXMgMiAwIFIgPj4KZW5kb2JqCjIgMCBvYmoKPDwgL1R5cGUgL1BhZ2VzIC9LaWRzIFszIDAgUl0gL0NvdW50IDEgPj4KZW5kb2JqCjMgMCBvYmoKPDwgL1R5cGUgL1BhZ2UgL1BhcmVudCAyIDAgUiAvTWVkaWFCb3ggWzAgMCAxMDAgMTAwXSAvUmVzb3VyY2VzIDw8IC9YT2JqZWN0IDw8IC9JbTEgNSAwIFIgPj4gPj4gL0NvbnRlbnRzIDQgMCBSID4+CmVuZG9iago0IDAgb2JqCjw8IC9MZW5ndGggMzAgPj4Kc3RyZWFtCnEgMTAwIDAgMCAxMDAgMCAwIGNtIC9JbTEgRG8gUQplbmRzdHJlYW0KZW5kb2JqCjUgMCBvYmoKPDwgL1R5cGUgL1hPYmplY3QgL1N1YnR5cGUgL0ltYWdlIC9XaWR0aCAxNiAvSGVpZ2h0IDE2IC9Db2xvclNwYWNlIC9EZXZpY2VHcmF5IC9CaXRzUGVyQ29tcG9uZW50IDggL0ZpbHRlciAvSlBYRGVjb2RlIC9MZW5ndGggMTM3ID4+CnN0cmVhbQr/T/9RACkAAAAAABAAAAAQAAAAAAAAAAAAAAAQAAAAEAAAAAAAAAAAAAEHAQH/UgAMAAAAAQAEBAQAAf9cABBAQEhIUEhIUEhIUEhIUP9kACUAAUNyZWF0ZWQgYnkgT3BlbkpQRUcgdmVyc2lvbiAyLjUuNP+QAAoAAAAAABMAAf+TgICAgID/2QplbmRzdHJlYW0KZW5kb2JqCnhyZWYKMCA2CjAwMDAwMDAwMDAgNjU1MzUgZiAKMDAwMDAwMDAwOSAwMDAwMCBuIAowMDAwMDAwMDU4IDAwMDAwIG4gCjAwMDAwMDAxMTUgMDAwMDAgbiAKMDAwMDAwMDI0NSAwMDAwMCBuIAowMDAwMDAwMzI1IDAwMDAwIG4gCnRyYWlsZXIKPDwgL1NpemUgNiAvUm9vdCAxIDAgUiA+PgpzdGFydHhyZWYKNjI4CiUlRU9GCg=='

test('a PDF page holding a JPEG 2000 picture is drawn with the picture, not blank', async () => {
  test.setTimeout(60_000)
  const fixtures = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-fixture-'))
  const pdf = path.join(fixtures, 'jpx.pdf')
  fs.writeFileSync(pdf, Buffer.from(JPX_PDF_BASE64, 'base64'))
  const app = await launch(undefined, { PIANO_LEARNER_E2E: '1', PIANO_LEARNER_E2E_SCAN_FILES: pdf })
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await window.getByRole('link', { name: 'Scan sheet music' }).click()
    await window.getByRole('button', { name: 'Choose a file' }).click()
    await expect(window.getByText('Page 1', { exact: true })).toBeVisible({ timeout: 30_000 })
    // The middle of the page is the grey of the picture (128), not the white of a blank page.
    const centre = await window.locator('img').evaluate((img) => {
      const canvas = document.createElement('canvas')
      canvas.width = 20
      canvas.height = 20
      const context = canvas.getContext('2d')!
      context.drawImage(img as HTMLImageElement, 0, 0, 20, 20)
      return Array.from(context.getImageData(10, 10, 1, 1).data)
    })
    expect(centre).toEqual([128, 128, 128, 255])
  } finally {
    await app.close()
    fs.rmSync(fixtures, { recursive: true, force: true })
  }
})

// ---- Clean up pages ----

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function pngChunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  let crc = 0xffffffff
  for (const byte of body) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  const out = Buffer.alloc(body.length + 8)
  out.writeUInt32BE(data.length, 0)
  body.copy(out, 4)
  out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, body.length + 4)
  return out
}

// A grey PNG of a white page with groups of five ruled staff lines, turned clockwise by `tiltDegrees`.
function writeTiltedStaffPng(file: string, tiltDegrees: number): void {
  const width = 1000
  const height = 1300
  const rad = (tiltDegrees * Math.PI) / 180
  const sin = Math.sin(rad)
  const cos = Math.cos(rad)
  const raw = Buffer.alloc((width + 1) * height, 255)
  for (let y = 0; y < height; y++) {
    raw[y * (width + 1)] = 0
    for (let x = 0; x < width; x++) {
      // Where this pixel is on the flat page (the turn undone).
      const dx = x - width / 2
      const dy = y - height / 2
      const u = dx * cos + dy * sin
      const v = -dx * sin + dy * cos
      if (Math.abs(u) > 400) continue
      const along = v + 520
      if (along < 0 || along >= 1040) continue
      const inGroup = along % 260
      if (inGroup < 80 && inGroup % 20 < 3) raw[y * (width + 1) + 1 + x] = 40
    }
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8 // bit depth
  header[9] = 0 // grey
  fs.writeFileSync(
    file,
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      pngChunk('IHDR', header),
      pngChunk('IDAT', zlib.deflateSync(raw)),
      pngChunk('IEND', Buffer.alloc(0))
    ])
  )
}

test('Clean up pages straightens a tilted photo, and Use original and the tilt buttons work', async () => {
  test.setTimeout(120_000)
  const fixtures = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-fixture-'))
  const photo = path.join(fixtures, 'tilted.png')
  writeTiltedStaffPng(photo, 3)
  const app = await launch(undefined, { PIANO_LEARNER_E2E: '1', PIANO_LEARNER_E2E_SCAN_FILES: photo })
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await window.getByRole('link', { name: 'Scan sheet music' }).click()
    // No page yet: no clean-up button.
    await expect(window.getByRole('link', { name: 'Clean up pages' })).toHaveCount(0)
    await window.getByRole('button', { name: 'Choose a file' }).click()
    await expect(window.getByText('Page 1', { exact: true })).toBeVisible({ timeout: 30_000 })
    await window.getByRole('link', { name: 'Clean up pages' }).click()

    await expect(window.getByRole('heading', { name: 'Clean up pages', level: 1 })).toBeFocused()
    expect(await window.title()).toBe('Clean up pages · PianoLearner')
    await expect(window.getByRole('status').filter({ hasText: 'Your pages are ready.' })).toBeVisible({
      timeout: 90_000
    })

    const userData = await app.evaluate(({ app: electronApp }) => electronApp.getPath('userData'))
    const scans = path.join(userData, 'scans')
    const [scanId] = fs.readdirSync(scans)
    expect(fs.readdirSync(path.join(scans, scanId)).sort()).toEqual(['clean-001.png', 'page-001.png'])
    expect(window.url()).toContain(`#/scan/${scanId}/clean`)

    // How level the ruled lines are: the share of the lines' width that one picture row covers (about 1 when
    // flat, a few percent when tilted 3 degrees).
    const levelOf = (alt: string): Promise<number> =>
      window.getByAltText(alt).evaluate((node) => {
        const img = node as HTMLImageElement
        const canvas = document.createElement('canvas')
        canvas.width = img.naturalWidth
        canvas.height = img.naturalHeight
        const context = canvas.getContext('2d')!
        context.drawImage(img, 0, 0)
        const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height)
        let first = width
        let last = 0
        const rows: number[] = new Array(height).fill(0)
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            if (data[(y * width + x) * 4] < 128) {
              rows[y]++
              first = Math.min(first, x)
              last = Math.max(last, x)
            }
          }
        }
        return Math.max(...rows) / Math.max(1, last - first + 1)
      })
    const original = await levelOf('Original of page 1')
    const cleaned = await levelOf('Cleaned page 1')
    expect(original).toBeLessThan(0.25)
    expect(cleaned).toBeGreaterThan(0.6)

    // The choice is said in words.
    await expect(window.getByText('Using: the cleaned page')).toBeVisible()

    // Light and dark screenshots, and every button is at least 44 px tall.
    const shots = process.env['SCAN_SHOTS']
    for (const theme of ['light', 'dark'] as const) {
      await window.evaluate((t) => {
        document.documentElement.dataset.theme = t
      }, theme)
      if (shots) await window.screenshot({ path: path.join(shots, `clean-${theme}.png`) })
    }
    for (const button of await window.getByRole('button').all()) {
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    }

    // The tilt buttons change the cleaned picture (and save it again).
    const srcBefore = await window.getByAltText('Cleaned page 1').getAttribute('src')
    const bytesBefore = fs.readFileSync(path.join(scans, scanId, 'clean-001.png'))
    await window.getByRole('button', { name: 'Tilt right, page 1' }).click()
    await expect(window.getByText('Tilt: 0.5° to the right', { exact: true })).toBeVisible({ timeout: 60_000 })
    await expect(window.getByRole('status').filter({ hasText: 'Page 1: Tilt: 0.5° to the right.' })).toBeVisible()
    expect(await window.getByAltText('Cleaned page 1').getAttribute('src')).not.toBe(srcBefore)
    expect(await levelOf('Cleaned page 1')).toBeLessThan(cleaned)
    expect(fs.readFileSync(path.join(scans, scanId, 'clean-001.png')).equals(bytesBefore)).toBe(false)
    await window.getByRole('button', { name: 'Tilt left, page 1' }).click()
    await expect(window.getByText('Tilt: automatic', { exact: true })).toBeVisible({ timeout: 60_000 })
    await window.getByRole('button', { name: 'Tilt left, page 1' }).click()
    await expect(window.getByText('Tilt: 0.5° to the left', { exact: true })).toBeVisible({ timeout: 60_000 })

    // Use original takes the cleaned file away; Use cleaned puts it back.
    await window.getByRole('button', { name: 'Use original, page 1' }).click()
    await expect(window.getByText('Using: the original photo')).toBeVisible()
    await expect.poll(() => fs.readdirSync(path.join(scans, scanId)).sort()).toEqual(['original-001', 'page-001.png'])
    await window.getByRole('button', { name: 'Use cleaned, page 1' }).click()
    await expect(window.getByText('Using: the cleaned page')).toBeVisible()
    await expect.poll(() => fs.readdirSync(path.join(scans, scanId)).sort()).toEqual(['clean-001.png', 'page-001.png'])
    await window.getByRole('button', { name: 'Use original, page 1' }).click()
    await expect(window.getByText('Using: the original photo')).toBeVisible()

    // Done goes back to the Scan screen of the same scan, with its page.
    await window.getByRole('link', { name: 'Back to pages' }).click()
    await expect(window.getByRole('heading', { name: 'Scan sheet music', level: 1 })).toBeVisible()
    await expect(window.getByText('Page 1', { exact: true })).toBeVisible()
    await expect(window.getByRole('link', { name: 'Clean up pages' })).toBeVisible()
    // Bar chose the original: coming back does not clean the page again, and the choice is still shown.
    await window.getByRole('link', { name: 'Clean up pages' }).click()
    await expect(window.getByRole('status').filter({ hasText: 'Your pages are ready.' })).toBeVisible({
      timeout: 90_000
    })
    await expect(window.getByText('Using: the original photo')).toBeVisible()
    expect(fs.readdirSync(path.join(scans, scanId)).sort()).toEqual(['original-001', 'page-001.png'])
    // Use cleaned cleans it again and saves it.
    await window.getByRole('button', { name: 'Use cleaned, page 1' }).click()
    await expect(window.getByText('Using: the cleaned page')).toBeVisible({ timeout: 60_000 })
    await expect.poll(() => fs.readdirSync(path.join(scans, scanId)).sort()).toEqual(['clean-001.png', 'page-001.png'])
  } finally {
    await app.close()
    fs.rmSync(fixtures, { recursive: true, force: true })
  }
})

// ---- Split into lines ----

// A grey PNG of a white page with two systems: each is five ruled lines with a bar line at the left and a few
// noteheads, so the app finds two lines of music.
function writeTwoSystemsPng(file: string): void {
  const width = 1000
  const height = 1300
  const raw = Buffer.alloc((width + 1) * height, 255)
  for (let y = 0; y < height; y++) raw[y * (width + 1)] = 0 // each row starts with the "no filter" byte
  const dark = (x: number, y: number): void => {
    raw[y * (width + 1) + 1 + x] = 40
  }
  for (const top of [300, 800]) {
    for (let line = 0; line < 5; line++) {
      for (let x = 100; x < 900; x++) {
        dark(x, top + line * 16)
        dark(x, top + line * 16 + 1)
      }
    }
    for (let y = top; y <= top + 64; y++) {
      dark(100, y)
      dark(101, y)
      dark(899, y)
    }
    for (const x of [250, 400, 550, 700]) {
      for (let dy = -6; dy <= 6; dy++) for (let dx = -8; dx <= 8; dx++) dark(x + dx, top + 24 + dy)
    }
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 0
  fs.writeFileSync(
    file,
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      pngChunk('IHDR', header),
      pngChunk('IDAT', zlib.deflateSync(raw)),
      pngChunk('IEND', Buffer.alloc(0))
    ])
  )
}

const pngHeight = (file: string): number => fs.readFileSync(file).readUInt32BE(20)

test('Split into lines finds the lines, lets Bar fix them, and keeps them', async () => {
  test.setTimeout(180_000)
  const fixtures = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-fixture-'))
  const page = path.join(fixtures, 'two-systems.png')
  writeTwoSystemsPng(page)
  const app = await launch(undefined, { PIANO_LEARNER_E2E: '1', PIANO_LEARNER_E2E_SCAN_FILES: page })
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await window.getByRole('link', { name: 'Scan sheet music' }).click()
    await window.getByRole('button', { name: 'Choose a file' }).click()
    await expect(window.getByText('Page 1', { exact: true })).toBeVisible({ timeout: 30_000 })
    await window.getByRole('link', { name: 'Clean up pages' }).click()
    await expect(window.getByRole('status').filter({ hasText: 'Your pages are ready.' })).toBeVisible({
      timeout: 90_000
    })
    await window.getByRole('link', { name: 'Find the lines' }).click()

    await expect(window.getByRole('heading', { name: 'Find the lines', level: 1 })).toBeFocused()
    expect(await window.title()).toBe('Find the lines · PianoLearner')
    const status = window.getByRole('status')
    await expect(status.filter({ hasText: 'Page 1 has 2 lines.' })).toBeVisible({ timeout: 60_000 })
    const boxes = window.getByTestId('line-box')
    await expect(boxes).toHaveCount(2)
    await expect(window.getByRole('img', { name: 'Line 2 of page 1' })).toBeVisible()

    const userData = await app.evaluate(({ app: electronApp }) => electronApp.getPath('userData'))
    const scans = path.join(userData, 'scans')
    const [scanId] = fs.readdirSync(scans)
    const dir = path.join(scans, scanId)
    await expect.poll(() => fs.readdirSync(dir).filter((n) => n.startsWith('line-')).sort()).toEqual([
      'line-001-01.png',
      'line-001-02.png'
    ])
    expect(fs.existsSync(path.join(dir, 'lines.json'))).toBe(true)

    // Light and dark screenshots, and every button is at least 44 px tall.
    const shots = process.env['SCAN_SHOTS']
    for (const theme of ['light', 'dark'] as const) {
      await window.evaluate((t) => {
        document.documentElement.dataset.theme = t
      }, theme)
      if (shots) await window.screenshot({ path: path.join(shots, `lines-${theme}.png`), fullPage: true })
    }
    for (const button of await window.getByRole('button').all()) {
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    }

    // The two boxes touch, so the edge between them is shared: line 1 grows by 8 px and line 2 shrinks by 8 px.
    const first = path.join(dir, 'line-001-01.png')
    const second = path.join(dir, 'line-001-02.png')
    const before = pngHeight(first)
    const beforeSecond = pngHeight(second)
    await window.getByRole('button', { name: 'Move bottom edge down, line 1, page 1' }).click()
    await expect(status.filter({ hasText: 'Moved the edge between line 1 and line 2 down.' })).toBeVisible()
    await expect.poll(() => pngHeight(first)).toBe(before + 8)
    expect(pngHeight(second)).toBe(beforeSecond - 8)

    // Remove line takes line 2 away, and its picture file.
    await window.getByRole('button', { name: 'Remove line, line 2, page 1' }).click()
    await expect(boxes).toHaveCount(1)
    await expect.poll(() => fs.readdirSync(dir).filter((n) => n.startsWith('line-')).sort()).toEqual(['line-001-01.png'])

    // Add a line puts a box in the biggest empty stretch.
    await window.getByRole('button', { name: 'Add a line' }).click()
    await expect(boxes).toHaveCount(2)
    await window.getByRole('button', { name: 'Add a line' }).click()
    await expect(boxes).toHaveCount(3)
    await expect.poll(() => fs.readdirSync(dir).filter((n) => n.startsWith('line-')).length).toBe(3)

    // Find the lines again brings back the two found lines.
    await window.getByRole('button', { name: 'Find the lines again' }).click()
    await expect(status.filter({ hasText: 'Page 1 has 2 lines.' })).toBeVisible({ timeout: 60_000 })
    await expect(boxes).toHaveCount(2)
    await expect.poll(() => fs.readdirSync(dir).filter((n) => n.startsWith('line-')).length).toBe(2)
    expect(pngHeight(first)).toBe(before)

    // Leaving and coming back shows the saved lines without finding them again.
    const saved = fs.readFileSync(first)
    await window.getByRole('link', { name: 'Back to pages' }).click()
    await expect(window.getByRole('heading', { name: 'Scan sheet music', level: 1 })).toBeVisible()
    await window.evaluate((id) => {
      document.location.hash = `#/scan/${id}/lines`
    }, scanId)
    await expect(status.filter({ hasText: 'Page 1 has 2 lines.' })).toBeVisible({ timeout: 60_000 })
    await expect(status.filter({ hasText: 'The page changed' })).toHaveCount(0)
    await expect(boxes).toHaveCount(2)
    expect(fs.readFileSync(first).equals(saved)).toBe(true)

    // Choosing the original page on the clean-up screen changes the picture, so the lines are found again.
    await window.evaluate((id) => {
      document.location.hash = `#/scan/${id}/clean`
    }, scanId)
    await expect(window.getByRole('status').filter({ hasText: 'Your pages are ready.' })).toBeVisible({
      timeout: 90_000
    })
    await window.getByRole('button', { name: 'Use original, page 1' }).click()
    await expect(window.getByText('Using: the original photo')).toBeVisible()
    await window.getByRole('link', { name: 'Find the lines' }).click()
    await expect(
      window.getByRole('status').filter({ hasText: 'The page changed, so the lines were found again.' })
    ).toBeVisible({ timeout: 60_000 })
    await expect(boxes).toHaveCount(2)
  } finally {
    await app.close()
    fs.rmSync(fixtures, { recursive: true, force: true })
  }
})

// ---- Read the music ----

// The private folders the scanner makes for each call to Claude (they must never be left behind).
const privateFolders = (): string[] => fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('pianolearner-line-'))

test('Read the music reads each line with the fake Claude, can stop, retry, and keeps the result', async () => {
  test.setTimeout(240_000)
  const fixtures = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-fixture-'))
  const page = path.join(fixtures, 'two-systems.png')
  writeTwoSystemsPng(page)
  // The fake claude program does what this file says, read again at every call.
  const control = path.join(fixtures, 'control.json')
  const setControl = (value: Record<string, unknown>): void => fs.writeFileSync(control, JSON.stringify(value))
  setControl({})
  const app = await launch(undefined, {
    PIANO_LEARNER_E2E: '1',
    PIANO_LEARNER_E2E_SCAN_FILES: page,
    PIANO_LEARNER_E2E_CLAUDE: path.join(process.cwd(), 'src', 'main', 'claude', 'fakeClaude.mjs'),
    FAKE_CLAUDE_CONTROL: control
  })
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await window.getByRole('link', { name: 'Scan sheet music' }).click()
    await window.getByRole('button', { name: 'Choose a file' }).click()
    await expect(window.getByText('Page 1', { exact: true })).toBeVisible({ timeout: 30_000 })
    await window.getByRole('link', { name: 'Clean up pages' }).click()
    await expect(window.getByRole('status').filter({ hasText: 'Your pages are ready.' })).toBeVisible({
      timeout: 90_000
    })
    await window.getByRole('link', { name: 'Find the lines' }).click()
    const lineStatus = window.getByRole('status').filter({ hasText: 'Page 1 has 2 lines.' })
    await expect(lineStatus).toBeVisible({ timeout: 60_000 })

    // The lines screen links to the reading screen.
    await window.getByRole('link', { name: 'Next: read the music' }).click()
    await expect(window.getByRole('heading', { name: 'Read the music', level: 1 })).toBeFocused()
    expect(await window.title()).toBe('Read the music · PianoLearner')
    const status = window.getByRole('status')
    await expect(status.filter({ hasText: 'Claude Code is ready.' })).toBeVisible({ timeout: 60_000 })
    await expect(window.getByText('Reading uses your Claude plan. Each line takes about a minute. A 6-page song takes about 20 minutes. You can leave this screen open.')).toBeVisible()
    await expect(window.getByText('This scan has 2 lines.')).toBeVisible()
    const row = (n: number) => window.getByRole('listitem').filter({ hasText: `Page 1, line ${n}` })
    await expect(row(1)).toContainText('Waiting')
    await expect(row(2)).toContainText('Waiting')
    expect(await window.getByRole('progressbar').getAttribute('aria-valuemax')).toBe('2')

    const userData = await app.evaluate(({ app: electronApp }) => electronApp.getPath('userData'))
    const scans = path.join(userData, 'scans')
    const [scanId] = fs.readdirSync(scans)
    const resultFile = path.join(scans, scanId, 'scan-result.json')
    const saved = (): { lines: Array<{ line: number; status: string }> } => JSON.parse(fs.readFileSync(resultFile, 'utf8'))

    // Light and dark screenshots, and every button is at least 44 px tall.
    const shots = process.env['SCAN_SHOTS']
    for (const theme of ['light', 'dark'] as const) {
      await window.evaluate((t) => {
        document.documentElement.dataset.theme = t
      }, theme)
      if (shots) await window.screenshot({ path: path.join(shots, `read-${theme}.png`), fullPage: true })
    }
    for (const button of await window.getByRole('button').all()) {
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    }

    // Stop: the call that is going is killed, nothing is saved for that line, no private folder stays.
    // (Folders an earlier crashed run left are not counted: only the ones this run makes.)
    const before = new Set(privateFolders())
    const mine = (): string[] => privateFolders().filter((n) => !before.has(n))
    setControl({ delayMs: 60_000 })
    await window.getByRole('button', { name: 'Start reading' }).click()
    await expect(window.getByText('Reading line 1 of 2')).toBeVisible({ timeout: 30_000 })
    await expect(row(1)).toContainText('Reading')
    await expect(window.getByRole('button', { name: 'Start reading' })).toHaveAttribute('aria-disabled', 'true')
    await expect.poll(() => mine().length, { timeout: 30_000 }).toBe(1)
    await window.getByRole('button', { name: 'Stop' }).click()
    await expect(status.filter({ hasText: 'Reading was stopped. What was read is saved.' })).toBeVisible({
      timeout: 30_000
    })
    await expect(row(1)).toContainText('Waiting')
    expect(fs.existsSync(resultFile)).toBe(false)
    await expect.poll(() => mine()).toEqual([])

    // Line 2 fails (the fake fails the line that starts on measure 3): line 1 is Done, line 2 Failed with the reason.
    // Line 1 first comes back with a short bar; the second look is right, so no problem is shown for it.
    const callLog = path.join(fixtures, 'calls.log')
    setControl({ failMeasure: 3, shortBarFirst: true, callLog })
    await window.getByRole('button', { name: 'Start reading' }).click()
    await expect(status.filter({ hasText: 'Finished. 1 line could not be read.' })).toBeVisible({ timeout: 60_000 })
    await expect(row(1)).toContainText('Done')
    await expect(row(1)).not.toContainText('add up')
    expect(fs.readFileSync(callLog, 'utf8').trim().split('\n')).toEqual(['short', 'good'])
    expect(JSON.parse(fs.readFileSync(resultFile, 'utf8')).lines[0].problems).toBeUndefined()
    await expect(row(2)).toContainText('Failed:')
    await expect(window.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1')
    await expect(window.getByText('1 of 2 lines read, 1 could not be read')).toBeVisible()
    await expect(window.getByRole('button', { name: 'Start reading' })).toHaveCount(0)
    expect(saved().lines.map((l) => [l.line, l.status])).toEqual([
      [1, 'ok'],
      [2, 'failed']
    ])
    expect(mine()).toEqual([])
    // Line 1 is read, so the way on to checking the notes is already there.
    await expect(window.getByRole('link', { name: 'Next: check the notes' })).toBeVisible()

    // Try failed lines again reads only line 2, and it has an unsure note.
    setControl({})
    await window.getByRole('button', { name: 'Try failed lines again' }).click()
    await expect(status.filter({ hasText: 'All the lines are read.' })).toBeVisible({ timeout: 60_000 })
    await expect(row(2)).toContainText('Done. Notes to check: 1')
    await expect(window.getByRole('button', { name: 'Try failed lines again' })).toHaveCount(0)
    // Every line is read, so there is nothing left to start.
    await expect(window.getByRole('button', { name: 'Start reading' })).toHaveCount(0)
    expect(saved().lines.map((l) => [l.line, l.status])).toEqual([
      [1, 'ok'],
      [2, 'ok']
    ])

    // Leaving and coming back shows what was read, without reading again.
    await window.getByRole('link', { name: 'Back to the lines' }).click()
    await expect(window.getByRole('heading', { name: 'Find the lines', level: 1 })).toBeVisible()
    await window.getByRole('link', { name: 'Next: read the music' }).click()
    await expect(row(1)).toContainText('Done')
    await expect(row(2)).toContainText('Done. Notes to check: 1')
    expect(mine()).toEqual([])
  } finally {
    await app.close()
    fs.rmSync(fixtures, { recursive: true, force: true })
  }
})

// ---- Check the notes ----

test('Review: Bar finds an unsure note, changes its pitch, undoes it, and saves the song to the library', async () => {
  test.setTimeout(240_000)
  const fixtures = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-fixture-'))
  const page = path.join(fixtures, 'two-systems.png')
  writeTwoSystemsPng(page)
  const control = path.join(fixtures, 'control.json')
  fs.writeFileSync(control, JSON.stringify({}))
  const app = await launch(undefined, {
    PIANO_LEARNER_E2E: '1',
    PIANO_LEARNER_E2E_SCAN_FILES: page,
    PIANO_LEARNER_E2E_CLAUDE: path.join(process.cwd(), 'src', 'main', 'claude', 'fakeClaude.mjs'),
    FAKE_CLAUDE_CONTROL: control
  })
  try {
    const window = await app.firstWindow()
    await window.setViewportSize({ width: 1280, height: 800 }).catch(() => undefined)
    await window.waitForLoadState('domcontentloaded')
    await window.getByRole('link', { name: 'Scan sheet music' }).click()
    await window.getByRole('button', { name: 'Choose a file' }).click()
    await expect(window.getByText('Page 1', { exact: true })).toBeVisible({ timeout: 30_000 })
    await window.getByRole('link', { name: 'Clean up pages' }).click()
    await expect(window.getByRole('status').filter({ hasText: 'Your pages are ready.' })).toBeVisible({
      timeout: 90_000
    })
    await window.getByRole('link', { name: 'Find the lines' }).click()
    await expect(window.getByRole('status').filter({ hasText: 'Page 1 has 2 lines.' })).toBeVisible({
      timeout: 60_000
    })
    await window.getByRole('link', { name: 'Next: read the music' }).click()
    await expect(window.getByRole('status').filter({ hasText: 'Claude Code is ready.' })).toBeVisible({ timeout: 60_000 })
    await expect(window.getByRole('link', { name: 'Next: check the notes' })).toHaveCount(0)
    await window.getByRole('button', { name: 'Start reading' }).click()
    await expect(window.getByRole('status').filter({ hasText: 'All the lines are read.' })).toBeVisible({
      timeout: 60_000
    })

    await window.getByRole('link', { name: 'Next: check the notes' }).click()
    await expect(window.getByRole('heading', { name: 'Check the notes', level: 1 })).toBeFocused()
    expect(await window.title()).toBe('Check the notes · PianoLearner')
    // Line 1 is shown with its picture; the fake read one unsure note, in line 2.
    await expect(window.getByRole('img', { name: 'Line 1 of page 1' })).toBeVisible()
    await expect(window.getByText('Notes to check: 1')).toBeVisible()
    await expect(window.getByRole('button', { name: 'Line 2 · 1 to check' })).toBeVisible()
    // The notes Claude Code read are drawn as a small staff under the picture, and every bar can be listened to.
    await expect(window.locator('[data-line-staff="ready"] svg')).toHaveCount(1, { timeout: 15_000 })
    await expect(window.getByRole('button', { name: 'Listen to this bar, bar 1' })).toBeVisible()
    // Line 1 starts with bar 1: its number is written too (the staff engraver leaves the first bar of a piece bare).
    await expect(window.locator('[data-line-staff="ready"] svg text').filter({ hasText: /^1$/ })).toHaveCount(1)

    const userData = await app.evaluate(({ app: electronApp }) => electronApp.getPath('userData'))
    const scans = path.join(userData, 'scans')
    const [scanId] = fs.readdirSync(scans)
    const draftFile = path.join(scans, scanId, 'review-draft.json')
    // The draft is saved on its own, a moment after it opens.
    await expect.poll(() => fs.existsSync(draftFile)).toBe(true)

    await window.getByRole('button', { name: 'Next note to check' }).click()
    await expect(window.getByRole('img', { name: 'Line 2 of page 1' })).toBeVisible()
    const unsure = window.getByRole('button', { name: 'F4, quarter note, right hand, to check' })
    await expect(unsure).toHaveAttribute('aria-pressed', 'true')
    await expect(unsure).toContainText('?')

    // Play the correct key: without a piano the button is off and the reason is shown next to it.
    const playKey = window.getByRole('button', { name: 'Play the correct key' })
    await expect(window.getByText('Connect your piano and turn it on to use this.')).toBeVisible()
    await expect(playKey).toHaveAttribute('aria-disabled', 'true')
    await expect(playKey).toHaveAttribute('aria-pressed', 'false')

    // The editor sticks to the top, and the page keeps room under it: a note reached with the arrow keys is never
    // hidden behind it.
    const editorBox = async (): Promise<{ y: number; height: number }> =>
      (await window.locator('[data-editor-slot]').boundingBox())!
    expect(await window.evaluate(() => parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop))).toBeGreaterThan(
      (await editorBox()).height
    )
    const lineChips = window.locator('button[data-chip]')
    await lineChips.first().click()
    for (let step = 0; step < (await lineChips.count()); step++) {
      const focused = window.locator('button[data-chip]:focus')
      await expect(focused).toHaveCount(1)
      const [chipBox, slot] = [(await focused.boundingBox())!, await editorBox()]
      expect(chipBox.y).toBeGreaterThanOrEqual(slot.y + slot.height - 1)
      await window.keyboard.press('ArrowRight')
    }
    await window.getByRole('button', { name: 'Next note to check' }).click()

    // The page is scrolled by the arrow keys above; the pictures are taken from the top.
    await window.evaluate(() => {
      document.documentElement.scrollTop = 0
    })
    // Light and dark screenshots, and every button is at least 44 px tall.
    const shots = process.env['SCAN_SHOTS']
    for (const theme of ['light', 'dark'] as const) {
      await window.evaluate((t) => {
        document.documentElement.dataset.theme = t
      }, theme)
      if (shots) {
        // The staff is drawn again after a theme change; wait for it before taking the picture.
        // Real time must pass: the old drawing stays "ready" until the new one starts, so there is no event to wait for.
        await window.waitForTimeout(700)
        await expect(window.locator('[data-line-staff="ready"] svg')).toHaveCount(1, { timeout: 15_000 })
        await window.screenshot({ path: path.join(shots, `review-${theme}.png`), fullPage: true })
        // What the marks look like while a note sounds (set by hand: the test machine has no sound engine).
        await window.evaluate(() => {
          document.querySelector('button[data-chip][data-note-id]:not([data-unsure])')?.setAttribute('data-sounding', 'true')
          document.querySelector('section[data-bar]')?.setAttribute('data-sounding', 'true')
        })
        await window.screenshot({ path: path.join(shots, `review-sounding-${theme}.png`), fullPage: true })
        await window.evaluate(() => {
          document.querySelectorAll('[data-sounding]').forEach((el) => el.removeAttribute('data-sounding'))
        })
      }
    }
    for (const button of await window.getByRole('button').all()) {
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    }

    // Change the pitch: the note is sure now. Undo gives the question mark back.
    await window.getByRole('button', { name: 'One key up' }).click()
    const changed = window.getByRole('button', { name: 'F♯4, quarter note, right hand' })
    await expect(changed).toBeVisible()
    await expect(window.getByText('Notes to check: 0')).toBeVisible()
    await expect
      .poll(() => JSON.parse(fs.readFileSync(draftFile, 'utf8')).song.notes.some((n: { pitch: number }) => n.pitch === 66))
      .toBe(true)
    await window.getByRole('button', { name: 'Undo' }).click()
    await expect(unsure).toBeVisible()
    await expect(window.getByText('Notes to check: 1')).toBeVisible()
    await expect
      .poll(() => JSON.parse(fs.readFileSync(draftFile, 'utf8')).song.notes.some((n: { pitch: number }) => n.pitch === 66))
      .toBe(false)
    await window.keyboard.press('Control+y')
    await expect(changed).toBeVisible()

    // Leaving and coming back loses nothing.
    await window.getByRole('link', { name: 'Back to reading' }).click()
    await window.getByRole('link', { name: 'Next: check the notes' }).click()
    await window.getByRole('button', { name: 'Line 2' }).click()
    await expect(window.getByRole('button', { name: 'F♯4, quarter note, right hand' })).toBeVisible()

    // Save to my songs puts the song in the library.
    await window.getByLabel('Title').fill('Screen test song')
    await window.getByLabel('Composer').fill('Bar')
    await window.getByRole('button', { name: 'Save to my songs' }).click()
    await expect(window.getByRole('heading', { name: 'Your songs', level: 1 })).toBeVisible({ timeout: 30_000 })
    await expect(window.getByText('Screen test song')).toBeVisible()
    await expect(window.getByRole('link', { name: 'Play Screen test song' })).toBeVisible()
    // The song is saved, so its scan is no longer unfinished.
    await expect(window.getByRole('heading', { name: 'Not finished yet' })).toHaveCount(0)
  } finally {
    await app.close()
    fs.rmSync(fixtures, { recursive: true, force: true })
  }
})
