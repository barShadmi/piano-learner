import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultSettings } from '../shared/settings'
import {
  MAX_SCAN_FILE_BYTES,
  READING_ALREADY_RUNNING,
  READING_NOT_STARTED,
  SCAN_NOT_FOUND,
  type ScanProgress
} from '../shared/scans'
import { saveVideoMarker } from './scanStore'
import { createAudioController, type Engine } from './audioController'
import type { ClaudeCheck } from './claude/check'
import type { ScanRunner } from './claude/scanRunner'
import type { SimplifyRunner } from './claude/simplifyRunner'
import {
  SIMPLIFY_ALREADY_RUNNING,
  SIMPLIFY_NOT_STARTED,
  type SimplifyProgress
} from '../shared/simplifyRun'
import {
  registerAudioIpc,
  registerScannerIpc,
  registerScansIpc,
  registerSimplifyIpc,
  registerSongsIpc,
  sendScanProgress,
  sendSimplifyProgress
} from './ipc'
import { buildDraft, type Draft } from '../shared/review'
import type { LineReading } from '../shared/scanResult'
import { validateSong, type Song } from '../shared/song'
import { saveSong } from './songStore'

// Records the handlers that ipc.ts registers, so a test can call them the way the renderer does.
const handlers = vi.hoisted(() => new Map<string, (...args: unknown[]) => unknown>())

vi.mock('electron', () => ({
  app: { getPath: () => '' },
  shell: {},
  ipcMain: {
    handle: (channel: string, fn: (...args: unknown[]) => unknown) => {
      handlers.set(channel, fn)
    }
  }
}))

const fakeEngine: Engine = {
  start: async () => ({
    backend: 'wasapi-exclusive',
    deviceName: 'Headphones',
    sampleRate: 48000,
    bufferFrames: 128,
    outputLatencyMs: 2.7
  }),
  stop() {},
  playTestTone() {},
  listOutputs: async () => [],
  status: () => ({
    running: true,
    failed: false,
    sampleRate: 48000,
    bufferFrames: 128,
    callbacks: 1,
    underruns: 0,
    measuredLatencyMs: 0
  })
}

const SCAN_OTHER = '9d8c7b6a-1111-4222-8333-444455556666'

describe('audio:start', () => {
  beforeEach(() => {
    handlers.clear()
  })

  it('answers a refused start with a full AudioState, including the piano field', async () => {
    const audio = createAudioController({ engine: fakeEngine })
    registerAudioIpc(audio, () => defaultSettings(process.platform))
    const handler = handlers.get('audio:start')
    expect(handler).toBeDefined()

    // A bad start config (volume is not a start setting) is refused before the engine is called.
    const reply = await handler!({}, { volume: 1 })

    expect(reply).toEqual({ phase: 'failed', error: expect.any(String), piano: audio.state().piano })
  })
})

describe('song:play', () => {
  const events = [
    { timeMs: 0, note: 60, velocity: 80, on: true },
    { timeMs: 500, note: 60, velocity: 0, on: false }
  ]
  let played: unknown[][]

  beforeEach(() => {
    handlers.clear()
    played = []
    const audio = createAudioController({ engine: fakeEngine })
    audio.playSong = (...args: unknown[]) => {
      played.push(args)
      return { ok: true }
    }
    registerAudioIpc(audio, () => defaultSettings(process.platform))
  })

  it('passes a valid loop to the controller', async () => {
    const reply = await handlers.get('song:play')!({}, { events, fromMs: 10, loop: { startMs: 100, endMs: 400 } })
    expect(reply).toEqual({ ok: true })
    expect(played).toEqual([[events, 10, { startMs: 100, endMs: 400 }]])
  })

  it('refuses a bad loop without calling the controller', async () => {
    const reply = await handlers.get('song:play')!({}, { events, fromMs: 0, loop: { startMs: 400, endMs: 100 } })
    expect(reply).toEqual({ ok: false, error: expect.stringContaining('loop') })
    expect(played).toEqual([])
  })

  it('plays without a loop as before', async () => {
    await handlers.get('song:play')!({}, { events, fromMs: 10 })
    expect(played).toEqual([[events, 10, undefined]])
  })
})

describe('clicks:play and clicks:stop', () => {
  const clicks = [
    { timeMs: 0, accent: true },
    { timeMs: 500, accent: false }
  ]
  let played: unknown[][]
  let stops: number

  beforeEach(() => {
    handlers.clear()
    played = []
    stops = 0
    const audio = createAudioController({ engine: fakeEngine })
    audio.playClicks = (...args: unknown[]) => {
      played.push(args)
      return { ok: true }
    }
    audio.stopClicks = () => {
      stops++
      return { ok: true }
    }
    registerAudioIpc(audio, () => defaultSettings(process.platform))
  })

  it('passes valid clicks to the controller', async () => {
    const reply = await handlers.get('clicks:play')!({}, { events: clicks })
    expect(reply).toEqual({ ok: true })
    expect(played).toEqual([[clicks]])
  })

  it('refuses bad clicks without calling the controller', async () => {
    const reply = await handlers.get('clicks:play')!({}, { events: [{ timeMs: -5, accent: true }] })
    expect(reply).toEqual({ ok: false, error: expect.stringMatching(/time/i) })
    expect(played).toEqual([])
  })

  it('refuses input that is not a click list', async () => {
    const reply = await handlers.get('clicks:play')!({}, 'clicks')
    expect(reply).toEqual({ ok: false, error: expect.any(String) })
    expect(played).toEqual([])
  })

  it('stops the clicks through the controller', async () => {
    const reply = await handlers.get('clicks:stop')!({})
    expect(reply).toEqual({ ok: true })
    expect(stops).toBe(1)
  })
})

describe('scan IPC', () => {
  let root: string
  let folder: string
  // The paths the fake dialog hands back. A test sets them; undefined means Bar cancelled.
  let chosen: string[] | undefined

  beforeEach(() => {
    handlers.clear()
    root = mkdtempSync(join(tmpdir(), 'scan-ipc-'))
    folder = join(root, 'scans')
    chosen = undefined
    registerScansIpc({ folder, chooseFiles: async () => chosen })
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  type Reply = Record<string, unknown>
  const call = async (channel: string, input?: unknown): Promise<Reply> => (await handlers.get(channel)!({}, input)) as Reply
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

  it('gives a cancelled reply and creates no scan when Bar cancels the dialog', async () => {
    expect(await call('scan:choose')).toEqual({ ok: false, cancelled: true })
    expect(readdirSync(root)).toEqual([])
  })

  it('reads the chosen files in the order they were chosen, and makes a new scan', async () => {
    const first = join(root, 'a.png')
    const second = join(root, 'b.PDF')
    writeFileSync(first, Buffer.from([1, 2]))
    writeFileSync(second, Buffer.from([3]))
    chosen = [first, second]

    const reply = await call('scan:choose')
    expect(reply.ok).toBe(true)
    expect(reply.scanId).toMatch(UUID)
    expect(reply.files).toEqual([
      { name: 'a.png', kind: 'image', ext: 'png', data: new Uint8Array([1, 2]) },
      { name: 'b.PDF', kind: 'pdf', ext: 'pdf', data: new Uint8Array([3]) }
    ])
    expect(readdirSync(folder)).toEqual([reply.scanId])
  })

  it('adds the chosen files to the scan it is given, and makes no new one', async () => {
    const photo = join(root, 'p.jpg')
    writeFileSync(photo, Buffer.from([9]))
    chosen = [photo]
    const existing = await call('scan:choose')
    const again = await call('scan:choose', existing.scanId)
    expect(again.ok).toBe(true)
    expect(again.scanId).toBe(existing.scanId)
    expect(readdirSync(folder)).toEqual([existing.scanId])
  })

  it('refuses a scan id that is not a UUID, or a scan that does not exist, without opening the dialog', async () => {
    let asked = false
    registerScansIpc({
      folder,
      chooseFiles: async () => {
        asked = true
        return undefined
      }
    })
    expect(await call('scan:choose', '../x')).toEqual({ ok: false, error: 'This scan could not be found.' })
    expect(await call('scan:choose', '6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6')).toEqual({
      ok: false,
      error: 'This scan could not be found.'
    })
    expect(asked).toBe(false)
  })

  it('refuses a file over 50 MB before it is read, and says so plainly', async () => {
    const big = join(root, 'huge.pdf')
    writeFileSync(big, '')
    truncateSync(big, MAX_SCAN_FILE_BYTES + 1)
    chosen = [big]
    expect(await call('scan:choose')).toEqual({ ok: false, error: 'That file is too big.' })
    expect(readdirSync(root)).not.toContain('scans')
  })

  it('refuses a file type a scan does not take, and reads nothing', async () => {
    const midi = join(root, 'tune.mid')
    writeFileSync(midi, Buffer.from([1]))
    chosen = [midi]
    expect(await call('scan:choose')).toEqual({ ok: false, error: 'That kind of file cannot be scanned.' })
  })

  it('saves pages sent by the screen and answers with the page count', async () => {
    const { scanId } = await makeScan()
    const reply = await call('scan:save-pages', {
      scanId,
      pages: [{ ext: 'png', data: new Uint8Array([5]) }, { ext: 'jpeg', data: new Uint8Array([6]) }]
    })
    expect(reply).toEqual({ ok: true, pageCount: 2 })
    expect(readdirSync(join(folder, scanId))).toEqual(['page-001.png', 'page-002.jpeg'])
  })

  it('refuses a save with a scan id that is not a UUID, or pages that are not pictures', async () => {
    const { scanId } = await makeScan()
    expect((await call('scan:save-pages', { scanId: '../x', pages: [{ ext: 'png', data: new Uint8Array([1]) }] })).ok).toBe(false)
    expect((await call('scan:save-pages', { scanId, pages: [{ ext: 'pdf', data: new Uint8Array([1]) }] })).ok).toBe(false)
    expect((await call('scan:save-pages', 'nonsense')).ok).toBe(false)
  })

  it('answers "The pages could not be saved." when the pages cannot be written', async () => {
    const { scanId } = await makeScan()
    // A folder with the name of the first page makes the write fail.
    mkdirSync(join(folder, scanId, 'page-001.png'))
    const reply = await call('scan:save-pages', { scanId, pages: [{ ext: 'png', data: new Uint8Array([1]) }] })
    expect(reply).toEqual({ ok: false, error: 'The pages could not be saved.' })
  })

  it('removes one page and renumbers the rest', async () => {
    const { scanId } = await makeScan()
    await call('scan:save-pages', {
      scanId,
      pages: [{ ext: 'png', data: new Uint8Array([1]) }, { ext: 'png', data: new Uint8Array([2]) }]
    })
    expect(await call('scan:remove-page', { scanId, index: 0 })).toEqual({ ok: true, pageCount: 1 })
    expect(readdirSync(join(folder, scanId))).toEqual(['page-001.png'])
    expect((await call('scan:page', { scanId, index: 0 })).data).toEqual(new Uint8Array([2]))
  })

  it('refuses to remove a page that is not there', async () => {
    const { scanId } = await makeScan()
    expect(await call('scan:remove-page', { scanId, index: 0 })).toEqual({
      ok: false,
      error: 'That page could not be found.'
    })
    expect(await call('scan:remove-page', { scanId: '../x', index: 0 })).toEqual({
      ok: false,
      error: 'This scan could not be found.'
    })
  })

  it('returns one page\'s type and bytes by scan id and index', async () => {
    const { scanId } = await makeScan()
    await call('scan:save-pages', { scanId, pages: [{ ext: 'webp', data: new Uint8Array([7, 7]) }] })
    expect(await call('scan:page', { scanId, index: 0 })).toEqual({
      ok: true,
      ext: 'webp',
      data: new Uint8Array([7, 7])
    })
    expect(await call('scan:page', { scanId, index: 1 })).toEqual({ ok: false, error: 'That page could not be found.' })
    expect(await call('scan:page', { scanId: '../x', index: 0 })).toEqual({
      ok: false,
      error: 'This scan could not be found.'
    })
  })

  // Makes a scan the way the dialog does: one chosen photo, so the scan folder exists.
  async function makeScan(): Promise<{ scanId: string }> {
    const photo = join(root, `photo-${Math.random().toString(36).slice(2)}.png`)
    writeFileSync(photo, Buffer.from([0]))
    chosen = [photo]
    const reply = await call('scan:choose')
    return { scanId: reply.scanId as string }
  }
})

describe('scan:choose page limit', () => {
  let root: string
  let folder: string

  beforeEach(() => {
    handlers.clear()
    root = mkdtempSync(join(tmpdir(), 'scan-limit-'))
    folder = join(root, 'scans')
  })

  type Reply = Record<string, unknown>
  const call = async (channel: string, input?: unknown): Promise<Reply> => (await handlers.get(channel)!({}, input)) as Reply

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('refuses before reading anything when the images chosen would go over 40 pages', async () => {
    // The paths do not exist: a read would fail with another message, so the refusal must come first.
    const missing = Array.from({ length: 41 }, (_, i) => join(root, `missing-${i}.png`))
    registerScansIpc({ folder, chooseFiles: async () => missing })
    expect(await call('scan:choose')).toEqual({
      ok: false,
      error: 'This scan would have more than 40 pages. Scan it in parts.'
    })
    expect(readdirSync(root)).toEqual([])
  })

  it('counts the pages the scan already has when deciding', async () => {
    const photo = join(root, 'one.png')
    writeFileSync(photo, Buffer.from([1]))
    registerScansIpc({ folder, chooseFiles: async () => [photo] })
    const first = await call('scan:choose')
    const scanId = first.scanId as string
    const full = Array.from({ length: 40 }, () => ({ ext: 'png', data: new Uint8Array([1]) }))
    expect(await call('scan:save-pages', { scanId, pages: full })).toEqual({ ok: true, pageCount: 40 })

    const missing = join(root, 'missing.png')
    registerScansIpc({ folder, chooseFiles: async () => [missing] })
    expect(await call('scan:choose', scanId)).toEqual({
      ok: false,
      error: 'This scan would have more than 40 pages. Scan it in parts.'
    })
  })

  it('allows a choice that lands exactly on 40 pages', async () => {
    const photo = join(root, 'exact.png')
    writeFileSync(photo, Buffer.from([1]))
    registerScansIpc({ folder, chooseFiles: async () => Array.from({ length: 40 }, () => photo) })
    const reply = await call('scan:choose')
    expect(reply.ok).toBe(true)
    expect((reply.files as unknown[]).length).toBe(40)
  })
})

describe('cleaned page IPC', () => {
  let root: string
  let folder: string
  let chosen: string[] | undefined

  beforeEach(() => {
    handlers.clear()
    root = mkdtempSync(join(tmpdir(), 'scan-clean-'))
    folder = join(root, 'scans')
    chosen = undefined
    registerScansIpc({ folder, chooseFiles: async () => chosen })
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  type Reply = Record<string, unknown>
  const call = async (channel: string, input?: unknown): Promise<Reply> => (await handlers.get(channel)!({}, input)) as Reply
  const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

  // Makes a scan the way the dialog does, with one page saved in it.
  async function makeScanWithPage(): Promise<string> {
    const photo = join(root, 'photo.png')
    writeFileSync(photo, Buffer.from([0]))
    chosen = [photo]
    const { scanId } = (await call('scan:choose')) as { scanId: string }
    await call('scan:save-pages', { scanId, pages: [{ ext: 'png', data: new Uint8Array([1]) }] })
    return scanId
  }

  it('saves the cleaned copy of a page and gives it back as a PNG', async () => {
    const scanId = await makeScanWithPage()
    const data = new Uint8Array([...PNG, 5, 6])
    expect(await call('scan:save-clean', { scanId, index: 0, data })).toEqual({ ok: true })
    expect(readdirSync(join(folder, scanId)).sort()).toEqual(['clean-001.png', 'page-001.png'])
    expect(await call('scan:clean-page', { scanId, index: 0 })).toEqual({ ok: true, ext: 'png', data })
  })

  it('refuses a cleaned copy with a scan id that is not a UUID, a wrong index, or bytes that are not a PNG', async () => {
    const scanId = await makeScanWithPage()
    const data = new Uint8Array([...PNG, 1])
    expect(await call('scan:save-clean', { scanId: '../x', index: 0, data })).toEqual({
      ok: false,
      error: 'This scan could not be found.'
    })
    expect(await call('scan:save-clean', { scanId, index: 3, data })).toEqual({
      ok: false,
      error: 'That page could not be found.'
    })
    expect(await call('scan:save-clean', { scanId, index: 0, data: new Uint8Array([0xff, 0xd8]) })).toEqual({
      ok: false,
      error: 'The cleaned page could not be saved.'
    })
    expect(await call('scan:save-clean', 'nonsense')).toEqual({ ok: false, error: 'The cleaned page could not be saved.' })
    expect(readdirSync(join(folder, scanId))).toEqual(['page-001.png'])
  })

  it('answers "That page could not be found." for a page with no cleaned copy, or a bad scan id', async () => {
    const scanId = await makeScanWithPage()
    expect(await call('scan:clean-page', { scanId, index: 0 })).toEqual({ ok: false, error: 'That page could not be found.' })
    expect(await call('scan:clean-page', { scanId: '../x', index: 0 })).toEqual({
      ok: false,
      error: 'This scan could not be found.'
    })
  })

  it('removes the cleaned copy with its page when the page is removed', async () => {
    const scanId = await makeScanWithPage()
    await call('scan:save-clean', { scanId, index: 0, data: new Uint8Array([...PNG]) })
    expect(await call('scan:remove-page', { scanId, index: 0 })).toEqual({ ok: true, pageCount: 0 })
    expect(readdirSync(join(folder, scanId))).toEqual([])
  })
})

describe('cleaned page removal IPC', () => {
  let root: string
  let folder: string
  let chosen: string[] | undefined

  beforeEach(() => {
    handlers.clear()
    root = mkdtempSync(join(tmpdir(), 'scan-remove-clean-'))
    folder = join(root, 'scans')
    chosen = undefined
    registerScansIpc({ folder, chooseFiles: async () => chosen })
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  type Reply = Record<string, unknown>
  const call = async (channel: string, input?: unknown): Promise<Reply> => (await handlers.get(channel)!({}, input)) as Reply

  async function scanWithPage(): Promise<string> {
    const photo = join(root, 'photo.png')
    writeFileSync(photo, Buffer.from([0]))
    chosen = [photo]
    const { scanId } = (await call('scan:choose')) as { scanId: string }
    await call('scan:save-pages', { scanId, pages: [{ ext: 'png', data: new Uint8Array([1]) }] })
    return scanId
  }

  it('scans:list gives the unfinished scans with their step, and asks for no input', async () => {
    const scanId = await scanWithPage()
    const reply = (await handlers.get('scans:list')!({}, { path: '/etc' })) as unknown[]
    expect(reply).toEqual([{ id: scanId, createdAt: expect.any(Number), pageCount: 1, step: 'pages' }])
  })

  it('scans:remove deletes the scan folder by its id', async () => {
    const scanId = await scanWithPage()
    expect(await call('scans:remove', { scanId })).toEqual({ ok: true })
    expect(readdirSync(folder)).toEqual([])
    expect((await handlers.get('scans:list')!({})) as unknown[]).toEqual([])
  })

  it('scans:remove refuses a scan that is still being read, and deletes nothing', async () => {
    const scanId = await scanWithPage()
    handlers.clear()
    registerScansIpc({ folder, chooseFiles: async () => chosen, activeScanId: () => scanId })
    expect(await call('scans:remove', { scanId })).toEqual({
      ok: false,
      error: 'This scan is still being read. Stop it first or wait.'
    })
    expect(readdirSync(folder)).toEqual([scanId])
    // A different scan being read does not stop this one from going.
    handlers.clear()
    registerScansIpc({ folder, chooseFiles: async () => chosen, activeScanId: () => SCAN_OTHER })
    expect(await call('scans:remove', { scanId })).toEqual({ ok: true })
  })

  it('scans:remove tells onScanGone about a scan that was removed, and not about one that was refused', async () => {
    const scanId = await scanWithPage()
    const gone: string[] = []
    handlers.clear()
    registerScansIpc({ folder, chooseFiles: async () => chosen, activeScanId: () => scanId, onScanGone: (id) => void gone.push(id) })
    expect((await call('scans:remove', { scanId })).ok).toBe(false)
    expect((await call('scans:remove', { scanId: '../x' })).ok).toBe(false)
    expect(gone).toEqual([])
    handlers.clear()
    registerScansIpc({ folder, chooseFiles: async () => chosen, onScanGone: (id) => void gone.push(id) })
    expect(await call('scans:remove', { scanId })).toEqual({ ok: true })
    expect(gone).toEqual([scanId])
  })

  it('scans:remove refuses anything that is not a scan id, and deletes nothing', async () => {
    const scanId = await scanWithPage()
    writeFileSync(join(root, 'keep.txt'), 'x')
    const bad: unknown[] = [undefined, 'nonsense', {}, { scanId: '..' }, { scanId: '../keep.txt' }, { scanId: 5 }, { path: folder }]
    for (const input of bad) expect((await call('scans:remove', input)).ok).toBe(false)
    expect(readdirSync(folder)).toEqual([scanId])
    expect(readdirSync(root).sort()).toEqual(['keep.txt', 'photo.png', 'scans'])
  })

  it('removes the cleaned copy of a page, so the original is used again', async () => {
    const photo = join(root, 'photo.png')
    writeFileSync(photo, Buffer.from([0]))
    chosen = [photo]
    const { scanId } = (await call('scan:choose')) as { scanId: string }
    await call('scan:save-pages', { scanId, pages: [{ ext: 'png', data: new Uint8Array([1]) }] })
    await call('scan:save-clean', { scanId, index: 0, data: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) })

    expect(await call('scan:remove-clean', { scanId, index: 0 })).toEqual({ ok: true })
    expect(readdirSync(join(folder, scanId)).sort()).toEqual(['original-001', 'page-001.png'])
    // The choice is remembered: the screen is told "original", not "not found".
    expect(await call('scan:clean-page', { scanId, index: 0 })).toEqual({ ok: true, choice: 'original' })
    await call('scan:save-clean', { scanId, index: 0, data: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]) })
    expect(readdirSync(join(folder, scanId)).sort()).toEqual(['clean-001.png', 'page-001.png'])
  })

  it('refuses a scan id that is not a UUID, and an index that is not a page', async () => {
    expect(await call('scan:remove-clean', { scanId: '../x', index: 0 })).toEqual({
      ok: false,
      error: 'This scan could not be found.'
    })
    expect(await call('scan:remove-clean', { scanId: '6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6', index: -1 })).toEqual({
      ok: false,
      error: 'That page could not be found.'
    })
  })
})

describe('line IPC', () => {
  let root: string
  let folder: string
  let chosen: string[] | undefined

  beforeEach(() => {
    handlers.clear()
    root = mkdtempSync(join(tmpdir(), 'scan-lines-'))
    folder = join(root, 'scans')
    chosen = undefined
    registerScansIpc({ folder, chooseFiles: async () => chosen })
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  type Reply = Record<string, unknown>
  const call = async (channel: string, input?: unknown): Promise<Reply> => (await handlers.get(channel)!({}, input)) as Reply
  const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  const box = { x: 1, y: 2, width: 3, height: 4 }
  const LINE_REFUSED = 'The lines could not be saved.'

  // Makes a scan the way the dialog does, with one page saved in it.
  async function makeScanWithPage(): Promise<string> {
    const photo = join(root, 'photo.png')
    writeFileSync(photo, Buffer.from([0]))
    chosen = [photo]
    const { scanId } = (await call('scan:choose')) as { scanId: string }
    await call('scan:save-pages', { scanId, pages: [{ ext: 'png', data: new Uint8Array([1]) }] })
    return scanId
  }

  it('saves the lines of a page, then gives back the boxes and each line picture', async () => {
    const scanId = await makeScanWithPage()
    const data = new Uint8Array([...PNG, 5])
    expect(await call('scan:save-lines', { scanId, pageIndex: 0, lines: [{ ...box, data }] })).toEqual({ ok: true })
    expect(await call('scan:lines', { scanId })).toEqual({ ok: true, pages: [[box]] })
    expect(await call('scan:line-image', { scanId, pageIndex: 0, lineIndex: 0 })).toEqual({ ok: true, data })
  })

  it('refuses lines that are not valid, with the plain reason, and writes nothing', async () => {
    const scanId = await makeScanWithPage()
    const data = new Uint8Array([...PNG, 1])
    expect(await call('scan:save-lines', { scanId: '../x', pageIndex: 0, lines: [] })).toEqual({
      ok: false,
      error: 'This scan could not be found.'
    })
    expect(await call('scan:save-lines', { scanId, pageIndex: 0, lines: [{ ...box, width: 0, data }] })).toEqual({
      ok: false,
      error: LINE_REFUSED
    })
    expect(await call('scan:save-lines', { scanId, pageIndex: 0, lines: [{ ...box, data: new Uint8Array([0xff, 0xd8]) }] })).toEqual({
      ok: false,
      error: LINE_REFUSED
    })
    const thirteen = Array.from({ length: 13 }, () => ({ ...box, data }))
    expect(await call('scan:save-lines', { scanId, pageIndex: 0, lines: thirteen })).toEqual({
      ok: false,
      error: 'A page can have at most 12 lines.'
    })
    expect(await call('scan:save-lines', 'nonsense')).toEqual({ ok: false, error: LINE_REFUSED })
    expect(readdirSync(join(folder, scanId))).toEqual(['page-001.png'])
  })

  it('answers "That page could not be found." for a page that is not there', async () => {
    const scanId = await makeScanWithPage()
    const data = new Uint8Array([...PNG, 1])
    expect(await call('scan:save-lines', { scanId, pageIndex: 4, lines: [{ ...box, data }] })).toEqual({
      ok: false,
      error: 'That page could not be found.'
    })
  })

  it('answers "That line could not be found." for a line that is not there, and "This scan could not be found." for a bad id', async () => {
    const scanId = await makeScanWithPage()
    expect(await call('scan:line-image', { scanId, pageIndex: 0, lineIndex: 0 })).toEqual({
      ok: false,
      error: 'That line could not be found.'
    })
    expect(await call('scan:line-image', { scanId, pageIndex: 0, lineIndex: 12 })).toEqual({
      ok: false,
      error: 'That line could not be found.'
    })
    expect(await call('scan:line-image', { scanId: '../x', pageIndex: 0, lineIndex: 0 })).toEqual({
      ok: false,
      error: 'This scan could not be found.'
    })
  })

  it('gives an empty list for a scan with no lines, and refuses a scan that is not there', async () => {
    const scanId = await makeScanWithPage()
    expect(await call('scan:lines', { scanId })).toEqual({ ok: true, pages: [] })
    expect(await call('scan:lines', { scanId: '6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6' })).toEqual({
      ok: false,
      error: 'This scan could not be found.'
    })
    expect(await call('scan:lines', 'nonsense')).toEqual({ ok: false, error: 'This scan could not be found.' })
  })

  it('clears every line when pages are added or removed through the IPC', async () => {
    const scanId = await makeScanWithPage()
    const data = new Uint8Array([...PNG, 1])
    await call('scan:save-lines', { scanId, pageIndex: 0, lines: [{ ...box, data }] })
    await call('scan:save-pages', { scanId, pages: [{ ext: 'png', data: new Uint8Array([2]) }] })
    expect(await call('scan:lines', { scanId })).toEqual({ ok: true, pages: [] })
    expect(readdirSync(join(folder, scanId)).sort()).toEqual(['page-001.png', 'page-002.png'])

    await call('scan:save-lines', { scanId, pageIndex: 0, lines: [{ ...box, data }] })
    expect(await call('scan:remove-page', { scanId, index: 1 })).toEqual({ ok: true, pageCount: 1 })
    expect(await call('scan:lines', { scanId })).toEqual({ ok: true, pages: [] })
    expect(readdirSync(join(folder, scanId)).sort()).toEqual(['page-001.png'])
  })
})

describe('scanner IPC', () => {
  const SCAN = '6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6'
  type Reply = Record<string, unknown>
  const call = async (channel: string, input?: unknown): Promise<Reply> => (await handlers.get(channel)!({}, input)) as Reply

  let started: Array<{ scanId: string; redo: unknown }>
  let stops: number
  let startReply: unknown
  let runner: ScanRunner
  let check: () => Promise<ClaudeCheck>

  beforeEach(() => {
    handlers.clear()
    started = []
    stops = 0
    startReply = { ok: true, total: 2, toRead: 2 }
    runner = {
      start: async (scanId, options) => {
        started.push({ scanId, redo: options?.redo })
        if (startReply instanceof Error) throw startReply
        return startReply as never
      },
      stop: () => {
        stops++
      },
      result: async (scanId) => ({
        ok: true,
        result: { version: 1, model: 'opus', startedAt: scanId, lines: [] },
        running: false
      }),
      running: () => false,
      activeScanId: () => undefined,
      whenIdle: async () => undefined,
      cleanupNow: () => undefined
    }
    check = async () => ({ status: 'ready', text: 'Claude is ready.', path: '/usr/bin/claude' })
    registerScannerIpc({ runner, check: () => check() })
  })

  it('answers the check with what the check says', async () => {
    expect(await call('scanner:check')).toEqual({ status: 'ready', text: 'Claude is ready.', path: '/usr/bin/claude' })
  })

  it('answers the check with a plain reply when the check itself fails', async () => {
    check = async () => {
      throw new Error('boom')
    }
    expect(await call('scanner:check')).toEqual({
      status: 'unknown',
      text: 'Claude Code could not be checked. Try again.'
    })
  })

  it('starts reading a scan, with redo only when it is asked for', async () => {
    expect(await call('scanner:start', { scanId: SCAN })).toEqual({ ok: true, total: 2, toRead: 2 })
    expect(await call('scanner:start', { scanId: SCAN, redo: true })).toEqual({ ok: true, total: 2, toRead: 2 })
    expect(started).toEqual([
      { scanId: SCAN, redo: false },
      { scanId: SCAN, redo: true }
    ])
  })

  it('refuses a start for an id that is not a UUID or a redo that is not true or false, without starting', async () => {
    for (const bad of [undefined, 'x', { scanId: '../x' }]) {
      expect(await call('scanner:start', bad)).toEqual({ ok: false, error: SCAN_NOT_FOUND })
    }
    expect(await call('scanner:start', { scanId: SCAN, redo: 'yes' })).toEqual({
      ok: false,
      error: 'That request could not be understood.'
    })
    expect(started).toEqual([])
  })

  it('hands back the plain reply of a second start while reading', async () => {
    startReply = { ok: false, error: READING_ALREADY_RUNNING }
    expect(await call('scanner:start', { scanId: SCAN })).toEqual({ ok: false, error: READING_ALREADY_RUNNING })
  })

  it('does not reject when the runner throws', async () => {
    startReply = new Error('SECRET path /home/bar')
    expect(await call('scanner:start', { scanId: SCAN })).toEqual({ ok: false, error: READING_NOT_STARTED })
  })

  it('stops the reading', async () => {
    expect(await call('scanner:stop')).toEqual({ ok: true })
    expect(stops).toBe(1)
  })

  it('gives the result of a scan by its id, and refuses anything else', async () => {
    expect(await call('scanner:result', { scanId: SCAN })).toMatchObject({ ok: true, result: { startedAt: SCAN } })
    expect(await call('scanner:result', { scanId: 'nope' })).toEqual({ ok: false, error: SCAN_NOT_FOUND })
    expect(await call('scanner:result')).toEqual({ ok: false, error: SCAN_NOT_FOUND })
  })
})

describe('sendScanProgress', () => {
  const event: ScanProgress = { type: 'end', scanId: 's', reason: 'done', message: 'All the lines are read.' }

  it('sends the event to the window, on the progress channel only', () => {
    const sent: unknown[][] = []
    const win = { isDestroyed: () => false, webContents: { isDestroyed: () => false, send: (...a: unknown[]) => sent.push(a) } }
    sendScanProgress(() => win as never)(event)
    expect(sent).toEqual([['scanner:progress', event]])
  })

  it('does nothing when there is no window or it is closing', () => {
    expect(() => sendScanProgress(() => null)(event)).not.toThrow()
    const sent: unknown[][] = []
    const gone = { isDestroyed: () => true, webContents: { isDestroyed: () => false, send: (...a: unknown[]) => sent.push(a) } }
    sendScanProgress(() => gone as never)(event)
    expect(sent).toEqual([])
  })
})

describe('songs:remove IPC', () => {
  let root: string
  let songsFolder: string

  beforeEach(() => {
    handlers.clear()
    root = mkdtempSync(join(tmpdir(), 'remove-ipc-'))
    songsFolder = join(root, 'songs')
    registerSongsIpc({
      folder: songsFolder,
      scansFolder: join(root, 'scans'),
      chooseFile: async () => undefined,
      importFile: async () => ({ ok: false, error: 'no' })
    })
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  const call = async (channel: string, input?: unknown): Promise<unknown> => handlers.get(channel)!({}, input)

  it('removes the whole family when one of its songs is removed, and says true', async () => {
    const full = saveSong(songsFolder, sampleSong('Tune'))
    const melody = saveSong(songsFolder, { ...sampleSong('Tune'), level: 'melody', groupId: full.id })
    saveSong(songsFolder, sampleSong('Other'))
    expect(await call('songs:remove', melody.id)).toBe(true)
    expect((await call('songs:list')) as { title: string }[]).toMatchObject([{ title: 'Other' }])
  })

  it('says false for a song that is not there, and for a bad id', async () => {
    saveSong(songsFolder, sampleSong('Kept'))
    expect(await call('songs:remove', '6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6')).toBe(false)
    expect(await call('songs:remove', '../x')).toBe(false)
    expect(await call('songs:remove', undefined)).toBe(false)
    expect((await call('songs:list')) as unknown[]).toHaveLength(1)
  })
})

function sampleSong(title: string): Song {
  return {
    formatVersion: 1,
    id: 'importer-id',
    title,
    keyFifths: 0,
    measures: [{ index: 0, start: 0, timeSignature: { beats: 4, beatUnit: 4 } }],
    tempos: [{ start: 0, bpm: 100 }],
    notes: [{ id: 'n0', pitch: 60, start: 0, duration: 1, hand: 'right' }],
    source: { kind: 'midi', fileName: 'tune.mid' }
  }
}

describe('review IPC', () => {
  let root: string
  let scansFolder: string
  let songsFolder: string

  beforeEach(() => {
    handlers.clear()
    root = mkdtempSync(join(tmpdir(), 'review-ipc-'))
    scansFolder = join(root, 'scans')
    songsFolder = join(root, 'songs')
    registerScansIpc({ folder: scansFolder, chooseFiles: async () => undefined })
    registerSongsIpc({
      folder: songsFolder,
      scansFolder,
      chooseFile: async () => undefined,
      importFile: async () => ({ ok: false, error: 'no' })
    })
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  type Reply = Record<string, unknown>
  const call = async (channel: string, input?: unknown): Promise<Reply> => (await handlers.get(channel)!({}, input)) as Reply

  async function makeScan(): Promise<string> {
    const photo = join(root, 'photo.png')
    writeFileSync(photo, Buffer.from([0]))
    registerScansIpc({ folder: scansFolder, chooseFiles: async () => [photo] })
    return (await call('scan:choose')).scanId as string
  }

  function draft(): Draft {
    const reading = {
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
                  items: [
                    { kind: 'note', pitches: ['C4'], start: 0, duration: 2 },
                    { kind: 'note', pitches: ['E4'], start: 2, duration: 2, unsure: 'blurry' }
                  ]
                }
              ]
            }
          ]
        }
      ]
    } as LineReading
    return buildDraft([{ page: 1, line: 1, reading }], { id: 'scan-1', title: 'Read title', fileName: 'scan.pdf' })
  }

  it('saves the draft the screen sends and gives it back', async () => {
    const scanId = await makeScan()
    expect(await call('scans:review', { scanId })).toEqual({ ok: true, draft: null })
    expect(await call('scans:saveReview', { scanId, draft: draft() })).toEqual({ ok: true })
    expect(await call('scans:review', { scanId })).toEqual({ ok: true, draft: draft() })
  })

  it('refuses a bad scan id, a missing draft and a draft that is not valid', async () => {
    const scanId = await makeScan()
    expect(await call('scans:saveReview', { scanId: '../x', draft: draft() })).toEqual({
      ok: false,
      error: 'This scan could not be found.'
    })
    expect((await call('scans:saveReview', 'nonsense')).ok).toBe(false)
    expect((await call('scans:saveReview', { scanId })).ok).toBe(false)
    expect((await call('scans:saveReview', { scanId, draft: { ...draft(), song: {} } })).ok).toBe(false)
    expect(await call('scans:review', { scanId: '../x' })).toEqual({ ok: false, error: 'This scan could not be found.' })
    expect((await call('scans:review', undefined)).ok).toBe(false)
  })

  it('builds the song in the main process from the saved draft, with a new id and the sheet source', async () => {
    const scanId = await makeScan()
    const saved = draft()
    await call('scans:saveReview', { scanId, draft: saved })

    const reply = await call('songs:saveReviewed', { scanId, title: '  My tune ', composer: ' Me ' })
    expect(reply).toEqual({
      ok: true,
      song: { id: expect.any(String), title: 'My tune', composer: 'Me', noteCount: 2, level: 'full', groupId: expect.any(String), kind: 'sheet' }
    })

    const id = (reply.song as { id: string }).id
    expect(id).not.toBe(saved.song.id)
    expect(readdirSync(songsFolder)).toEqual([`${id}.json`])
    const file = JSON.parse(readFileSync(join(songsFolder, `${id}.json`), 'utf8')) as Record<string, unknown>
    expect(validateSong(file).ok).toBe(true)
    expect(file).toMatchObject({
      id,
      title: 'My tune',
      composer: 'Me',
      source: { kind: 'sheet', fileName: 'My tune' },
      notes: saved.song.notes.map((n) => ({ ...n }))
    })
  })

  it('tells onScanGone when the song is saved from a scan, and not when it could not be saved', async () => {
    const gone: string[] = []
    handlers.clear()
    registerScansIpc({ folder: scansFolder, chooseFiles: async () => undefined })
    registerSongsIpc({
      folder: songsFolder,
      scansFolder,
      chooseFile: async () => undefined,
      importFile: async () => ({ ok: false, error: 'no' }),
      onScanGone: (id) => void gone.push(id)
    })
    const scanId = await makeScan()
    expect((await call('songs:saveReviewed', { scanId, title: 'T' })).ok).toBe(false)
    expect(gone).toEqual([])
    await call('scans:saveReview', { scanId, draft: draft() })
    expect((await call('songs:saveReviewed', { scanId, title: 'T' })).ok).toBe(true)
    expect(gone).toEqual([scanId])
  })

  it('marks the scan finished when its song is saved, so it leaves the unfinished list', async () => {
    const scanId = await makeScan()
    await call('scan:save-pages', { scanId, pages: [{ ext: 'png', data: new Uint8Array([1]) }] })
    await call('scans:saveReview', { scanId, draft: draft() })
    expect(((await handlers.get('scans:list')!({})) as { id: string; step: string }[]).map((s) => [s.id, s.step])).toEqual([
      [scanId, 'check']
    ])
    expect((await call('songs:saveReviewed', { scanId, title: 'T' })).ok).toBe(true)
    expect((await handlers.get('scans:list')!({})) as unknown[]).toEqual([])
    // The scan itself is kept: the review can still be opened.
    expect(readdirSync(join(scansFolder, scanId))).toContain('review-draft.json')
  })

  it('does not mark the scan finished when the song could not be saved', async () => {
    const scanId = await makeScan()
    await call('scan:save-pages', { scanId, pages: [{ ext: 'png', data: new Uint8Array([1]) }] })
    expect((await call('songs:saveReviewed', { scanId, title: 'T' })).ok).toBe(false)
    expect(((await handlers.get('scans:list')!({})) as unknown[]).length).toBe(1)
  })

  it('keeps the unsure notes unsure in the saved song', async () => {
    const scanId = await makeScan()
    await call('scans:saveReview', { scanId, draft: draft() })
    const reply = await call('songs:saveReviewed', { scanId, title: 'T' })
    const id = (reply.song as { id: string }).id
    const file = JSON.parse(readFileSync(join(songsFolder, `${id}.json`), 'utf8')) as { notes: { confidence?: number }[] }
    expect(file.notes.some((n) => (n.confidence ?? 1) < 1)).toBe(true)
  })

  it('names an untitled song "Scanned sheet" and leaves out a blank composer', async () => {
    const scanId = await makeScan()
    await call('scans:saveReview', { scanId, draft: draft() })
    const reply = await call('songs:saveReviewed', { scanId, title: '   ', composer: '  ' })
    expect(reply).toEqual({
      ok: true,
      song: { id: expect.any(String), title: 'Scanned sheet', noteCount: 2, level: 'full', groupId: expect.any(String), kind: 'sheet' }
    })
    const id = (reply.song as { id: string }).id
    const file = JSON.parse(readFileSync(join(songsFolder, `${id}.json`), 'utf8')) as Record<string, unknown>
    expect(file.source).toEqual({ kind: 'sheet', fileName: 'Scanned sheet' })
    expect('composer' in file).toBe(false)
  })

  it('gives a song from a video scan the video source from its marker, and a plain title when it has none', async () => {
    const scanId = await makeScan()
    await call('scans:saveReview', { scanId, draft: draft() })
    await saveVideoMarker(scansFolder, scanId, { url: 'https://youtu.be/abc', fileName: 'clip.mp4' })
    const reply = await call('songs:saveReviewed', { scanId, title: '   ' })
    expect(reply).toMatchObject({ ok: true, song: { title: 'Video song', kind: 'video' } })
    const id = (reply.song as { id: string }).id
    const file = JSON.parse(readFileSync(join(songsFolder, `${id}.json`), 'utf8')) as Record<string, unknown>
    expect(file.source).toEqual({ kind: 'video', url: 'https://youtu.be/abc', fileName: 'clip.mp4' })
    expect(validateSong(file).ok).toBe(true)
  })

  it('saves a new song each time, and never changes the saved draft', async () => {
    const scanId = await makeScan()
    await call('scans:saveReview', { scanId, draft: draft() })
    await call('songs:saveReviewed', { scanId, title: 'A' })
    await call('songs:saveReviewed', { scanId, title: 'B' })
    expect(readdirSync(songsFolder)).toHaveLength(2)
    expect(await call('scans:review', { scanId })).toEqual({ ok: true, draft: draft() })
  })

  it('refuses when there is no saved draft, and writes no song', async () => {
    const scanId = await makeScan()
    const reply = await call('songs:saveReviewed', { scanId, title: 'T' })
    expect(reply.ok).toBe(false)
    expect(typeof reply.error).toBe('string')
    expect(readdirSync(root)).not.toContain('songs')
  })

  it('refuses a bad request: scan id, title and composer must be what they say', async () => {
    const scanId = await makeScan()
    await call('scans:saveReview', { scanId, draft: draft() })
    const bad: unknown[] = [
      undefined,
      'x',
      { scanId: '../x', title: 'T' },
      { scanId, title: 7 },
      { scanId },
      { scanId, title: 'T', composer: 5 },
      { scanId, title: 'x'.repeat(201) },
      { scanId, title: 'T', composer: 'x'.repeat(201) }
    ]
    for (const input of bad) expect((await call('songs:saveReviewed', input)).ok).toBe(false)
    expect(readdirSync(root)).not.toContain('songs')
  })

  it('ignores a path in the request: the song only ever goes to the songs folder', async () => {
    const scanId = await makeScan()
    await call('scans:saveReview', { scanId, draft: draft() })
    const elsewhere = join(root, 'elsewhere')
    const reply = await call('songs:saveReviewed', { scanId, title: 'T', path: elsewhere, folder: elsewhere })
    expect(reply.ok).toBe(true)
    expect(readdirSync(root).sort()).toEqual(['photo.png', 'scans', 'songs'])
  })

  it('never lets a draft put the song into a family: only the main process sets groupId and level', async () => {
    const scanId = await makeScan()
    const saved = draft()
    const sneaky = {
      ...saved,
      song: { ...saved.song, groupId: '6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6', level: 'melody' }
    }
    expect(await call('scans:saveReview', { scanId, draft: sneaky })).toEqual({ ok: true })
    const reply = await call('songs:saveReviewed', { scanId, title: 'T' })
    expect(reply).toMatchObject({ ok: true, song: { level: 'full' } })
    const id = (reply.song as { id: string }).id
    expect((reply.song as { groupId: string }).groupId).toBe(id)
    const file = JSON.parse(readFileSync(join(songsFolder, `${id}.json`), 'utf8')) as Record<string, unknown>
    expect('groupId' in file).toBe(false)
    expect('level' in file).toBe(false)
  })
})

describe('simplify IPC', () => {
  const SONG = '6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6'
  type Reply = Record<string, unknown>
  const call = async (channel: string, input?: unknown): Promise<Reply> => (await handlers.get(channel)!({}, input)) as Reply

  let started: string[]
  let stops: number
  let startReply: unknown
  let statusReply: unknown
  let runner: SimplifyRunner

  beforeEach(() => {
    handlers.clear()
    started = []
    stops = 0
    startReply = { ok: true, levels: ['melody', 'melody-bass'] }
    statusReply = { running: false }
    runner = {
      start: async (songId) => {
        started.push(songId)
        if (startReply instanceof Error) throw startReply
        return startReply as never
      },
      stop: () => {
        stops++
      },
      status: () => statusReply as never,
      running: () => false,
      whenIdle: async () => undefined,
      cleanupNow: () => undefined
    }
    registerSimplifyIpc({ runner })
  })

  it('starts a run with the song id only', async () => {
    expect(await call('simplify:start', { songId: SONG })).toEqual({ ok: true, levels: ['melody', 'melody-bass'] })
    expect(await call('simplify:start', { songId: SONG, path: '/etc', text: 'x', model: 'haiku', level: 'melody' })).toEqual({
      ok: true,
      levels: ['melody', 'melody-bass']
    })
    expect(started).toEqual([SONG, SONG])
  })

  it('refuses anything that is not a song id, without starting', async () => {
    for (const bad of [undefined, 'x', { songId: '../x' }, { songId: 5 }, { songId: `${SONG}/..` }, []]) {
      expect((await call('simplify:start', bad)).ok).toBe(false)
    }
    expect(started).toEqual([])
  })

  it('hands back the plain reply of a second start while a run goes on', async () => {
    startReply = { ok: false, error: SIMPLIFY_ALREADY_RUNNING }
    expect(await call('simplify:start', { songId: SONG })).toEqual({ ok: false, error: SIMPLIFY_ALREADY_RUNNING })
  })

  it('does not reject, and does not leak the error, when the runner throws', async () => {
    startReply = new Error('SECRET path /home/bar')
    expect(await call('simplify:start', { songId: SONG })).toEqual({ ok: false, error: SIMPLIFY_NOT_STARTED })
  })

  it('stops the run', async () => {
    expect(await call('simplify:stop')).toEqual({ ok: true })
    expect(stops).toBe(1)
  })

  it('tells the state of the run, and takes no input for it', async () => {
    expect(await call('simplify:status')).toEqual({ running: false })
    statusReply = { running: true, songId: SONG, level: 'melody', position: 1, total: 2 }
    expect(await call('simplify:status', { songId: '../x' })).toEqual(statusReply)
  })
})

describe('sendSimplifyProgress', () => {
  const event: SimplifyProgress = { type: 'end', songId: 's', reason: 'done', message: 'Done.' }

  it('sends the event to the window, on the simplify channel only', () => {
    const sent: unknown[][] = []
    const win = { isDestroyed: () => false, webContents: { isDestroyed: () => false, send: (...a: unknown[]) => sent.push(a) } }
    sendSimplifyProgress(() => win as never)(event)
    expect(sent).toEqual([['simplify:progress', event]])
  })

  it('does nothing when there is no window or it is closing', () => {
    expect(() => sendSimplifyProgress(() => null)(event)).not.toThrow()
    const sent: unknown[][] = []
    const gone = { isDestroyed: () => true, webContents: { isDestroyed: () => false, send: (...a: unknown[]) => sent.push(a) } }
    sendSimplifyProgress(() => gone as never)(event)
    expect(sent).toEqual([])
  })
})
