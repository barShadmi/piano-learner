import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

// The preload file hands its API to the screens with contextBridge. A test catches that API and
// records what it sends to the main process with ipcRenderer.invoke.
const bridge = vi.hoisted(() => ({
  api: undefined as unknown,
  invoke: vi.fn<(channel: string, input?: unknown) => Promise<unknown>>()
}))

vi.mock('electron', () => ({
  contextBridge: {
    exposeInMainWorld: (_key: string, api: unknown) => {
      bridge.api = api
    }
  },
  ipcRenderer: {
    invoke: (channel: string, input?: unknown) => bridge.invoke(channel, input),
    on: () => undefined,
    removeListener: () => undefined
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

let scans: ScansBridge

beforeAll(async () => {
  await import('./index')
  scans = (bridge.api as { scans: ScansBridge }).scans
})

beforeEach(() => {
  bridge.invoke.mockClear()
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
