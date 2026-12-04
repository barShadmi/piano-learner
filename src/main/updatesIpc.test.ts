import { beforeEach, describe, expect, it, vi } from 'vitest'
import { registerUpdatesIpc } from './updatesIpc'

const handlers = vi.hoisted(() => new Map<string, (...args: unknown[]) => unknown>())

vi.mock('electron', () => ({
  app: { getPath: () => '/tmp' },
  shell: {},
  ipcMain: { handle: (channel: string, fn: (...args: unknown[]) => unknown) => handlers.set(channel, fn), on: vi.fn() }
}))

describe('updates ipc', () => {
  const updater = {
    getStatus: vi.fn(() => ({ status: { state: 'idle' as const }, packaged: false })),
    check: vi.fn(() => Promise.resolve()),
    install: vi.fn(),
    setBusy: vi.fn()
  }
  beforeEach(() => {
    handlers.clear()
    vi.clearAllMocks()
    registerUpdatesIpc(updater)
  })

  it('updates:status answers the current status', async () => {
    expect(await handlers.get('updates:status')!({})).toEqual({ status: { state: 'idle' }, packaged: false })
  })
  it('updates:check starts a check', async () => {
    await handlers.get('updates:check')!({})
    expect(updater.check).toHaveBeenCalledTimes(1)
  })
  it('updates:install restarts into the update', async () => {
    await handlers.get('updates:install')!({})
    expect(updater.install).toHaveBeenCalledTimes(1)
  })
  it('updates:practising tells the updater whether a run is playing, and ignores anything else', async () => {
    await handlers.get('updates:practising')!({}, true)
    expect(updater.setBusy).toHaveBeenLastCalledWith(true)
    await handlers.get('updates:practising')!({}, false)
    expect(updater.setBusy).toHaveBeenLastCalledWith(false)
    await handlers.get('updates:practising')!({}, 'yes')
    expect(updater.setBusy).toHaveBeenCalledTimes(2)
  })
})
