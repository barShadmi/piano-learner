import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

// The preload file hands its API to the screens with contextBridge. A test catches that API and
// records what it sends to the main process with ipcRenderer.invoke.
const bridge = vi.hoisted(() => ({
  api: undefined as unknown,
  invoke: vi.fn<(channel: string, input?: unknown) => Promise<unknown>>(),
  send: vi.fn<(channel: string, ...args: unknown[]) => void>(),
  sendSync: vi.fn<(channel: string, ...args: unknown[]) => unknown>(),
  on: vi.fn<(channel: string, listener: (...args: unknown[]) => void) => void>(),
  removeListener: vi.fn<(channel: string, listener: (...args: unknown[]) => void) => void>()
}))

vi.mock('electron', () => ({
  contextBridge: {
    exposeInMainWorld: (_key: string, api: unknown) => {
      bridge.api = api
    }
  },
  ipcRenderer: {
    invoke: (channel: string, input?: unknown) => bridge.invoke(channel, input),
    send: (channel: string, ...args: unknown[]) => bridge.send(channel, ...args),
    sendSync: (channel: string, ...args: unknown[]) => bridge.sendSync(channel, ...args),
    on: (channel: string, listener: (...args: unknown[]) => void) => bridge.on(channel, listener),
    removeListener: (channel: string, listener: (...args: unknown[]) => void) =>
      bridge.removeListener(channel, listener)
  }
}))

interface LineToSave {
  x: number
  y: number
  width: number
  height: number
  data: Uint8Array
}

interface ScansBridge {
  saveLines(scanId: string, pageIndex: number, lines: LineToSave[]): Promise<unknown>
  lines(scanId: string): Promise<unknown>
  lineImage(scanId: string, pageIndex: number, lineIndex: number): Promise<unknown>
  saveReview(scanId: string, draft: unknown): Promise<unknown>
  review(scanId: string): Promise<unknown>
  unfinished(): Promise<unknown>
  remove(scanId: string): Promise<unknown>
}

interface SongsBridge {
  saveReviewed(scanId: string, title: string, composer?: string): Promise<unknown>
}

interface ScannerBridge {
  check(): Promise<unknown>
  start(scanId: string, redo?: boolean): Promise<unknown>
  stop(): Promise<unknown>
  result(scanId: string): Promise<unknown>
  onProgress(callback: (event: unknown) => void): () => void
}

interface SimplifyBridge {
  start(songId: string): Promise<unknown>
  stop(): Promise<unknown>
  status(): Promise<unknown>
  onProgress(callback: (event: unknown) => void): () => void
}

interface VideoBridge {
  pick(): Promise<unknown>
  download(url: string): Promise<unknown>
  probe(videoId: string): Promise<unknown>
  frame(videoId: string, timeS: number): Promise<unknown>
  scan(videoId: string, calibration: unknown): Promise<unknown>
  frameForScan(input: unknown): Promise<unknown>
  saveDraft(input: unknown): Promise<unknown>
  details(scanId: string): Promise<unknown>
  saveSettings(input: unknown): Promise<unknown>
  cancel(): Promise<unknown>
  onProgress(callback: (event: unknown) => void): () => void
}

interface StorageBridge {
  all(): Record<string, string>
  set(key: string, value: string): void
  remove(key: string): void
}

interface HistoryBridge {
  addRun(run: unknown): Promise<number | undefined>
  listRuns(songId?: string, limit?: number): Promise<unknown[]>
  getRun(id: number): Promise<unknown>
  progress(offsetMinutes: number, timeZone?: string): Promise<unknown>
}

interface UpdatesBridge {
  status(): Promise<unknown>
  check(): Promise<unknown>
  install(): Promise<unknown>
  practising(on: boolean): Promise<unknown>
  onStatus(callback: (status: unknown) => void): () => void
}

let updates: UpdatesBridge
let storage: StorageBridge
let history: HistoryBridge
let scans: ScansBridge
let scanner: ScannerBridge
let simplify: SimplifyBridge
let songs: SongsBridge
let video: VideoBridge

beforeAll(async () => {
  await import('./index')
  storage = (bridge.api as { storage: StorageBridge }).storage
  updates = (bridge.api as { updates: UpdatesBridge }).updates
  history = (bridge.api as { history: HistoryBridge }).history
  scans = (bridge.api as { scans: ScansBridge }).scans
  scanner = (bridge.api as { scanner: ScannerBridge }).scanner
  songs = (bridge.api as { songs: SongsBridge }).songs
  simplify = (bridge.api as { simplify: SimplifyBridge }).simplify
  video = (bridge.api as { video: VideoBridge }).video
})

beforeEach(() => {
  bridge.invoke.mockClear()
  bridge.on.mockClear()
  bridge.send.mockClear()
  bridge.sendSync.mockClear()
  bridge.removeListener.mockClear()
})

const SCAN_ID = '6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6'

describe('scan lines bridge', () => {
  it('sends the scan id, the page index and the lines to save', async () => {
    const line = { x: 1, y: 2, width: 30, height: 40, data: new Uint8Array([1]) }
    await scans.saveLines(SCAN_ID, 2, [line])
    expect(bridge.invoke).toHaveBeenCalledWith('scan:save-lines', { scanId: SCAN_ID, pageIndex: 2, lines: [line] })
  })

  it('asks for the lines of a scan by its id', async () => {
    await scans.lines(SCAN_ID)
    expect(bridge.invoke).toHaveBeenCalledWith('scan:lines', { scanId: SCAN_ID })
  })

  it('asks for one line picture by scan id, page index and line index', async () => {
    await scans.lineImage(SCAN_ID, 1, 3)
    expect(bridge.invoke).toHaveBeenCalledWith('scan:line-image', { scanId: SCAN_ID, pageIndex: 1, lineIndex: 3 })
  })
})

describe('song play bridge', () => {
  const events = [{ timeMs: 0, note: 60, velocity: 80, on: true }]
  const play = (...args: unknown[]) =>
    (bridge.api as { song: { play: (...a: unknown[]) => Promise<unknown> } }).song.play(...args)

  it('sends the loop with the events and the start point', async () => {
    await play(events, 10, { startMs: 100, endMs: 400 })
    expect(bridge.invoke).toHaveBeenLastCalledWith('song:play', { events, fromMs: 10, loop: { startMs: 100, endMs: 400 } })
  })

  it('sends no loop when none is given', async () => {
    await play(events, 10)
    expect(bridge.invoke).toHaveBeenLastCalledWith('song:play', { events, fromMs: 10, loop: undefined })
  })
})

describe('clicks bridge', () => {
  const clicks = [{ timeMs: 0, accent: true }]

  it('sends the click list to the main process', async () => {
    await (bridge.api as { clicks: { play: (e: unknown[]) => Promise<unknown> } }).clicks.play(clicks)
    expect(bridge.invoke).toHaveBeenLastCalledWith('clicks:play', { events: clicks })
  })

  it('asks the main process to stop the clicks', async () => {
    await (bridge.api as { clicks: { stop: () => Promise<unknown> } }).clicks.stop()
    expect(bridge.invoke).toHaveBeenLastCalledWith('clicks:stop', undefined)
  })
})

describe('unfinished scans bridge', () => {
  it('asks for the list with no input, and removes a scan by its id only', async () => {
    await scans.unfinished()
    expect(bridge.invoke).toHaveBeenLastCalledWith('scans:list', undefined)
    await scans.remove(SCAN_ID)
    expect(bridge.invoke).toHaveBeenLastCalledWith('scans:remove', { scanId: SCAN_ID })
  })
})

describe('review bridge', () => {
  it('sends the scan id and the draft to save, and never a path', async () => {
    const draft = { song: {}, lines: [], nextId: 1 }
    await scans.saveReview(SCAN_ID, draft)
    expect(bridge.invoke).toHaveBeenCalledWith('scans:saveReview', { scanId: SCAN_ID, draft })
  })

  it('asks for the saved draft by scan id', async () => {
    await scans.review(SCAN_ID)
    expect(bridge.invoke).toHaveBeenCalledWith('scans:review', { scanId: SCAN_ID })
  })

  it('saves the reviewed song with only the scan id, the title and the composer', async () => {
    await songs.saveReviewed(SCAN_ID, 'My tune', 'Me')
    expect(bridge.invoke).toHaveBeenLastCalledWith('songs:saveReviewed', { scanId: SCAN_ID, title: 'My tune', composer: 'Me' })
    await songs.saveReviewed(SCAN_ID, 'My tune')
    expect(bridge.invoke).toHaveBeenLastCalledWith('songs:saveReviewed', { scanId: SCAN_ID, title: 'My tune', composer: undefined })
  })
})

describe('scanner bridge', () => {
  it('asks for the check, the result and a stop without any input from the screen', async () => {
    await scanner.check()
    await scanner.stop()
    expect(bridge.invoke).toHaveBeenCalledWith('scanner:check', undefined)
    expect(bridge.invoke).toHaveBeenCalledWith('scanner:stop', undefined)
    await scanner.result(SCAN_ID)
    expect(bridge.invoke).toHaveBeenCalledWith('scanner:result', { scanId: SCAN_ID })
  })

  it('starts reading with the scan id, and redo only when it is asked for', async () => {
    await scanner.start(SCAN_ID)
    expect(bridge.invoke).toHaveBeenLastCalledWith('scanner:start', { scanId: SCAN_ID, redo: false })
    await scanner.start(SCAN_ID, true)
    expect(bridge.invoke).toHaveBeenLastCalledWith('scanner:start', { scanId: SCAN_ID, redo: true })
  })

  it('gives each progress event to the callback without the electron event, and returns an unsubscribe', () => {
    const seen: unknown[] = []
    const stop = scanner.onProgress((event) => seen.push(event))
    expect(bridge.on).toHaveBeenCalledTimes(1)
    const [channel, listener] = bridge.on.mock.calls[0]
    expect(channel).toBe('scanner:progress')
    listener({ sender: 'electron internals' }, { type: 'end', reason: 'done' })
    expect(seen).toEqual([{ type: 'end', reason: 'done' }])

    stop()
    expect(bridge.removeListener).toHaveBeenCalledWith('scanner:progress', listener)
  })
})

describe('simplify bridge', () => {
  const SONG_ID = '6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6'

  it('starts with the song id only, and asks for a stop and the status without any input', async () => {
    await simplify.start(SONG_ID)
    expect(bridge.invoke).toHaveBeenLastCalledWith('simplify:start', { songId: SONG_ID })
    await simplify.stop()
    expect(bridge.invoke).toHaveBeenLastCalledWith('simplify:stop', undefined)
    await simplify.status()
    expect(bridge.invoke).toHaveBeenLastCalledWith('simplify:status', undefined)
  })

  it('gives each progress event to the callback without the electron event, and returns an unsubscribe', () => {
    const seen: unknown[] = []
    const stop = simplify.onProgress((event) => seen.push(event))
    expect(bridge.on).toHaveBeenCalledTimes(1)
    const [channel, listener] = bridge.on.mock.calls[0]
    expect(channel).toBe('simplify:progress')
    listener({ sender: 'electron internals' }, { type: 'end', reason: 'done' })
    expect(seen).toEqual([{ type: 'end', reason: 'done' }])

    stop()
    expect(bridge.removeListener).toHaveBeenCalledWith('simplify:progress', listener)
  })
})

describe('video bridge', () => {
  const VIDEO_ID = '6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6'

  it('sends only ids, a link, a time and the marks, and asks pick and cancel with no input', async () => {
    await video.pick()
    expect(bridge.invoke).toHaveBeenLastCalledWith('video:pick', undefined)
    await video.cancel()
    expect(bridge.invoke).toHaveBeenLastCalledWith('video:cancel', undefined)
    await video.download('https://youtu.be/abc')
    expect(bridge.invoke).toHaveBeenLastCalledWith('video:download', { url: 'https://youtu.be/abc' })
    await video.probe(VIDEO_ID)
    expect(bridge.invoke).toHaveBeenLastCalledWith('video:probe', { videoId: VIDEO_ID })
    await video.frame(VIDEO_ID, 2.5)
    expect(bridge.invoke).toHaveBeenLastCalledWith('video:frame', { videoId: VIDEO_ID, timeS: 2.5 })
    const calibration = { firstPitch: 21 }
    await video.scan(VIDEO_ID, calibration)
    expect(bridge.invoke).toHaveBeenLastCalledWith('video:scan', { videoId: VIDEO_ID, calibration })
    await video.frameForScan({ scanId: VIDEO_ID, beat: 8, path: '/etc/passwd' } as never)
    expect(bridge.invoke).toHaveBeenLastCalledWith('video:frameForScan', { scanId: VIDEO_ID, beat: 8 })
    const input = { videoId: VIDEO_ID, title: 'Tune', draft: { song: {} }, startS: 2.5 }
    await video.saveDraft(input)
    expect(bridge.invoke).toHaveBeenLastCalledWith('video:saveDraft', input)
  })

  it('asks for the kept details by scan id only, and sends only the four fields of the song settings', async () => {
    await video.details(VIDEO_ID)
    expect(bridge.invoke).toHaveBeenLastCalledWith('video:details', { scanId: VIDEO_ID })
    await video.saveSettings({ scanId: VIDEO_ID, settings: { bpm: 90 }, startS: 1, bpm: 90, path: '/etc/passwd' } as never)
    expect(bridge.invoke).toHaveBeenLastCalledWith('video:saveSettings', { scanId: VIDEO_ID, settings: { bpm: 90 }, startS: 1, bpm: 90 })
  })

  it('gives each progress event to the callback without the electron event, and returns an unsubscribe', () => {
    const seen: unknown[] = []
    const stop = video.onProgress((event) => seen.push(event))
    const [channel, listener] = bridge.on.mock.calls[0]
    expect(channel).toBe('video:progress')
    listener({ sender: 'electron internals' }, { videoId: VIDEO_ID, progress: 0.5 })
    expect(seen).toEqual([{ videoId: VIDEO_ID, progress: 0.5 }])
    stop()
    expect(bridge.removeListener).toHaveBeenCalledWith('video:progress', listener)
  })
})

describe('storage bridge', () => {
  it('reads every saved setting with one synchronous call', () => {
    bridge.sendSync.mockReturnValueOnce({ 'pianoLearner.a': '1' })
    expect(storage.all()).toEqual({ 'pianoLearner.a': '1' })
    expect(bridge.sendSync).toHaveBeenCalledWith('storage:all')
  })

  it('gives an empty object when the main process answers with something else', () => {
    bridge.sendSync.mockReturnValueOnce(undefined)
    expect(storage.all()).toEqual({})
  })

  it('sends a setting and a removal without waiting for an answer', () => {
    storage.set('pianoLearner.x', 'v')
    expect(bridge.send).toHaveBeenLastCalledWith('storage:set', 'pianoLearner.x', 'v')
    storage.remove('pianoLearner.x')
    expect(bridge.send).toHaveBeenLastCalledWith('storage:remove', 'pianoLearner.x')
  })
})

describe('history bridge', () => {
  it('sends a finished run to be saved', async () => {
    const run = { songId: 's', mode: 'wait', hands: 'both', tempoPercent: 100, score: {} }
    await history.addRun(run)
    expect(bridge.invoke).toHaveBeenLastCalledWith('history:add', run)
  })

  it('asks for the runs of a song with a limit, or all songs', async () => {
    await history.listRuns('s', 20)
    expect(bridge.invoke).toHaveBeenCalledWith('history:list', { songId: 's', limit: 20 })
  })

  it('asks for one run with its detail by id', async () => {
    await history.getRun(7)
    expect(bridge.invoke).toHaveBeenLastCalledWith('history:get', 7)
  })

  it('progress asks history:progress with the time zone offset', async () => {
    await history.progress(-120)
    expect(bridge.invoke).toHaveBeenLastCalledWith('history:progress', { offsetMinutes: -120 })
  })
})

describe('history bridge time zone', () => {
  it('sends the time zone name too when it is given', async () => {
    await history.progress(-60, 'Europe/Berlin')
    expect(bridge.invoke).toHaveBeenLastCalledWith('history:progress', { offsetMinutes: -60, timeZone: 'Europe/Berlin' })
  })
})

describe('updates bridge', () => {
  it('asks for the status, a check and the install on their channels', async () => {
    await updates.status()
    expect(bridge.invoke).toHaveBeenLastCalledWith('updates:status', undefined)
    await updates.check()
    expect(bridge.invoke).toHaveBeenLastCalledWith('updates:check', undefined)
    await updates.install()
    expect(bridge.invoke).toHaveBeenLastCalledWith('updates:install', undefined)
  })

  it('practising tells the main process whether a run is playing', async () => {
    await updates.practising(true)
    expect(bridge.invoke).toHaveBeenLastCalledWith('updates:practising', true)
    await updates.practising(false)
    expect(bridge.invoke).toHaveBeenLastCalledWith('updates:practising', false)
  })

  it('passes each status event to the callback and stops listening when told', () => {
    const seen: unknown[] = []
    const stop = updates.onStatus((s) => seen.push(s))
    const call = bridge.on.mock.calls.find((c) => c[0] === 'updates:onStatus')!
    call[1]({}, { state: 'ready', version: '0.2.0' })
    expect(seen).toEqual([{ state: 'ready', version: '0.2.0' }])
    stop()
    expect(bridge.removeListener).toHaveBeenLastCalledWith('updates:onStatus', call[1])
  })
})
