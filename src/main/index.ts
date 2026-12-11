import { app, BrowserWindow, dialog, ipcMain, Menu, session } from 'electron'
import { delimiter, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isAppUrl } from './appUrl'
import { loadEngine, pianoFolder } from './audio'
import { createAudioController } from './audioController'
import { startAudio } from './startAudio'
import { checkClaude } from './claude/check'
import { createScanRunner, fakeClaudeTools, scanCommandArgs } from './claude/scanRunner'
import { createSimplifyRunner } from './claude/simplifyRunner'
import {
  registerAudioIpc,
  registerHistoryIpc,
  registerScannerIpc,
  registerScansIpc,
  registerSettingsIpc,
  registerSimplifyIpc,
  registerSongsIpc,
  sendMidiEvents,
  sendScanProgress,
  sendSimplifyProgress
} from './ipc'
import { autoUpdater } from 'electron-updater'
import { createUpdater, type Updater } from './updater'
import { registerUpdatesIpc, resetBusyOnReload, sendUpdateStatus } from './updatesIpc'
import { openHistoryDb, type HistoryDb } from './historyDb'
import { runImportInWorker } from './import/runInWorker'
import { loadSettings } from './settingsStore'
import { createHelper, type Helper } from './helper/helperProcess'
import { helperPaths } from './helper/helperPaths'
import { registerVideoIpc, type VideoControl } from './video/videoIpc'

// These three are for development and the screenshot script only.
// A packaged app ignores them, so nobody can steer an installed app with them.
const rendererUrl = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL']

// Used by the screenshot script. Empty means the normal start page.
const rawScreen = app.isPackaged ? '' : (process.env['PIANO_SCREEN'] ?? '')
const screenHash = /^[a-z0-9/-]*$/.test(rawScreen) ? rawScreen : ''

// Only 'light' or 'dark' force a theme. Anything else is ignored.
const rawTheme = app.isPackaged ? undefined : process.env['PIANO_THEME']
const forcedTheme = rawTheme === 'light' || rawTheme === 'dark' ? rawTheme : undefined

const rendererFile = join(__dirname, '../renderer/index.html')
const rendererFileUrl = pathToFileURL(rendererFile).href

const appUrlConfig = { rendererUrl, rendererFileUrl }

// The file types the import dialog offers. The importer checks the extension again.
const SONG_FILE_EXTENSIONS = ['mid', 'midi', 'musicxml', 'xml', 'mxl']

// The file types the scan dialog offers. The scan checks the type again.
const SCAN_FILE_EXTENSIONS = ['pdf', 'jpg', 'jpeg', 'png', 'webp']

// Used by the import tests only: a file to import instead of showing the dialog.
// A packaged app ignores it, so the dialog is always shown there.
const e2eImportFile =
  !app.isPackaged && process.env['PIANO_LEARNER_E2E'] === '1' ? process.env['PIANO_LEARNER_E2E_IMPORT'] : undefined

// Used by the scan tests only: the files to scan (a list of paths separated by the platform's path
// delimiter) instead of showing the dialog. A packaged app ignores it, so the dialog is always shown there.
const e2eScanFiles =
  !app.isPackaged && process.env['PIANO_LEARNER_E2E'] === '1'
    ? process.env['PIANO_LEARNER_E2E_SCAN_FILES']
    : undefined

// Used by the scanner tests only: the fake claude script to run instead of the real Claude Code. A packaged
// app ignores it, so an installed app can only ever start the real one.
const e2eClaude =
  !app.isPackaged && process.env['PIANO_LEARNER_E2E'] === '1' ? process.env['PIANO_LEARNER_E2E_CLAUDE'] : undefined
// Used by the video tests only: a video file for "Choose a video file" instead of showing the dialog. A packaged
// app ignores it, so the dialog is always shown there.
const e2eVideo =
  !app.isPackaged && process.env['PIANO_LEARNER_E2E'] === '1' ? process.env['PIANO_LEARNER_E2E_VIDEO'] : undefined
const claudeTools = e2eClaude ? fakeClaudeTools(e2eClaude) : undefined

let mainWindow: BrowserWindow | null = null
// Reads the line pictures with Claude Code (built when the app is ready, stopped when it quits).
let scanRunner: ReturnType<typeof createScanRunner> | undefined

// Makes the simpler versions of a song with Claude Code (built when the app is ready, stopped when it quits).
let simplifyRunner: ReturnType<typeof createSimplifyRunner> | undefined

// Ends any reading or simplifying that is going and removes its private folder.
function stopReading(): void {
  scanRunner?.stop()
  scanRunner?.cleanupNow()
  simplifyRunner?.stop()
  simplifyRunner?.cleanupNow()
}
// The Python helper that reads videos (made on the first video request, stopped when the app quits).
let videoHelper: Helper | undefined

function getVideoHelper(): Helper {
  videoHelper ??= createHelper(
    helperPaths({
      packaged: app.isPackaged,
      resourcesPath: process.resourcesPath,
      appPath: app.getAppPath(),
      platform: process.platform,
      env: process.env
    })
  )
  return videoHelper
}

// Bar's settings and run history (built when the app is ready, closed when it quits).
let historyDb: HistoryDb | undefined
let updater: Updater | undefined
// Stops the look at the sound output's health (set when the app is ready).
let stopWatchingHealth: (() => void) | undefined

// Loading can fail (no engine file). The controller then reports it and the app still opens.
const audio = createAudioController(loadEngine())

// Shows the "Import file" dialog. Resolves to the chosen path, or undefined when Bar cancels.
async function chooseSongFile(): Promise<string | undefined> {
  if (e2eImportFile) return e2eImportFile
  const options = {
    title: 'Import file',
    properties: ['openFile' as const],
    filters: [{ name: 'Music files', extensions: SONG_FILE_EXTENSIONS }]
  }
  const result = mainWindow
    ? await dialog.showOpenDialog(mainWindow, options)
    : await dialog.showOpenDialog(options)
  return result.canceled ? undefined : result.filePaths[0]
}

// Shows the "Scan sheet music" dialog. Resolves to the chosen paths, or undefined when Bar cancels.
async function chooseScanFiles(): Promise<string[] | undefined> {
  if (e2eScanFiles) return e2eScanFiles.split(delimiter).filter((path) => path.length > 0)
  const options = {
    title: 'Scan sheet music',
    properties: ['openFile' as const, 'multiSelections' as const],
    filters: [{ name: 'Sheet music', extensions: SCAN_FILE_EXTENSIONS }]
  }
  const result = mainWindow
    ? await dialog.showOpenDialog(mainWindow, options)
    : await dialog.showOpenDialog(options)
  return result.canceled ? undefined : result.filePaths
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 640,
    title: 'PianoLearner',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: !app.isPackaged,
      additionalArguments: forcedTheme ? [`--piano-theme=${forcedTheme}`] : []
    }
  })
  mainWindow = win
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null
  })
  // Exclusive and ASIO outputs take the whole device, so let go of it while this window is not in front
  // (other apps, like a browser, can then use the headphones) and open it again when it is back.
  const syncBackground = (): void => {
    if (win.isDestroyed()) return
    const away = !win.isFocused() || win.isMinimized() || !win.isVisible()
    void audio.setBackground(away)
  }
  for (const name of ['blur', 'minimize', 'hide', 'focus', 'restore', 'show'] as const) {
    win.on(name as 'blur', syncBackground)
  }
  // Windows shutdown or log off skips before-quit, so give the piano its speakers back here too.
  win.on('session-end', () => {
    stopReading()
    void videoHelper?.stop({ immediately: true })
    audio.stopSong()
    audio.stopMidi()
    audio.stop()
  })

  resetBusyOnReload(win.webContents, () => updater)
  win.webContents.on('render-process-gone', (_event, details) => {
    console.error('The screen process stopped:', details.reason)
  })

  const loading = rendererUrl
    ? win.loadURL(screenHash ? `${rendererUrl}#/${screenHash}` : rendererUrl)
    : win.loadFile(rendererFile, { hash: screenHash ? `/${screenHash}` : undefined })
  // No menu means no zoom shortcuts, so handle them here. Key down only.
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || !input.control) return
    const wc = win.webContents
    if (input.key === '=' || input.key === '+') {
      wc.setZoomLevel(Math.min(3, wc.getZoomLevel() + 0.5))
    } else if (input.key === '-') {
      wc.setZoomLevel(Math.max(-1, wc.getZoomLevel() - 0.5))
    } else if (input.key === '0') {
      wc.setZoomLevel(0)
    } else {
      return
    }
    event.preventDefault()
  })

  loading.catch((error: unknown) => {
    console.error('The app page could not load:', error)
    app.quit()
  })
}

// Must be called before the app is ready. It also overrides --no-sandbox, which
// the tests need when they run as root (CI containers). So the one escape hatch is
// an explicit --no-sandbox on a development run; a packaged app is always sandboxed.
// Windows still get `sandbox: true` in their own settings either way.
if (app.isPackaged || !process.argv.includes('--no-sandbox')) app.enableSandbox()

// Guards for every web contents, present and future.
app.on('web-contents-created', (_created, contents) => {
  contents.on('will-navigate', (event, url) => {
    if (!isAppUrl(url, appUrlConfig)) event.preventDefault()
  })
  contents.on('will-redirect', (event, url) => {
    if (!isAppUrl(url, appUrlConfig)) event.preventDefault()
  })
  // Deny every new window, including window.open.
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  // Deny the Bluetooth device picker. The other pickers are session events (see whenReady).
  contents.on('select-bluetooth-device', (event, _devices, callback) => {
    event.preventDefault()
    callback('')
  })
  contents.on('will-attach-webview', (event) => {
    event.preventDefault()
  })
})

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })

  app
    .whenReady()
    .then(() => {
      // The app asks for no permissions (camera, microphone, MIDI and so on yet).
      const ses = session.defaultSession
      ses.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
      ses.setPermissionCheckHandler(() => false)
      ses.setDevicePermissionHandler(() => false)
      // Deny the serial, USB and HID pickers. Registered once, on the one session.
      ses.on('select-serial-port', (event, _ports, _wc, callback) => {
        event.preventDefault()
        callback('')
      })
      ses.on('select-usb-device', (event, _details, callback) => {
        event.preventDefault()
        callback('')
      })
      ses.on('select-hid-device', (event, _details, callback) => {
        event.preventDefault()
        callback()
      })

      if (app.isPackaged) Menu.setApplicationMenu(null)
      // The saved sound settings (defaults when there is no file). Read once here, in the main process.
      const settingsFolder = app.getPath('userData')
      const settings = loadSettings(settingsFolder)
      const currentSettings = registerSettingsIpc(audio, settingsFolder, settings)
      registerAudioIpc(audio, currentSettings)
      // The history database (settings and finished runs). A broken file is moved aside inside openHistoryDb.
      historyDb = openHistoryDb(join(settingsFolder, 'pianolearner.db'))
      registerHistoryIpc(historyDb)
      // Updates of the installed app: a quiet check in the background, never in dev or tests.
      updater = createUpdater({ autoUpdater, isPackaged: app.isPackaged, send: sendUpdateStatus(() => mainWindow) })
      registerUpdatesIpc(updater)
      updater.start()
      // The video of a video song is kept for the review pictures until its song is saved or its scan removed.
      const videoKept: { control?: VideoControl } = {}
      const scanGone = async (scanId: string): Promise<void> => videoKept.control?.scanGone(scanId)
      // The song library. Each import runs in a worker thread (built next to this file).
      registerSongsIpc({
        folder: join(settingsFolder, 'songs'),
        scansFolder: join(settingsFolder, 'scans'),
        chooseFile: chooseSongFile,
        importFile: (path) => runImportInWorker(path, { workerFile: join(__dirname, 'importWorker.js') }),
        onScanGone: scanGone
      })
      // The scans of sheet music pictures, kept in a folder of their own.
      registerScansIpc({
        folder: join(settingsFolder, 'scans'),
        chooseFiles: chooseScanFiles,
        activeScanId: () => scanRunner?.activeScanId(),
        onScanGone: scanGone
      })
      // Claude Code reads each line picture (through Bar's own Claude account, never an API key).
      const runner = createScanRunner({
        folder: join(settingsFolder, 'scans'),
        onProgress: sendScanProgress(() => mainWindow),
        ...(claudeTools ?? {})
      })
      scanRunner = runner
      registerScannerIpc({
        runner,
        check: () =>
          checkClaude({
            scanArgs: scanCommandArgs(),
            ...(claudeTools ? { locate: claudeTools.locate, run: claudeTools.run } : {})
          })
      })
      // Claude Code writes the simpler versions of a song (text only, no tools), into the same songs folder.
      const simplifier = createSimplifyRunner({
        folder: join(settingsFolder, 'songs'),
        onProgress: sendSimplifyProgress(() => mainWindow),
        ...(claudeTools ?? {})
      })
      simplifyRunner = simplifier
      registerSimplifyIpc({ runner: simplifier })
      // Video import: the file dialog, the download, still pictures and the note reading. The helper starts on first use.
      videoKept.control = registerVideoIpc(ipcMain, {
        dialog,
        getWindow: () => mainWindow,
        helper: getVideoHelper,
        userData: settingsFolder,
        ...(e2eVideo ? { e2eFile: e2eVideo } : {})
      })
      createWindow()
      // Load the piano sound, then open the sound output (after the window exists, so it never
      // delays the window). The output opens with the piano already there, so the first sound is
      // the piano and not the simple stand-in tone. If the load fails the output still opens and
      // the Sound screen says why. The saved volume and piano speaker choice are applied with it.
      void startAudio(audio, currentSettings, pianoFolder())
      stopWatchingHealth = audio.watchHealth()
      // Start the piano watcher after the window exists. Key events go to the screen as they come.
      audio.startMidi(sendMidiEvents(() => mainWindow))
    })
    .catch((error: unknown) => {
      console.error('The app could not start:', error)
      app.quit()
    })
}

app.on('before-quit', () => {
  stopReading()
  void videoHelper?.stop({ immediately: true })
  stopWatchingHealth?.()
  audio.stopSong()
  audio.stopMidi()
  audio.stop()
  updater?.stop()
  historyDb?.close()
  historyDb = undefined
})

app.on('window-all-closed', () => {
  app.quit()
})
