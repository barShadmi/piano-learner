import type { UpdateStatus, UpdatesInfo } from '../shared/updates'

/** The part of electron-updater's autoUpdater used here (so a test can give a fake). */
export interface AutoUpdaterLike {
  autoDownload: boolean
  autoInstallOnAppQuit: boolean
  allowPrerelease: boolean
  allowDowngrade: boolean
  on(event: string, listener: (...args: never[]) => void): unknown
  checkForUpdates(): Promise<unknown>
  quitAndInstall(): void
}

export interface UpdaterOptions {
  autoUpdater: AutoUpdaterLike
  isPackaged: boolean
  send: (status: UpdateStatus) => void
}

export interface Updater {
  start(): void
  stop(): void
  getStatus(): UpdatesInfo
  check(): Promise<void>
  install(): void
  /** True while Bar has a run playing: the background checks wait until it is false. */
  setBusy(busy: boolean): void
}

const FIRST_CHECK_MS = 20_000
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000
const MIN_GAP_MS = 60_000
const BUSY_RETRY_MS = 60_000

// Looks for a new version in the background. It does nothing unless the app is the installed one. Only the check
// and the download are silent; the new version is installed when Bar presses the button or quits. A failure
// only becomes the status 'error': no dialog, and the sound engine is never touched.
export function createUpdater({ autoUpdater, isPackaged, send }: UpdaterOptions): Updater {
  let status: UpdateStatus = { state: 'notChecked' }
  let first: ReturnType<typeof setTimeout> | undefined
  let retry: ReturnType<typeof setTimeout> | undefined
  let busy = false
  let lastCheckAt = -Infinity
  let every: ReturnType<typeof setInterval> | undefined
  let started = false

  const set = (next: UpdateStatus): void => {
    status = next
    send(next)
  }
  const versionOf = (info: unknown): string | undefined => {
    const v = (info as { version?: unknown } | undefined)?.version
    return typeof v === 'string' ? v : undefined
  }
  const withVersion = (
    state: 'downloading' | 'ready',
    info: unknown
  ): UpdateStatus => {
    const version = versionOf(info)
    return version ? { state, version } : { state }
  }

  const check = async (): Promise<void> => {
    if (!isPackaged || !started) return
    if (
      status.state === 'checking' ||
      status.state === 'downloading' ||
      status.state === 'ready'
    )
      return
    // Pressing the button again, or the timer, within a minute of the last check does nothing. After an error it
    // does: "press Check for updates" has to work again at once.
    const now = Date.now()
    if (status.state !== 'error' && now - lastCheckAt < MIN_GAP_MS) {
      if (status.state === 'idle' && !status.checkedJustNow) set({ ...status, checkedJustNow: true })
      return
    }
    lastCheckAt = now
    try {
      await autoUpdater.checkForUpdates()
    } catch (error) {
      console.error('The update check failed:', error)
      set({ state: 'error' })
    }
  }

  // The timers' check: not while a run is playing (the check would only take a little of the PC's time, but a run is
  // never to be disturbed), so it waits a minute and asks again.
  const scheduled = (): void => {
    if (retry) clearTimeout(retry)
    retry = undefined
    if (busy) {
      retry = setTimeout(scheduled, BUSY_RETRY_MS)
      return
    }
    void check()
  }

  return {
    start() {
      if (!isPackaged || started) return
      started = true
      autoUpdater.autoDownload = true
      autoUpdater.autoInstallOnAppQuit = true
      autoUpdater.allowPrerelease = false
      autoUpdater.allowDowngrade = false
      autoUpdater.on('checking-for-update', () => set({ state: 'checking' }))
      autoUpdater.on('update-available', ((info: unknown) =>
        set(withVersion('downloading', info))) as never)
      autoUpdater.on('update-not-available', () => set({ state: 'idle' }))
      autoUpdater.on('update-downloaded', ((info: unknown) =>
        set(withVersion('ready', info))) as never)
      autoUpdater.on('error', ((error: unknown) => {
        console.error('The updater had a problem:', error)
        set({ state: 'error' })
      }) as never)
      first = setTimeout(scheduled, FIRST_CHECK_MS)
      every = setInterval(scheduled, CHECK_EVERY_MS)
    },
    stop() {
      if (first) clearTimeout(first)
      if (every) clearInterval(every)
      if (retry) clearTimeout(retry)
      first = every = retry = undefined
    },
    getStatus: () => ({ status, packaged: isPackaged }),
    check,
    setBusy(value) {
      busy = value
    },
    install() {
      if (status.state === 'ready') autoUpdater.quitAndInstall()
    }
  }
}
