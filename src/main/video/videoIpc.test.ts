import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrowserWindow, Dialog, IpcMain } from 'electron'
import type { Helper, RequestOptions } from '../helper/helperProcess'
import { draftFromVideoSong } from '../../shared/videoDraft'
import { songFromVideoNotes } from '../../shared/videoSong'
import { scanNotes } from '../../shared/videoFixtures'
import { readReviewDraft, readVideoSource, listUnfinishedScans } from '../scanStore'
import { DEFAULT_VIDEO_TITLE, VIDEO_BAD_CALIBRATION, VIDEO_BAD_ID, VIDEO_BAD_TIME, VIDEO_BAD_URL, VIDEO_BUSY } from '../../shared/video'
import { VIDEO_NOT_AVAILABLE } from '../../shared/video'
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
let control: ReturnType<typeof registerVideoIpc>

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

beforeEach(async () => {
  userData = mkdtempSync(join(tmpdir(), 'video-ipc-'))
  handlers = new Map()
  request = vi.fn<RequestFn>()
  stop = vi.fn(async () => {})
  helperMade = 0
  showOpenDialog = vi.fn()
  sent = []
  windowAvailable = true
  register()
  // The start-up clean-up must be over before a test writes into videos/ or video-tmp/.
  await control.ready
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
  control = registerVideoIpc({ handle: (channel: string, fn: Handler) => handlers.set(channel, fn) } as unknown as IpcMain, {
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
  it('gives back a ready promise that ends when the start-up clean-up is done', async () => {
    mkdirSync(join(userData, 'videos'), { recursive: true })
    writeFileSync(join(userData, 'videos', 'old.mp4'), 'x')
    register()
    expect(control.ready).toBeInstanceOf(Promise)
    await control.ready
    expect(readdirSync(join(userData, 'videos'))).toEqual([])
  })

  it('registers the ten channels and does not make the helper yet', () => {
    expect([...handlers.keys()].sort()).toEqual([
      'video:cancel',
      'video:details',
      'video:download',
      'video:frame',
      'video:frameForScan',
      'video:pick',
      'video:probe',
      'video:saveDraft',
      'video:saveSettings',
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
    expect(reply.error).toBe('Choose a video file (mp4, mkv, webm or mov).')
  })

  it('refuses a file inside the app video folders, so the start-up clean can never delete a file Bar picked', async () => {
    const sentence = 'That file is inside the PianoLearner video folders. Choose a video from another folder.'
    for (const inside of [
      join(userData, 'videos', 'a.mp4'),
      join(userData, 'video-tmp', 'a.mp4'),
      join(userData, 'videos', 'deep', 'a.mp4'),
      join(userData, 'other', '..', 'videos', 'a.mp4')
    ]) {
      showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [inside] })
      expect(await call('video:pick')).toEqual({ ok: false, error: sentence })
    }
    // A neighbour with a similar name is fine.
    showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [join(userData, 'videos-mine', 'a.mp4')] })
    expect((await call('video:pick')).ok).toBe(true)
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
    expect((await call('video:pick')).error).toBe('Choose a video file (mp4, mkv, webm or mov).')
    register('demo.mp4')
    expect((await call('video:pick')).ok).toBe(false)
    expect(showOpenDialog).not.toHaveBeenCalled()
  })

  it('refuses a test file inside the app video folders too', async () => {
    const path = join(userData, 'videos', 'demo.mp4')
    mkdirSync(join(userData, 'videos'), { recursive: true })
    writeFileSync(path, 'x')
    register(path)
    expect((await call('video:pick')).ok).toBe(false)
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
      error: 'The picture could not be read. Try another time in the video.'
    })
    expect(readdirSync(join(userData, 'video-tmp'))).toEqual([])
  })
})

describe('video:frame queue', () => {
  it('waits for a running job and then runs, and never answers busy', async () => {
    const id = await pickVideo()
    let finishScan: (v: unknown) => void = () => {}
    request.mockImplementationOnce(() => new Promise((resolve) => (finishScan = resolve)))
    const scan = call('video:scan', { videoId: id, calibration: CALIBRATION })
    request.mockImplementationOnce(async (_cmd, args) => {
      writeFileSync(args.out as string, Buffer.from([1, 2]))
      return { width: 4, height: 4, scale: 1 }
    })
    const first = call('video:frame', { videoId: id, timeS: 1 })
    const second = call('video:frame', { videoId: id, timeS: 2 })
    await new Promise((r) => setTimeout(r, 20))
    expect(request).toHaveBeenCalledTimes(1)
    request.mockImplementationOnce(async (_cmd, args) => {
      writeFileSync(args.out as string, Buffer.from([3]))
      return { width: 4, height: 4, scale: 1 }
    })
    finishScan({ notes: [] })
    expect((await scan).ok).toBe(true)
    const [a, b] = await Promise.all([first, second])
    expect(a.ok).toBe(true)
    expect(b.ok).toBe(true)
    expect(request.mock.calls.map((c) => c[0])).toEqual(['scan', 'frame', 'frame'])
  })

  it('makes a scan wait for a picture that is being read, and runs it after, not busy', async () => {
    const id = await pickVideo()
    let finish: (v: unknown) => void = () => {}
    request.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)))
    const frame = call('video:frame', { videoId: id, timeS: 1 })
    await new Promise((r) => setTimeout(r, 20))
    request.mockResolvedValueOnce({ notes: [] })
    const scan = call('video:scan', { videoId: id, calibration: CALIBRATION })
    await new Promise((r) => setTimeout(r, 20))
    expect(request.mock.calls.map((c) => c[0])).toEqual(['frame'])
    finish({ width: 1, height: 1, scale: 1 })
    await frame
    expect(await scan).toEqual({ ok: true, notes: [] })
    expect(request.mock.calls.map((c) => c[0])).toEqual(['frame', 'scan'])
  })
})

describe('start-up clean-up and file types', () => {
  it('removes old downloads and half-made pictures before the first download', async () => {
    mkdirSync(join(userData, 'videos'), { recursive: true })
    mkdirSync(join(userData, 'video-tmp'), { recursive: true })
    writeFileSync(join(userData, 'videos', 'old.mp4'), 'x')
    writeFileSync(join(userData, 'videos', 'old.mp4.part'), 'x')
    writeFileSync(join(userData, 'video-tmp', 'old.jpg'), 'x')
    register()
    let seen: string[] = []
    request.mockImplementation(async () => {
      seen = [...readdirSync(join(userData, 'videos')), ...readdirSync(join(userData, 'video-tmp'))]
      return { path: join(userData, 'videos', 'new.mp4'), title: 't' }
    })
    await call('video:download', { url: 'https://youtu.be/abc123' })
    expect(seen).toEqual([])
  })

  it('refuses a downloaded file that is not a video type', async () => {
    request.mockResolvedValue({ path: join(userData, 'videos', 'x.exe'), title: 't' })
    expect((await call('video:download', { url: 'https://youtu.be/abc123' })).ok).toBe(false)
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

  it('accepts 15000 notes and refuses more', async () => {
    const id = await pickVideo()
    const many = (n: number) => ({ notes: Array.from({ length: n }, () => ({ pitch: 60, startS: 0, endS: 1, hand: 'right' })) })
    request.mockResolvedValueOnce(many(15_000))
    expect((await call('video:scan', { videoId: id, calibration: CALIBRATION })).ok).toBe(true)
    request.mockResolvedValueOnce(many(15_001))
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
  it('says "Download stopped." when a download is stopped', async () => {
    let fail: (e: Error) => void = () => {}
    request.mockImplementationOnce(() => new Promise((_resolve, reject) => (fail = reject)))
    const running = call('video:download', { url: 'https://youtu.be/abc123' })
    await vi.waitFor(() => expect(request).toHaveBeenCalled())
    stop.mockImplementationOnce(async () => fail(new Error('The video reader stopped before it finished. Try again.')))
    expect(await call('video:cancel')).toEqual({ ok: true })
    expect(await running).toEqual({ ok: false, error: 'Download stopped.' })
  })

  it('stops the helper, ends the running job with a plain sentence, and lets the next job start', async () => {
    const id = await pickVideo()
    let fail: (e: Error) => void = () => {}
    request.mockImplementationOnce(() => new Promise((_resolve, reject) => (fail = reject)))
    const running = call('video:scan', { videoId: id, calibration: CALIBRATION })
    stop.mockImplementationOnce(async () => fail(new Error('The video reader stopped before it finished. Try again.')))
    expect(await call('video:cancel')).toEqual({ ok: true })
    expect(stop).toHaveBeenCalledTimes(1)
    expect(await running).toEqual({ ok: false, error: 'Reading stopped. Press Try again to start over.' })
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
    const videoId = await pickVideo(join(userData, 'clip.mp4'))
    const reply = await call('video:saveDraft', { videoId, title: '  My tune ', draft: draftOf() })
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
    const videoId = await pickVideo()
    const reply = await call('video:saveDraft', { videoId, title: '   ', draft: draftOf() })
    expect(reply.ok).toBe(true)
    const saved = await readReviewDraft(scansFolder(), reply.scanId as string)
    expect(saved.ok && saved.draft?.song.title).toBe(DEFAULT_VIDEO_TITLE)
  })

  it('builds the source from the video id, not from anything the screen sends', async () => {
    request.mockResolvedValue({ path: join(userData, 'videos', 'abc.mp4'), title: 'A tune' })
    const down = await call('video:download', { url: 'https://youtu.be/abc' })
    const reply = await call('video:saveDraft', {
      videoId: down.videoId,
      title: 'T',
      draft: draftOf(),
      source: { url: 'https://evil.example/x' }
    })
    const saved = await readReviewDraft(scansFolder(), reply.scanId as string)
    expect(saved.ok && saved.draft?.song.source).toEqual({ kind: 'video', url: 'https://youtu.be/abc' })
  })

  it('deletes a downloaded file once the draft is saved, but keeps a file Bar picked', async () => {
    mkdirSync(join(userData, 'videos'), { recursive: true })
    const file = join(userData, 'videos', 'abc.mp4')
    writeFileSync(file, 'x')
    request.mockResolvedValue({ path: file, title: 'A tune' })
    const down = await call('video:download', { url: 'https://youtu.be/abc' })
    const mine = join(userData, 'clip.mp4')
    writeFileSync(mine, 'x')
    const pickedId = await pickVideo(mine)
    expect((await call('video:saveDraft', { videoId: pickedId, title: 'T', draft: draftOf() })).ok).toBe(true)
    expect(existsSync(mine)).toBe(true)
    expect(existsSync(file)).toBe(true)
    expect((await call('video:saveDraft', { videoId: down.videoId, title: 'T', draft: draftOf() })).ok).toBe(true)
    expect(existsSync(file)).toBe(false)
    expect(await call('video:probe', { videoId: down.videoId })).toEqual({ ok: false, error: VIDEO_BAD_ID })
  })

  it('refuses bad input and leaves no scan folder behind', async () => {
    const videoId = await pickVideo()
    const good = { videoId, title: 'T', draft: draftOf() }
    const bad: unknown[] = [
      undefined,
      'nonsense',
      { ...good, title: 5 },
      { ...good, title: 'x'.repeat(201) },
      { ...good, draft: undefined },
      { ...good, draft: { ...good.draft, song: {} } },
      { ...good, videoId: 'nope' },
      { ...good, videoId: UNKNOWN_ID }
    ]
    for (const input of bad) expect((await call('video:saveDraft', input)).ok).toBe(false)
    expect(existsSync(scansFolder()) ? readdirSync(scansFolder()) : []).toEqual([])
  })

  it('does not need the helper', async () => {
    const videoId = await pickVideo()
    await call('video:saveDraft', { videoId, title: 'T', draft: draftOf() })
    expect(helperMade).toBe(0)
  })
})

describe('video:frameForScan (pictures on the review screen)', () => {
  const draftOf = () =>
    draftFromVideoSong(
      songFromVideoNotes(
        [
          { pitch: 60, startS: 0, endS: 0.5, hand: 'right' },
          { pitch: 48, startS: 0.6, endS: 1.1, hand: 'left' }
        ],
        { title: 'T', source: { kind: 'video', fileName: 'a.mp4' } }
      ).song
    )
  const BPM = draftOf().song.tempos[0].bpm
  const answerFrame = (): void => {
    request.mockImplementation(async (cmd, args) => {
      if (cmd === 'frame') {
        writeFileSync(args.out as string, Buffer.from([0xff, 0xd8, 0xff]))
        return { width: 640, height: 360, scale: 0.5 }
      }
      return {}
    })
  }
  async function saveWithTiming(path = join(userData, 'clip.mp4'), startS: number | null = 2): Promise<{ scanId: string; videoId: string }> {
    const videoId = await pickVideo(path)
    const reply = await call('video:saveDraft', { videoId, title: 'T', draft: draftOf(), ...(startS === null ? {} : { startS }) })
    expect(reply.ok).toBe(true)
    // The pictures kept in the background after a save are not what these tests are about.
    await control.settled()
    request.mockClear()
    return { scanId: reply.scanId as string, videoId }
  }

  it('gives the picture at a beat, using the time of beat 0 and the tempo of the saved song', async () => {
    const { scanId } = await saveWithTiming()
    answerFrame()
    const reply = await call('video:frameForScan', { scanId, beat: 8 })
    const wantS = 2 + (8 * 60) / BPM
    expect(reply).toEqual({ ok: true, data: new Uint8Array([0xff, 0xd8, 0xff]), width: 640, height: 360, scale: 0.5, timeS: expect.closeTo(wantS, 9) })
    expect(request).toHaveBeenCalledWith('frame', expect.objectContaining({ path: join(userData, 'clip.mp4'), timeS: expect.closeTo(wantS, 9) }), undefined)
    expect(JSON.stringify(reply)).not.toContain(userData)
  })

  it('never asks for a time before the start of the video', async () => {
    const { scanId } = await saveWithTiming(join(userData, 'clip.mp4'), -1.5)
    answerFrame()
    const reply = await call('video:frameForScan', { scanId, beat: 0 })
    expect(reply).toMatchObject({ ok: true, timeS: 0 })
  })

  it('says "not available" for a scan with no video kept, an unknown scan, and bad input', async () => {
    const { scanId } = await saveWithTiming(join(userData, 'clip.mp4'), null)
    const unavailable = { ok: false, error: VIDEO_NOT_AVAILABLE }
    expect(await call('video:frameForScan', { scanId, beat: 0 })).toEqual(unavailable)
    expect(await call('video:frameForScan', { scanId: UNKNOWN_ID, beat: 0 })).toEqual(unavailable)
    const bad: unknown[] = [undefined, 'x', {}, { scanId: 'nope', beat: 0 }, { scanId, beat: 'a' }, { scanId, beat: NaN }, { scanId, beat: -1 }, { scanId, beat: 1e9 }]
    for (const input of bad) expect((await call('video:frameForScan', input)).ok).toBe(false)
    expect(request).not.toHaveBeenCalled()
  })

  it('refuses a start time that is not a number and saves nothing', async () => {
    const videoId = await pickVideo()
    for (const startS of ['2', NaN, Infinity, 1e9, -1e9]) {
      expect((await call('video:saveDraft', { videoId, title: 'T', draft: draftOf(), startS })).ok).toBe(false)
    }
    expect(existsSync(join(userData, 'scans')) ? readdirSync(join(userData, 'scans')) : []).toEqual([])
  })

  it('keeps a downloaded video while the scan is open, and deletes it when the scan is gone', async () => {
    mkdirSync(join(userData, 'videos'), { recursive: true })
    const file = join(userData, 'videos', 'abc.mp4')
    writeFileSync(file, 'x')
    request.mockResolvedValueOnce({ path: file, title: 'A tune' })
    const down = await call('video:download', { url: 'https://youtu.be/abc' })
    const saved = await call('video:saveDraft', { videoId: down.videoId, title: 'T', draft: draftOf(), startS: 1 })
    expect(existsSync(file)).toBe(true)
    await control.scanGone(saved.scanId as string)
    expect(existsSync(file)).toBe(false)
    expect(await call('video:frameForScan', { scanId: saved.scanId, beat: 0 })).toEqual({ ok: false, error: VIDEO_NOT_AVAILABLE })
    // A second call, or an unknown scan, is harmless.
    await control.scanGone(saved.scanId as string)
    await control.scanGone('not an id')
  })

  it('does not delete a file Bar picked when the scan is gone', async () => {
    const mine = join(userData, 'clip.mp4')
    writeFileSync(mine, 'x')
    const { scanId } = await saveWithTiming(mine)
    await control.scanGone(scanId)
    expect(existsSync(mine)).toBe(true)
  })

  it('has nothing after the app starts again: the old downloads are cleaned and the ids are forgotten', async () => {
    mkdirSync(join(userData, 'videos'), { recursive: true })
    const file = join(userData, 'videos', 'abc.mp4')
    writeFileSync(file, 'x')
    request.mockResolvedValueOnce({ path: file, title: 'A tune' })
    const down = await call('video:download', { url: 'https://youtu.be/abc' })
    const saved = await call('video:saveDraft', { videoId: down.videoId, title: 'T', draft: draftOf(), startS: 1 })
    register()
    expect(await call('video:frameForScan', { scanId: saved.scanId, beat: 0 })).toEqual({ ok: false, error: VIDEO_NOT_AVAILABLE })
    await new Promise((r) => setTimeout(r, 20))
    expect(existsSync(file)).toBe(false)
  })

  it('says "not available" when the picture itself cannot be read', async () => {
    const { scanId } = await saveWithTiming()
    request.mockRejectedValueOnce(new Error('The picture could not be read. Try another time in the video.'))
    const reply = await call('video:frameForScan', { scanId, beat: 1 })
    expect(reply.ok).toBe(false)
  })
})

describe('the notes, the song settings and the kept pictures of a video song', () => {
  const scansFolder = (): string => join(userData, 'scans')
  const NOTES = [
    { pitch: 60, startS: 0, endS: 0.5, hand: 'right' as const },
    { pitch: 48, startS: 0.6, endS: 1.1, hand: 'left' as const }
  ]
  const draftOf = () => draftFromVideoSong(songFromVideoNotes(NOTES, { title: 'T', source: { kind: 'video', fileName: 'a.mp4' } }).song)
  const BPM = draftOf().song.tempos[0].bpm
  const answerFrame = (): void => {
    request.mockImplementation(async (cmd, args) => {
      if (cmd === 'frame') {
        writeFileSync(args.out as string, Buffer.from([0xff, 0xd8, 0xff]))
        return { width: 640, height: 360, scale: 0.5 }
      }
      return {}
    })
  }
  async function save(extra: Record<string, unknown> = {}): Promise<string> {
    const videoId = await pickVideo(join(userData, 'clip.mp4'))
    const reply = await call('video:saveDraft', { videoId, title: 'T', draft: draftOf(), startS: 2, notes: NOTES, calibration: CALIBRATION, ...extra })
    expect(reply.ok).toBe(true)
    await control.settled()
    before = frameCalls()
    return reply.scanId as string
  }
  const frameCalls = (): number => request.mock.calls.filter(([cmd]) => cmd === 'frame').length
  // The pictures the background keeps right after a save are not what these tests count.
  let before = 0

  it('keeps the scan notes, the keyboard marks and the timing, and gives them back by scan id', async () => {
    const scanId = await save()
    expect(await call('video:details', { scanId })).toEqual({
      ok: true,
      details: { notes: NOTES, startS: 2, bpm: BPM, calibration: CALIBRATION, settings: {} }
    })
  })

  it('gives no details for a scan that kept no notes, and refuses bad input', async () => {
    const videoId = await pickVideo()
    const plain = await call('video:saveDraft', { videoId, title: 'T', draft: draftOf() })
    expect(await call('video:details', { scanId: plain.scanId })).toEqual({ ok: true, details: null })
    expect((await call('video:details', { scanId: 'nope' })).ok).toBe(false)
    expect((await call('video:details', undefined)).ok).toBe(false)
    expect(await call('video:details', { scanId: UNKNOWN_ID })).toEqual({ ok: true, details: null })
  })

  it('refuses notes or keyboard marks that are not valid, and leaves no scan folder behind', async () => {
    const videoId = await pickVideo()
    const good = { videoId, title: 'T', draft: draftOf(), startS: 2, notes: NOTES }
    const bad: unknown[] = [
      { ...good, notes: 'x' },
      { ...good, notes: [{ pitch: 5, startS: 0, endS: 1, hand: 'right' }] },
      { ...good, notes: [{ pitch: 60, startS: 0, endS: 1, hand: 'middle' }] },
      { ...good, calibration: { keyboard: {} } }
    ]
    for (const input of bad) expect((await call('video:saveDraft', input)).ok).toBe(false)
    expect(existsSync(scansFolder()) ? readdirSync(scansFolder()) : []).toEqual([])
  })

  it('saves Bar\'s choices and uses the new start time and tempo for the pictures', async () => {
    const scanId = await save()
    answerFrame()
    const settings = { bpm: BPM * 2 }
    expect(await call('video:saveSettings', { scanId, settings, startS: 1, bpm: BPM * 2 })).toEqual({ ok: true })
    expect(await call('video:details', { scanId })).toMatchObject({ details: { settings, startS: 1, bpm: BPM * 2, notes: NOTES } })
    const reply = await call('video:frameForScan', { scanId, beat: 4 })
    expect(reply.timeS).toBeCloseTo(1 + (4 * 60) / (BPM * 2), 9)
  })

  it('refuses choices that are not allowed, a scan that is not there, and nonsense timing', async () => {
    const scanId = await save()
    const good = { scanId, settings: { bpm: 90 }, startS: 1, bpm: 90 }
    const bad: unknown[] = [
      undefined,
      'x',
      { ...good, scanId: 'nope' },
      { ...good, settings: { bpm: 5 } },
      { ...good, settings: { beatsPerBar: 5 } },
      { ...good, settings: 'x' },
      { ...good, startS: NaN },
      { ...good, startS: 1e9 },
      { ...good, bpm: 0 },
      { ...good, bpm: 1000 }
    ]
    for (const input of bad) expect((await call('video:saveSettings', input)).ok).toBe(false)
    expect((await call('video:saveSettings', { ...good, scanId: UNKNOWN_ID })).ok).toBe(false)
    expect(await call('video:details', { scanId })).toMatchObject({ details: { settings: {}, startS: 2 } })
  })

  it('keeps each picture that was shown, so asking again does not need the video', async () => {
    const scanId = await save()
    answerFrame()
    const first = await call('video:frameForScan', { scanId, beat: 8 })
    const second = await call('video:frameForScan', { scanId, beat: 8 })
    expect(second).toEqual(first)
    expect(frameCalls()).toBe(before + 1)
  })

  it('still shows a picture it kept after the app is started again, when the video is gone', async () => {
    const scanId = await save()
    answerFrame()
    const first = await call('video:frameForScan', { scanId, beat: 8 })
    register()
    await control.ready
    const again = await call('video:frameForScan', { scanId, beat: 8 })
    expect(again).toEqual(first)
    expect(frameCalls()).toBe(before + 1)
    // A place that was never looked at has no picture: the video is not kept.
    expect(await call('video:frameForScan', { scanId, beat: 9 })).toEqual({ ok: false, error: VIDEO_NOT_AVAILABLE })
    expect(frameCalls()).toBe(before + 1)
  })

  it('keeps the new settings through a restart, with the timing the pictures need', async () => {
    const scanId = await save()
    await call('video:saveSettings', { scanId, settings: { bpm: 77 }, startS: 0.5, bpm: 77 })
    answerFrame()
    await call('video:frameForScan', { scanId, beat: 2 })
    register()
    await control.ready
    expect(await call('video:details', { scanId })).toMatchObject({ details: { settings: { bpm: 77 }, startS: 0.5, bpm: 77 } })
    const again = await call('video:frameForScan', { scanId, beat: 2 })
    expect(again.ok).toBe(true)
    expect(again.timeS).toBeCloseTo(0.5 + (2 * 60) / 77, 9)
  })

  it('deletes the notes and the kept pictures with the scan, and never serves them after', async () => {
    const scanId = await save()
    answerFrame()
    await call('video:frameForScan', { scanId, beat: 8 })
    expect(existsSync(join(scansFolder(), scanId, 'video-notes.json'))).toBe(true)
    expect(existsSync(join(scansFolder(), scanId, 'video-frames'))).toBe(true)
    // After a restart the id is not in memory: the files must still go.
    register()
    await control.ready
    await control.scanGone(scanId)
    expect(existsSync(join(scansFolder(), scanId, 'video-notes.json'))).toBe(false)
    expect(existsSync(join(scansFolder(), scanId, 'video-frames'))).toBe(false)
    expect(await call('video:frameForScan', { scanId, beat: 8 })).toEqual({ ok: false, error: VIDEO_NOT_AVAILABLE })
    expect(await call('video:details', { scanId })).toEqual({ ok: true, details: null })
  })

  it('does not keep a picture when no start time was given', async () => {
    const scanId = await save({ startS: undefined })
    answerFrame()
    expect(await call('video:frameForScan', { scanId, beat: 8 })).toEqual({ ok: false, error: VIDEO_NOT_AVAILABLE })
    expect(frameCalls()).toBe(before)
  })
})

describe('the pictures at the start of every line are kept in the background', () => {
  const scansFolder = (): string => join(userData, 'scans')
  const NOTES = scanNotes()
  const run = songFromVideoNotes(NOTES, { title: 'T', source: { kind: 'video', fileName: 'a.mp4' } })
  const draft = draftFromVideoSong(run.song)
  const answerFrame = (): void => {
    request.mockImplementation(async (cmd, args) => {
      if (cmd === 'frame') {
        writeFileSync(args.out as string, Buffer.from([0xff, 0xd8, 0xff]))
        return { width: 640, height: 360, scale: 0.5 }
      }
      return {}
    })
  }
  const frameTimes = (): number[] => request.mock.calls.filter(([cmd]) => cmd === 'frame').map(([, args]) => args.timeS as number)

  it('has more than one line to keep a picture of', () => {
    expect(draft.lines.length).toBeGreaterThan(1)
  })

  it('takes the picture at the start of each line once the draft is saved, and keeps them for after a restart', async () => {
    answerFrame()
    const videoId = await pickVideo(join(userData, 'clip.mp4'))
    const saved = await call('video:saveDraft', { videoId, title: 'T', draft, startS: run.startS, notes: NOTES })
    await control.settled()
    const want = draft.lines.map((l) => Math.max(0, run.startS + (l.startBeat * 60) / run.bpm))
    expect(frameTimes()).toEqual(want)
    register()
    await control.ready
    for (const [i, line] of draft.lines.entries()) {
      const reply = await call('video:frameForScan', { scanId: saved.scanId, beat: line.startBeat })
      expect(reply, `line ${i + 1}`).toMatchObject({ ok: true, width: 640, height: 360 })
    }
    expect(frameTimes()).toEqual(want)
  })

  it('does nothing when no start time was given', async () => {
    answerFrame()
    const videoId = await pickVideo(join(userData, 'clip.mp4'))
    await call('video:saveDraft', { videoId, title: 'T', draft, notes: NOTES })
    await control.settled()
    expect(request).not.toHaveBeenCalled()
  })

  it('stops when a picture cannot be read twice in a row', async () => {
    request.mockRejectedValue(new Error('no picture'))
    const videoId = await pickVideo(join(userData, 'clip.mp4'))
    await call('video:saveDraft', { videoId, title: 'T', draft, startS: 1 })
    await control.settled()
    expect(frameTimes()).toHaveLength(2)
  })

  it('stops when the scan is gone, and keeps nothing for it', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    request.mockImplementation(async (cmd, args) => {
      await gate
      if (cmd === 'frame') writeFileSync(args.out as string, Buffer.from([0xff, 0xd8, 0xff]))
      return { width: 640, height: 360, scale: 0.5 }
    })
    const videoId = await pickVideo(join(userData, 'clip.mp4'))
    const saved = await call('video:saveDraft', { videoId, title: 'T', draft, startS: 1 })
    await control.scanGone(saved.scanId as string)
    release()
    await control.settled()
    expect(frameTimes()).toHaveLength(1)
    expect(existsSync(join(scansFolder(), saved.scanId as string, 'video-frames'))).toBe(false)
  })

  it('forgets the scan before it deletes anything, so a picture made at that moment is not kept', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    request.mockImplementation(async (cmd, args) => {
      await gate
      if (cmd === 'frame') writeFileSync(args.out as string, Buffer.from([0xff, 0xd8, 0xff]))
      return { width: 640, height: 360, scale: 0.5 }
    })
    const videoId = await pickVideo(join(userData, 'clip.mp4'))
    const saved = await call('video:saveDraft', { videoId, title: 'T', draft, startS: 1 })
    const gone = control.scanGone(saved.scanId as string)
    release()
    await gone
    await control.settled()
    expect(existsSync(join(scansFolder(), saved.scanId as string, 'video-frames'))).toBe(false)
    expect(await call('video:frameForScan', { scanId: saved.scanId, beat: 0 })).toEqual({ ok: false, error: VIDEO_NOT_AVAILABLE })
  })

  describe('while a person is importing', () => {
    // A draft with 20 lines: the background pictures take a while, and the first one is held by the gate.
    const manyLines = {
      ...draft,
      lines: Array.from({ length: 20 }, (_, i) => ({
        ...draft.lines[0],
        line: i,
        startBeat: i * 4,
        endBeat: i * 4 + 4,
        firstMeasure: 0,
        lastMeasure: 0
      }))
    }
    async function saveWithSlowPicture(): Promise<{ release: () => void; id: string }> {
      let release: () => void = () => {}
      const gate = new Promise<void>((resolve) => (release = resolve))
      request.mockImplementation(async (cmd, args) => {
        if (cmd === 'frame') {
          await gate
          writeFileSync(args.out as string, Buffer.from([0xff, 0xd8, 0xff]))
          return { width: 640, height: 360, scale: 0.5 }
        }
        if (cmd === 'probe') return { width: 1, height: 1, fps: 30, frameCount: 10, durationS: 1 }
        return { notes: [] }
      })
      const videoId = await pickVideo(join(userData, 'clip.mp4'))
      const saved = await call('video:saveDraft', { videoId, title: 'T', draft: manyLines, startS: 1 })
      expect(saved.ok).toBe(true)
      await new Promise((r) => setTimeout(r, 20))
      expect(request.mock.calls.filter(([c]) => c === 'frame')).toHaveLength(1)
      return { release, id: await pickVideo(join(userData, 'other.mp4')) }
    }

    it('video:probe waits for the picture being made and is not answered busy', async () => {
      const { release, id } = await saveWithSlowPicture()
      const probe = call('video:probe', { videoId: id })
      release()
      const reply = await probe
      expect(reply.error).not.toBe(VIDEO_BUSY)
      expect(reply.ok).toBe(true)
      await control.settled()
    })

    it('video:scan waits for the picture being made and is not answered busy', async () => {
      const { release, id } = await saveWithSlowPicture()
      const scan = call('video:scan', { videoId: id, calibration: CALIBRATION })
      release()
      const reply = await scan
      expect(reply.error).not.toBe(VIDEO_BUSY)
      expect(reply.ok).toBe(true)
      await control.settled()
    })

    it('Stop ends a scan that is waiting for the picture, at once, without starting the helper job', async () => {
      const { release, id } = await saveWithSlowPicture()
      const scan = call('video:scan', { videoId: id, calibration: CALIBRATION })
      await call('video:cancel')
      expect(await scan).toEqual({ ok: false, error: 'Reading stopped. Press Try again to start over.' })
      release()
      await control.settled()
      expect(request.mock.calls.some(([c]) => c === 'scan')).toBe(false)
    })

    it('Stop ends a download that is waiting for the picture with "Download stopped."', async () => {
      const { release } = await saveWithSlowPicture()
      const download = call('video:download', { url: 'https://youtu.be/abc123' })
      await call('video:cancel')
      expect(await download).toEqual({ ok: false, error: 'Download stopped.' })
      release()
      await control.settled()
      expect(request.mock.calls.some(([c]) => c === 'download')).toBe(false)
    })

    it('the background pictures stop at once while the import runs, instead of making it wait for all 20', async () => {
      const { release, id } = await saveWithSlowPicture()
      let finishProbe: (v: unknown) => void = () => {}
      request.mockImplementation(async (cmd, args) => {
        if (cmd === 'probe') return new Promise((resolve) => (finishProbe = resolve))
        if (cmd === 'frame') writeFileSync(args.out as string, Buffer.from([0xff, 0xd8, 0xff]))
        return { width: 640, height: 360, scale: 0.5 }
      })
      const probe = call('video:probe', { videoId: id })
      release()
      await control.settled()
      expect(frameTimes()).toHaveLength(1)
      finishProbe({ width: 1, height: 1, fps: 30, frameCount: 10, durationS: 1 })
      expect((await probe).ok).toBe(true)
    })
  })
})
