import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createUpdater, type AutoUpdaterLike } from './updater'
import type { UpdateStatus } from '../shared/updates'

function fakeAutoUpdater() {
  const handlers = new Map<string, (...args: unknown[]) => void>()
  const fake = {
    autoDownload: false,
    autoInstallOnAppQuit: false,
    allowPrerelease: true,
    allowDowngrade: true,
    checks: 0,
    installs: 0,
    failNext: false,
    on(event: string, fn: (...args: unknown[]) => void) {
      handlers.set(event, fn)
      return fake
    },
    emit: (event: string, ...args: unknown[]) => handlers.get(event)?.(...args),
    checkForUpdates: () => {
      fake.checks++
      return fake.failNext
        ? Promise.reject(new Error('offline'))
        : Promise.resolve(null)
    },
    quitAndInstall: () => {
      fake.installs++
    }
  }
  return fake
}

describe('createUpdater', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('does nothing when the app is not packaged', async () => {
    const au = fakeAutoUpdater()
    const updater = createUpdater({
      autoUpdater: au as unknown as AutoUpdaterLike,
      isPackaged: false,
      send: vi.fn()
    })
    updater.start()
    await vi.advanceTimersByTimeAsync(7 * 60 * 60 * 1000)
    await updater.check()
    expect(au.checks).toBe(0)
    expect(au.autoDownload).toBe(false)
    expect(updater.getStatus()).toEqual({
      status: { state: 'notChecked' },
      packaged: false
    })
  })

  it('sets the safe options when packaged', () => {
    const au = fakeAutoUpdater()
    createUpdater({
      autoUpdater: au as unknown as AutoUpdaterLike,
      isPackaged: true,
      send: vi.fn()
    }).start()
    expect(au.autoDownload).toBe(true)
    expect(au.autoInstallOnAppQuit).toBe(true)
    expect(au.allowPrerelease).toBe(false)
    expect(au.allowDowngrade).toBe(false)
  })

  it('checks once 20 seconds after start, then every 6 hours', async () => {
    const au = fakeAutoUpdater()
    createUpdater({
      autoUpdater: au as unknown as AutoUpdaterLike,
      isPackaged: true,
      send: vi.fn()
    }).start()
    await vi.advanceTimersByTimeAsync(19_999)
    expect(au.checks).toBe(0)
    await vi.advanceTimersByTimeAsync(1)
    expect(au.checks).toBe(1)
    await vi.advanceTimersByTimeAsync(6 * 60 * 60 * 1000)
    expect(au.checks).toBe(2)
  })

  it('follows the events and sends each status', () => {
    const au = fakeAutoUpdater()
    const send = vi.fn<(s: UpdateStatus) => void>()
    const updater = createUpdater({
      autoUpdater: au as unknown as AutoUpdaterLike,
      isPackaged: true,
      send
    })
    updater.start()
    au.emit('checking-for-update')
    au.emit('update-available', { version: '0.2.0' })
    au.emit('update-downloaded', { version: '0.2.0' })
    expect(send.mock.calls.map((c) => c[0])).toEqual([
      { state: 'checking' },
      { state: 'downloading', version: '0.2.0' },
      { state: 'ready', version: '0.2.0' }
    ])
    expect(updater.getStatus().status).toEqual({
      state: 'ready',
      version: '0.2.0'
    })
  })

  it('goes back to idle when there is no update', () => {
    const au = fakeAutoUpdater()
    const updater = createUpdater({
      autoUpdater: au as unknown as AutoUpdaterLike,
      isPackaged: true,
      send: vi.fn()
    })
    updater.start()
    au.emit('checking-for-update')
    au.emit('update-not-available')
    expect(updater.getStatus().status).toEqual({ state: 'idle' })
  })

  it('swallows a failed check into the error status', async () => {
    const au = fakeAutoUpdater()
    au.failNext = true
    const updater = createUpdater({
      autoUpdater: au as unknown as AutoUpdaterLike,
      isPackaged: true,
      send: vi.fn()
    })
    updater.start()
    await expect(updater.check()).resolves.toBeUndefined()
    expect(updater.getStatus().status).toEqual({ state: 'error' })
  })

  it('shows an error event as the error status', () => {
    const au = fakeAutoUpdater()
    const updater = createUpdater({
      autoUpdater: au as unknown as AutoUpdaterLike,
      isPackaged: true,
      send: vi.fn()
    })
    updater.start()
    au.emit('error', new Error('x'))
    expect(updater.getStatus().status).toEqual({ state: 'error' })
  })

  it('does not check again while downloading or when an update is ready', async () => {
    const au = fakeAutoUpdater()
    const updater = createUpdater({
      autoUpdater: au as unknown as AutoUpdaterLike,
      isPackaged: true,
      send: vi.fn()
    })
    updater.start()
    au.emit('update-available', { version: '0.2.0' })
    await updater.check()
    au.emit('update-downloaded', { version: '0.2.0' })
    await updater.check()
    expect(au.checks).toBe(0)
  })

  it('installs only when asked and only when ready', () => {
    const au = fakeAutoUpdater()
    const updater = createUpdater({
      autoUpdater: au as unknown as AutoUpdaterLike,
      isPackaged: true,
      send: vi.fn()
    })
    updater.start()
    updater.install()
    expect(au.installs).toBe(0)
    au.emit('update-downloaded', { version: '0.2.0' })
    expect(au.installs).toBe(0)
    updater.install()
    expect(au.installs).toBe(1)
  })

  it('stops its timers', async () => {
    const au = fakeAutoUpdater()
    const updater = createUpdater({
      autoUpdater: au as unknown as AutoUpdaterLike,
      isPackaged: true,
      send: vi.fn()
    })
    updater.start()
    updater.stop()
    await vi.advanceTimersByTimeAsync(13 * 60 * 60 * 1000)
    expect(au.checks).toBe(0)
  })

  it('starts as not checked yet', () => {
    const au = fakeAutoUpdater()
    const updater = createUpdater({ autoUpdater: au as unknown as AutoUpdaterLike, isPackaged: true, send: vi.fn() })
    expect(updater.getStatus().status).toEqual({ state: 'notChecked' })
  })

  it('ignores a check when one started less than a minute ago', async () => {
    const au = fakeAutoUpdater()
    const updater = createUpdater({ autoUpdater: au as unknown as AutoUpdaterLike, isPackaged: true, send: vi.fn() })
    updater.start()
    await updater.check()
    await vi.advanceTimersByTimeAsync(1_000)
    await updater.check()
    expect(au.checks).toBe(1)
    await vi.advanceTimersByTimeAsync(60_000)
    await updater.check()
    expect(au.checks).toBe(2)
  })

  it('sends a "checked a moment ago" status when a press is ignored for being too soon, and not after an error', async () => {
    const au = fakeAutoUpdater()
    const send = vi.fn()
    const updater = createUpdater({ autoUpdater: au as unknown as AutoUpdaterLike, isPackaged: true, send })
    updater.start()
    await updater.check()
    au.emit('update-not-available')
    send.mockClear()
    await vi.advanceTimersByTimeAsync(1_000)
    await updater.check()
    expect(au.checks).toBe(1)
    expect(send).toHaveBeenLastCalledWith({ state: 'idle', checkedJustNow: true })
    expect(updater.getStatus().status).toEqual({ state: 'idle', checkedJustNow: true })
    au.emit('error', new Error('bad'))
    send.mockClear()
    await updater.check()
    expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ checkedJustNow: true }))
  })

  it('lets a press of Check for updates through right after a check that failed', async () => {
    const au = fakeAutoUpdater()
    const updater = createUpdater({ autoUpdater: au as unknown as AutoUpdaterLike, isPackaged: true, send: vi.fn() })
    updater.start()
    au.failNext = true
    await updater.check()
    expect(updater.getStatus().status).toEqual({ state: 'error' })
    au.failNext = false
    await vi.advanceTimersByTimeAsync(1_000)
    await updater.check()
    expect(au.checks).toBe(2)
  })

  it('also lets a press through after the error event', async () => {
    const au = fakeAutoUpdater()
    const updater = createUpdater({ autoUpdater: au as unknown as AutoUpdaterLike, isPackaged: true, send: vi.fn() })
    updater.start()
    await updater.check()
    au.emit('error', new Error('bad'))
    await vi.advanceTimersByTimeAsync(1_000)
    await updater.check()
    expect(au.checks).toBe(2)
  })

  it('puts off the background checks while a run is active and retries a minute later', async () => {
    const au = fakeAutoUpdater()
    const updater = createUpdater({ autoUpdater: au as unknown as AutoUpdaterLike, isPackaged: true, send: vi.fn() })
    updater.start()
    updater.setBusy(true)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(au.checks).toBe(0)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(au.checks).toBe(0)
    updater.setBusy(false)
    await vi.advanceTimersByTimeAsync(59_999)
    expect(au.checks).toBe(0)
    await vi.advanceTimersByTimeAsync(1)
    expect(au.checks).toBe(1)
  })

  it('puts off the 6-hourly check too, and stop cancels the retry', async () => {
    const au = fakeAutoUpdater()
    const updater = createUpdater({ autoUpdater: au as unknown as AutoUpdaterLike, isPackaged: true, send: vi.fn() })
    updater.start()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(au.checks).toBe(1)
    updater.setBusy(true)
    await vi.advanceTimersByTimeAsync(6 * 60 * 60 * 1000)
    expect(au.checks).toBe(1)
    updater.stop()
    updater.setBusy(false)
    await vi.advanceTimersByTimeAsync(2 * 60_000)
    expect(au.checks).toBe(1)
  })
})
