import { ipcMain, type BrowserWindow } from 'electron'
import type { Updater } from './updater'
import type { UpdateStatus } from '../shared/updates'

// The update questions. The main process does the work; the screen only asks.
export function registerUpdatesIpc(updater: Pick<Updater, 'getStatus' | 'check' | 'install' | 'setBusy'>): void {
  ipcMain.handle('updates:status', () => updater.getStatus())
  ipcMain.handle('updates:check', async (): Promise<void> => updater.check())
  ipcMain.handle('updates:install', (): void => updater.install())
  // A run is playing (true) or not (false). Anything that is not a plain true or false is ignored.
  ipcMain.handle('updates:practising', (_event, on: unknown): void => {
    if (typeof on === 'boolean') updater.setBusy(on)
  })
}

// Gives each update status to the screen. Does nothing when there is no window.
export function sendUpdateStatus(getWindow: () => BrowserWindow | null): (status: UpdateStatus) => void {
  return (status) => {
    const win = getWindow()
    if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return
    win.webContents.send('updates:onStatus', status)
  }
}

/** When the page reloads or its process is gone, no run is playing any more: the screen cannot say so itself. */
export function resetBusyOnReload(
  webContents: Pick<NodeJS.EventEmitter, 'on'>,
  getUpdater: () => Pick<Updater, 'setBusy'> | undefined
): void {
  const reset = (): void => getUpdater()?.setBusy(false)
  webContents.on('did-start-loading', reset)
  webContents.on('render-process-gone', reset)
}
