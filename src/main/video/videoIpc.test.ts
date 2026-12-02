import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrowserWindow, Dialog, IpcMain } from 'electron'
import type { Helper, RequestOptions } from '../helper/helperProcess'
import { draftFromVideoSong } from '../../shared/videoDraft'
import { songFromVideoNotes } from '../../shared/videoSong'
import { readReviewDraft, readVideoSource, listUnfinishedScans } from '../scanStore'
import { DEFAULT_VIDEO_TITLE, VIDEO_BAD_CALIBRATION, VIDEO_BAD_ID, VIDEO_BAD_TIME, VIDEO_BAD_URL, VIDEO_BUSY } from '../../shared/video'
import { registerVideoIpc } from './videoIpc'

type Reply = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
type Handler = (event: unknown, input?: unknown) => Promise<Reply>

const CALIBRATION = {
  keyboard: { left: 10, right: 1270, top: 500, bottom: 700 },
  firstPitch: 21,
  lastPitch: 108,
  hands: { right: [255, 128, 0], left: [0, 128, 255] }
}
const UNKNOWN_ID = '9d8c7b6a-1111-4222-8333-444455556666'

type RequestFn = (cmd: string, args: Record<string, unknown>, options?: RequestOptions) => Promise<unknown>

let userData: string
let handlers: Map<string, Handler>
let request: ReturnType<typeof vi.fn<RequestFn>>
let stop: ReturnType<typeof vi.fn<() => Promise<void>>>
let helperMade: number
let showOpenDialog: ReturnType<typeof vi.fn>
let sent: Array<[string, unknown]>
let windowAvailable: boolean

function call(channel: string, input?: unknown): Promise<Reply> {
  const handler = handlers.get(channel)
  if (!handler) throw new Error(`no handler for ${channel}`)
  return handler({}, input)
}

async function pickVideo(path = join(userData, 'clip.mp4')): Promise<string> {
  showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [path] })
  const reply = await call('video:pick')
  expect(reply.ok).toBe(true)
  return reply.videoId as string
}

beforeEach(() => {
  userData = mkdtempSync(join(tmpdir(), 'video-ipc-'))
  handlers = new Map()
  request = vi.fn<RequestFn>()
  stop = vi.fn(async () => {})
  helperMade = 0
  showOpenDialog = vi.fn()
  sent = []
  windowAvailable = true
  register()
})

// Registers the channels again, as the app does at start. `e2eFile` is the end-to-end test file, if any.
function register(e2eFile?: string): void {
  handlers = new Map()
  const helper: Helper = {
    request: (cmd, args, options) => request(cmd, args, options),
    stop: () => stop(),
    isRunning: () => false
  }
  const win = {
    isDestroyed: () => false,
    webContents: { isDestroyed: () => false, send: (channel: string, payload: unknown) => sent.push([channel, payload]) }
  }
  registerVideoIpc({ handle: (channel: string, fn: Handler) => handlers.set(channel, fn) } as unknown as IpcMain, {
    dialog: { showOpenDialog } as unknown as Dialog,
    getWindow: () => (windowAvailable ? (win as unknown as BrowserWindow) : null),
    helper: () => {
      helperMade++
      return helper
    },
    userData,
    ...(e2eFile === undefined ? {} : { e2eFile })
  })
}

afterEach(() => {
  rmSync(userData, { recursive: true, force: true })
})

describe('registration', () => {
  it('registers the seven channels and does not make the helper yet', () => {
    expect([...handlers.keys()].sort()).toEqual([
      'video:cancel',
      'video:download',
      'video:frame',
      'video:pick',
      'video:probe',
      'video:saveDraft',
      'video:scan'
    ])
    expect(helperMade).toBe(0)
  })

  it('makes the helper only on the first request and keeps it', async () => {
    const id = await pickVideo()
    request.mockResolvedValue({ width: 1, height: 1, fps: 30, frameCount: 30, durationS: 1 })
    await call('video:probe', { videoId: id })
    await call('video:probe', { videoId: id })
    expect(helperMade).toBe(1)
  })
})

describe('video:pick', () => {
  it('answers cancelled when Bar closes the dialog', async () => {
    showOpenDialog.mockResolvedValueOnce({ canceled: true, filePaths: [] })
    expect(await call('video:pick')).toEqual({ ok: false, cancelled: true })
  })

  it('offers one video file of the four types and gives back an id and a name, not the path', async () => {
    const path = join(userData, 'My Song.mp4')
    showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [path] })
    const reply = await call('video:pick')
    const options = showOpenDialog.mock.calls[0].at(-1)
    expect(options.properties).toEqual(['openFile'])
    expect(options.filters[0].extensions).toEqual(['mp4', 'mkv', 'webm', 'mov'])
    expect(reply).toEqual({ ok: true, videoId: expect.stringMatching(/^[0-9a-f-]{36}$/), name: 'My Song.mp4' })
    expect(JSON.stringify(reply)).not.toContain(userData)
  })

  it('refuses a file of another type', async () => {
    showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [join(userData, 'run.exe')] })
    const reply = await call('video:pick')
    expect(reply.ok).toBe(false)
    expect(reply.error).toBe('Pick a video file (mp4, mkv, webm or mov).')
  })

  it('works with no window', async () => {
    windowAvailable = false
    showOpenDialog.mockResolvedValueOnce({ canceled: true, filePaths: [] })
    expect(await call('video:pick')).toEqual({ ok: false, cancelled: true })
    expect(showOpenDialog.mock.calls[0]).toHaveLength(1)
  })
})

describe('video:pick with the test file (end-to-end tests only)', () => {
  it('returns that file without opening the dialog, as an id and a name', async () => {
    const path = join(userData, 'demo.mp4')
    writeFileSync(path, 'x')
    register(path)
    const reply = await call('video:pick')
    expect(reply).toEqual({ ok: true, videoId: expect.stringMatching(/^[0-9a-f-]{36}$/), name: 'demo.mp4' })
    expect(showOpenDialog).not.toHaveBeenCalled()
    // The id is known to the store, so the other channels accept it.
    request.mockResolvedValue({ width: 1, height: 1, fps: 30, frameCount: 30, durationS: 1 })
    expect((await call('video:probe', { videoId: reply.videoId })).ok).toBe(true)
    expect(request.mock.calls[0][1]).toEqual({ path })
  })

  it('refuses a file that is not there', async () => {
    register(join(userData, 'missing.mp4'))
    const reply = await call('video:pick')
    expect(reply.ok).toBe(false)
    expect(showOpenDialog).not.toHaveBeenCalled()
  })

  it('refuses a file of another type, and a path that is not absolute', async () => {
    const exe = join(userData, 'run.exe')
    writeFileSync(exe, 'x')
    register(exe)
    expect((await call('video:pick')).error).toBe('Pick a video file (mp4, mkv, webm or mov).')
    register('demo.mp4')
    expect((await call('video:pick')).ok).toBe(false)
    expect(showOpenDialog).not.toHaveBeenCalled()
  })

  it('shows the dialog as usual when no test file is given', async () => {
    showOpenDialog.mockResolvedValueOnce({ canceled: true, filePaths: [] })
    expect(await call('video:pick')).toEqual({ ok: false, cancelled: true })
    expect(showOpenDialog).toHaveBeenCalledTimes(1)
  })
})

describe('video:download', () => {
  it('refuses a link that is not YouTube without starting the helper', async () => {
    for (const input of [{ url: 'https://evil.example/x' }, { url: 5 }, {}, null, 'https://youtu.be/a']) {
      expect(await call('video:download', input)).toEqual({ ok: false, error: VIDEO_BAD_URL })
    }
    expect(helperMade).toBe(0)
  })

  it('downloads into the app video folder and answers with an id', async () => {
    const file = join(userData, 'videos', 'abc123.mp4')
    request.mockImplementation(async (_cmd, _args, options) => {
      options?.onProgress?.(0.5, 'Downloading')
      return { path: file, id: 'abc123', title: 'A tune' }
    })
    const reply = await call('video:download', { url: 'https://youtu.be/abc123' })
    expect(request.mock.calls[0][0]).toBe('download')
    expect(request.mock.calls[0][1]).toEqual({ url: 'https://youtu.be/abc123', outDir: join(userData, 'videos') })
    expect(reply).toEqual({ ok: true, videoId: expect.stringMatching(/^[0-9a-f-]{36}$/), title: 'A tune' })
    expect(sent).toEqual([['video:progress', { progress: 0.5, note: 'Downloading' }]])
  })

  it('does not trust a path outside the video folder', async () => {
    request.mockResolvedValue({ path: join(userData, 'songs', 'x.mp4'), id: 'x', title: '' })
    const reply = await call('video:download', { url: 'https://youtu.be/abc123' })
    expect(reply.ok).toBe(false)
  })

  it('passes a plain helper sentence through', async () => {
    request.mockRejectedValue(new Error('The video could not be downloaded. Check your internet connection.'))
    expect(await call('video:download', { url: 'https://youtu.be/abc123' })).toEqual({
      ok: false,
      error: 'The video could not be downloaded. Check your internet connection.'
    })
  })
})

describe('video:probe', () => {
  it('refuses a bad or unknown id without asking the helper', async () => {
    for (const input of [{ videoId: '/etc/passwd' }, { videoId: UNKNOWN_ID }, {}, null, undefined]) {
      expect(await call('video:probe', input)).toEqual({ ok: false, error: VIDEO_BAD_ID })
    }
    expect(request).not.toHaveBeenCalled()
  })

  it('gives the helper the real path and returns the numbers', async () => {
    const path = join(userData, 'clip.mp4')
    const id = await pickVideo(path)
    request.mockResolvedValue({ width: 1280, height: 720, fps: 30, frameCount: 300, durationS: 10 })
    const reply = await call('video:probe', { videoId: id })
    expect(request.mock.calls[0][0]).toBe('probe')
    expect(request.mock.calls[0][1]).toEqual({ path })
    expect(reply).toEqual({ ok: true, width: 1280, height: 720, fps: 30, frameCount: 300, durationS: 10 })
  })

  it('refuses an answer that is not numbers', async () => {
    const id = await pickVideo()
    request.mockResolvedValue({ width: 'wide' })
    expect((await call('video:probe', { videoId: id })).ok).toBe(false)
  })
})

describe('video:frame', () => {
  it('refuses a bad time', async () => {
    const id = await pickVideo()
    for (const timeS of [-1, NaN, Infinity, '3', undefined, 1e9]) {
      expect(await call('video:frame', { videoId: id, timeS })).toEqual({ ok: false, error: VIDEO_BAD_TIME })
    }
    expect(request).not.toHaveBeenCalled()
  })

  it('reads the JPEG the helper wrote and deletes it', async () => {
    const id = await pickVideo()
    let written = ''
    request.mockImplementation(async (_cmd, args) => {
      written = args.out as string
      writeFileSync(written, Buffer.from([0xff, 0xd8, 1, 2, 3]))
      return { width: 1280, height: 720, scale: 0.5 }
    })
    const reply = await call('video:frame', { videoId: id, timeS: 2.5 })
    expect(request.mock.calls[0][0]).toBe('frame')
    expect(request.mock.calls[0][1]).toMatchObject({ path: join(userData, 'clip.mp4'), timeS: 2.5 })
    expect(written.startsWith(join(userData, 'video-tmp'))).toBe(true)
    expect(written.endsWith('.jpg')).toBe(true)
    expect(reply.ok).toBe(true)
    expect(Array.from(reply.data as Uint8Array)).toEqual([0xff, 0xd8, 1, 2, 3])
    expect(reply).toMatchObject({ width: 1280, height: 720, scale: 0.5 })
    expect(existsSync(written)).toBe(false)
  })

  it('deletes the temp file when the helper fails after writing it', async () => {
    const id = await pickVideo()
    let written = ''
    request.mockImplementation(async (_cmd, args) => {
      written = args.out as string
      writeFileSync(written, 'x')
      throw new Error('That time is past the end of the video.')
    })
    expect(await call('video:frame', { videoId: id, timeS: 99 })).toEqual({
      ok: false,
      error: 'That time is past the end of the video.'
    })
    expect(existsSync(written)).toBe(false)
  })

  it('says so when the helper wrote no picture', async () => {
    const id = await pickVideo()
    request.mockResolvedValue({ width: 10, height: 10, scale: 1 })
    expect(await call('video:frame', { videoId: id, timeS: 1 })).toEqual({
      ok: false,
      error: 'The picture could not be read.'
    })
    expect(readdirSync(join(userData, 'video-tmp'))).toEqual([])
  })
})

describe('video:scan', () => {
  it('refuses a bad id or calibration without asking the helper', async () => {
    const id = await pickVideo()
    expect(await call('video:scan', { videoId: UNKNOWN_ID, calibration: CALIBRATION })).toEqual({
      ok: false,
      error: VIDEO_BAD_ID
    })
    const bad = { ...CALIBRATION, firstPitch: 5 }
    expect(await call('video:scan', { videoId: id, calibration: bad })).toEqual({
      ok: false,
      error: VIDEO_BAD_CALIBRATION
    })
    expect(request).not.toHaveBeenCalled()
  })

  it('sends the checked calibration, forwards progress with the id and returns the notes', async () => {
    const id = await pickVideo()
    const notes = [
      { pitch: 60, startS: 0.5, endS: 1, hand: 'right' },
      { pitch: 48, startS: 1, endS: 2, hand: 'left' }
    ]
    request.mockImplementation(async (_cmd, _args, options) => {
      options?.onProgress?.(0.25, 'Reading')
      return { notes }
    })
    const reply = await call('video:scan', { videoId: id, calibration: { ...CALIBRATION, extra: 1 } })
    expect(request.mock.calls[0][0]).toBe('scan')
    expect(request.mock.calls[0][1]).toEqual({ path: join(userData, 'clip.mp4'), calibration: CALIBRATION })
    expect(reply).toEqual({ ok: true, notes })
    expect(sent).toEqual([['video:progress', { videoId: id, progress: 0.25, note: 'Reading' }]])
  })

  it('refuses notes the helper got wrong', async () => {
    const id = await pickVideo()
    request.mockResolvedValue({ notes: [{ pitch: 300, startS: 0, endS: 1, hand: 'right' }] })
    expect((await call('video:scan', { videoId: id, calibration: CALIBRATION })).ok).toBe(false)
    request.mockResolvedValue({ notes: [{ pitch: 60, startS: 0, endS: 1, hand: 'middle' }] })
    expect((await call('video:scan', { videoId: id, calibration: CALIBRATION })).ok).toBe(false)
    request.mockResolvedValue({ notes: 'many' })
    expect((await call('video:scan', { videoId: id, calibration: CALIBRATION })).ok).toBe(false)
  })

  it('does not fail when there is no window for progress', async () => {
    const id = await pickVideo()
    windowAvailable = false
    request.mockImplementation(async (_cmd, _args, options) => {
      options?.onProgress?.(0.5)
      return { notes: [] }
    })
    expect(await call('video:scan', { videoId: id, calibration: CALIBRATION })).toEqual({ ok: true, notes: [] })
  })
})

describe('one job at a time', () => {
  it('turns a second job away while the first runs, then allows one again', async () => {
    const id = await pickVideo()
    let finish: (v: unknown) => void = () => {}
    request.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)))
    const first = call('video:scan', { videoId: id, calibration: CALIBRATION })
    expect(await call('video:probe', { videoId: id })).toEqual({ ok: false, error: VIDEO_BUSY })
    expect(await call('video:download', { url: 'https://youtu.be/abc123' })).toEqual({ ok: false, error: VIDEO_BUSY })
    finish({ notes: [] })
    expect((await first).ok).toBe(true)
    request.mockResolvedValueOnce({ width: 1, height: 1, fps: 1, frameCount: 1, durationS: 1 })
    expect((await call('video:probe', { videoId: id })).ok).toBe(true)
  })

  it('allows a job again after a failed one', async () => {
    const id = await pickVideo()
    request.mockRejectedValueOnce(new Error('That file could not be read as a video.'))
    expect((await call('video:probe', { videoId: id })).ok).toBe(false)
    request.mockResolvedValueOnce({ width: 1, height: 1, fps: 1, frameCount: 1, durationS: 1 })
    expect((await call('video:probe', { videoId: id })).ok).toBe(true)
  })
})

describe('video:cancel', () => {
  it('stops the helper, ends the running job with a plain sentence, and lets the next job start', async () => {
    const id = await pickVideo()
    let fail: (e: Error) => void = () => {}
    request.mockImplementationOnce(() => new Promise((_resolve, reject) => (fail = reject)))
    const running = call('video:scan', { videoId: id, calibration: CALIBRATION })
    stop.mockImplementationOnce(async () => fail(new Error('The video helper stopped before it could answer.')))
    expect(await call('video:cancel')).toEqual({ ok: true })
    expect(stop).toHaveBeenCalledTimes(1)
    expect(await running).toEqual({ ok: false, error: 'The video job was cancelled.' })
    request.mockResolvedValueOnce({ notes: [] })
    expect((await call('video:scan', { videoId: id, calibration: CALIBRATION })).ok).toBe(true)
  })

  it('is harmless when nothing is running and does not make the helper', async () => {
    expect(await call('video:cancel')).toEqual({ ok: true })
    expect(helperMade).toBe(0)
  })
})

describe('video:saveDraft', () => {
  const scansFolder = (): string => join(userData, 'scans')
  const draftOf = () =>
    draftFromVideoSong(
      songFromVideoNotes(
        [
          { pitch: 60, startS: 0, endS: 0.5, hand: 'right' },
          { pitch: 48, startS: 0.6, endS: 1.1, hand: 'left' }
        ],
        { title: 'Read title', source: { kind: 'video', fileName: 'a.mp4' } }
      ).song
    )

  it('makes a scan with the draft and the video marker, and gives its id', async () => {
    const reply = await call('video:saveDraft', {
      title: '  My tune ',
      draft: draftOf(),
      source: { fileName: 'clip.mp4' }
    })
    expect(reply).toEqual({ ok: true, scanId: expect.any(String) })
    const scanId = reply.scanId as string
    expect(await readVideoSource(scansFolder(), scanId)).toEqual({ fileName: 'clip.mp4' })
    const saved = await readReviewDraft(scansFolder(), scanId)
    expect(saved).toMatchObject({ ok: true, video: true, draft: { song: { title: 'My tune' } } })
    expect(await listUnfinishedScans(scansFolder())).toMatchObject([
      { id: scanId, title: 'My tune', step: 'check', video: true }
    ])
  })

  it('uses a plain title when the title is blank', async () => {
    const reply = await call('video:saveDraft', { title: '   ', draft: draftOf(), source: { fileName: 'a.mp4' } })
    expect(reply.ok).toBe(true)
    const saved = await readReviewDraft(scansFolder(), reply.scanId as string)
    expect(saved.ok && saved.draft?.song.title).toBe(DEFAULT_VIDEO_TITLE)
  })

  it('writes the source into the song, so the saved song says it came from a video', async () => {
    const reply = await call('video:saveDraft', {
      title: 'T',
      draft: draftOf(),
      source: { url: 'https://youtu.be/abc' }
    })
    const saved = await readReviewDraft(scansFolder(), reply.scanId as string)
    expect(saved.ok && saved.draft?.song.source).toEqual({ kind: 'video', url: 'https://youtu.be/abc' })
  })

  it('refuses bad input and leaves no scan folder behind', async () => {
    const good = { title: 'T', draft: draftOf(), source: { fileName: 'a.mp4' } }
    const bad: unknown[] = [
      undefined,
      'nonsense',
      { ...good, title: 5 },
      { ...good, title: 'x'.repeat(201) },
      { ...good, draft: undefined },
      { ...good, draft: { ...good.draft, song: {} } },
      { ...good, source: 'x' },
      { ...good, source: {} },
      { ...good, source: { fileName: 'x'.repeat(501) } },
      { ...good, source: undefined }
    ]
    for (const input of bad) expect((await call('video:saveDraft', input)).ok).toBe(false)
    expect(existsSync(scansFolder()) ? readdirSync(scansFolder()) : []).toEqual([])
  })

  it('does not need the helper', async () => {
    await call('video:saveDraft', { title: 'T', draft: draftOf(), source: { fileName: 'a.mp4' } })
    expect(helperMade).toBe(0)
  })
})
