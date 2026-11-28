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
}

interface ScannerBridge {
  check(): Promise<unknown>
  start(scanId: string, redo?: boolean): Promise<unknown>
  stop(): Promise<unknown>
  result(scanId: string): Promise<unknown>
  onProgress(callback: (event: unknown) => void): () => void
}

let scans: ScansBridge
let scanner: ScannerBridge

beforeAll(async () => {
  await import('./index')
  scans = (bridge.api as { scans: ScansBridge }).scans
  scanner = (bridge.api as { scanner: ScannerBridge }).scanner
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
