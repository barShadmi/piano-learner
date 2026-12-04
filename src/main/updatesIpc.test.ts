import { beforeEach, describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import { registerUpdatesIpc, resetBusyOnReload } from './updatesIpc'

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

describe('resetBusyOnReload', () => {
  it('says no run is playing when the page starts loading again or its process is gone', () => {
    const wc = new EventEmitter()
    const setBusy = vi.fn()
    resetBusyOnReload(wc, () => ({ setBusy }))
    wc.emit('did-start-loading')
    expect(setBusy).toHaveBeenLastCalledWith(false)
    setBusy.mockClear()
    wc.emit('render-process-gone', {}, { reason: 'crashed' })
    expect(setBusy).toHaveBeenCalledTimes(1)
    expect(setBusy).toHaveBeenLastCalledWith(false)
  })
  it('does nothing when there is no updater yet', () => {
    const wc = new EventEmitter()
    resetBusyOnReload(wc, () => undefined)
    expect(() => wc.emit('did-start-loading')).not.toThrow()
  })
})
