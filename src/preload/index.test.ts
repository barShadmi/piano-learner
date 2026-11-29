import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

// The preload file hands its API to the screens with contextBridge. A test catches that API and
// records what it sends to the main process with ipcRenderer.invoke.
const bridge = vi.hoisted(() => ({
  api: undefined as unknown,
  invoke: vi.fn<(channel: string, input?: unknown) => Promise<unknown>>(),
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

let scans: ScansBridge
let scanner: ScannerBridge
let simplify: SimplifyBridge
let songs: SongsBridge

beforeAll(async () => {
  await import('./index')
  scans = (bridge.api as { scans: ScansBridge }).scans
  scanner = (bridge.api as { scanner: ScannerBridge }).scanner
  songs = (bridge.api as { songs: SongsBridge }).songs
  simplify = (bridge.api as { simplify: SimplifyBridge }).simplify
})

beforeEach(() => {
  bridge.invoke.mockClear()
  bridge.on.mockClear()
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
