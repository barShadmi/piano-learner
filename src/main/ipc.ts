import { app, ipcMain, shell, type BrowserWindow } from 'electron'
import { writeFileSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { isStorageKey } from '../shared/history'
import type { MidiEvent } from '../shared/audio'
import type { LatencySaveReply } from '../shared/latency'
import type { VolumeReply } from '../shared/audio'
import { checkSettings, type SettingsSetReply, type SoundSettings } from '../shared/settings'
import { isSongId, type SongGetReply, type SongImportReply, type SongSummary } from '../shared/songs'
import {
  FILE_NOT_READ,
  FILE_NOT_SCANNABLE,
  FILE_TOO_BIG,
  MAX_SCAN_FILE_BYTES,
  MAX_SCAN_PAGES,
  TOO_MANY_PAGES,
  PAGE_NOT_FOUND,
  READING_NOT_STARTED,
  SCAN_NOT_FOUND,
  REVIEW_NOT_FOUND,
  SCAN_NOT_STARTED,
  DEFAULT_SCAN_TITLE,
  SONG_NOT_SAVED,
  checkLineRef,
  checkPageRef,
  checkSaveClean,
  checkSaveLines,
  checkSavePages,
  checkSaveReview,
  checkSaveReviewed,
  checkScanRef,
  checkScannerStart,
  isScanId,
  scanFileType,
  type CleanReply,
  type LineImageReply,
  type LinesListReply,
  type LinesReply,
  type ReviewReadReply,
  type ReviewSaveReply,
  type SaveReviewedReply,
  type ScanChooseReply,
  type ScanFile,
  type ScanProgress,
  type ScannerResultReply,
  type ScannerStartReply,
  type ScannerStopReply,
  type ScanPageReply,
  type CleanPageReply,
  type ScanPagesReply,
  type ScanRemoveReply,
  type UnfinishedScan
} from '../shared/scans'
import type { HistoryRun, HistoryRunDetail, ProgressData } from '../shared/history'
import type { AudioController } from './audioController'
import type { HistoryDb } from './historyDb'
import type { ClaudeCheck } from './claude/check'
import type { ScanRunner } from './claude/scanRunner'
import type { SimplifyRunner } from './claude/simplifyRunner'
import {
  SIMPLIFY_NOT_STARTED,
  checkSimplifyStart,
  type SimplifyProgress,
  type SimplifyStartReply,
  type SimplifyStatusReply,
  type SimplifyStopReply
} from '../shared/simplifyRun'
import { parseClickPlay, parseSongPlay, parseStartConfig, parseToneArgs, parseVolume } from './audioValidate'
import type { ImportResult } from './import'
import { deleteSong, getSong, listSongs, saveSong } from './songStore'
import {
  createScan,
  listPages,
  listUnfinishedScans,
  markScanFinished,
  readVideoSource,
  readCleanChoice,
  readLineImage,
  readLines,
  readPage,
  readReviewDraft,
  removeClean,
  removePage,
  removeScan,
  saveClean,
  saveLines,
  savePages,
  saveReviewDraft,
  scanExists
} from './scanStore'
import { saveSettings } from './settingsStore'
import { DEFAULT_VIDEO_TITLE } from '../shared/video'

export interface SongsIpcOptions {
  /** The songs folder in the user data folder. */
  folder: string
  /** The scans folder, where the saved review drafts are. Only used to build a song from a draft by its scan id. */
  scansFolder: string
  /** Shows the file dialog. Resolves to the chosen path, or undefined when Bar cancels. */
  chooseFile: () => Promise<string | undefined>
  /** Imports one file (in a worker thread). */
  importFile: (path: string) => Promise<ImportResult>
  /** Called after a song was saved from a scan, so what is kept for the scan (like its video) can go. */
  onScanGone?: (scanId: string) => void | Promise<void>
}

// The song library questions. The renderer never gives a path: the import dialog is opened here,
// and a song is only read by its id (checked to be a UUID).
export function registerSongsIpc({ folder, scansFolder, chooseFile, importFile, onScanGone }: SongsIpcOptions): void {
  ipcMain.handle('songs:list', async (): Promise<SongSummary[]> => listSongs(folder))
  ipcMain.handle('songs:get', (_event, id: unknown): SongGetReply => {
    const song = isSongId(id) ? getSong(folder, id) : undefined
    return song ? { ok: true, song } : { ok: false, error: 'This song could not be found.' }
  })
  ipcMain.handle('songs:remove', (_event, id: unknown): boolean => isSongId(id) && deleteSong(folder, id) > 0)
  ipcMain.handle('songs:import', async (): Promise<SongImportReply> => {
    const picked = await chooseFile()
    if (picked === undefined) return { ok: false, cancelled: true }
    const result = await importFile(picked)
    if (!result.ok) return { ok: false, error: result.error }
    try {
      return { ok: true, song: saveSong(folder, result.song) }
    } catch (error) {
      console.error('The song could not be saved:', error)
      return { ok: false, error: 'The song could not be saved.' }
    }
  })
  // Saves the song Bar reviewed. The renderer gives a scan id, a title and a composer. The notes come from the
  // draft saved in the scan folder, so the renderer never sends notes or a path. The song gets a new id.
  ipcMain.handle('songs:saveReviewed', async (_event, input: unknown): Promise<SaveReviewedReply> => {
    const checked = checkSaveReviewed(input)
    if (!checked.ok) return checked
    const saved = await readReviewDraft(scansFolder, checked.scanId)
    if (!saved.ok) return saved
    if (!saved.draft) return { ok: false, error: REVIEW_NOT_FOUND }
    // A scan read from a video has its marker, and its song comes from a video, not a sheet.
    const videoSource = await readVideoSource(scansFolder, checked.scanId)
    const title = checked.title || (videoSource ? DEFAULT_VIDEO_TITLE : DEFAULT_SCAN_TITLE)
    // The composer Bar typed replaces the draft's; a blank one leaves it out (an undefined key is not saved).
    // A draft never joins a family: only the main process sets groupId (and level, when it makes a simpler version).
    const song = {
      ...saved.draft.song,
      groupId: undefined,
      level: undefined,
      title,
      composer: checked.composer,
      source: videoSource ? { kind: 'video' as const, ...videoSource } : { kind: 'sheet' as const, fileName: title }
    }
    try {
      const saved = saveSong(folder, song)
      // The scan has a song now, so it leaves the "Unfinished scans" list (its folder is kept).
      await markScanFinished(scansFolder, checked.scanId)
      // Anything kept for the scan (like its video, for the review pictures) is not needed any more.
      await onScanGone?.(checked.scanId)
      return { ok: true, song: saved }
    } catch (error) {
      console.error('The reviewed song could not be saved:', error)
      return { ok: false, error: SONG_NOT_SAVED }
    }
  })
}

const MAX_STORAGE_VALUE_CHARS = 100000
const DEFAULT_LIST_LIMIT = 100
const MAX_LIST_LIMIT = 500
const MAX_SONG_ID_CHARS = 200
// No time zone is more than 14 hours from UTC.
const MAX_TIME_ZONE_NAME = 64
const MAX_OFFSET_MINUTES = 14 * 60

// Bar's saved settings and his run history (the SQLite file). Every argument is checked here, and a database
// problem never reaches the screen: the app keeps working from the screen's own copy. `storage:all` is
// synchronous (the screen asks once at start); the others are fire and forget or plain questions.
export function registerHistoryIpc(db: HistoryDb): void {
  ipcMain.on('storage:all', (event) => {
    try {
      event.returnValue = db.kvAll()
    } catch (error) {
      console.error('The saved settings could not be read:', error)
      event.returnValue = {}
    }
  })
  ipcMain.on('storage:set', (_event, key: unknown, value: unknown) => {
    if (!isStorageKey(key) || typeof value !== 'string' || value.length > MAX_STORAGE_VALUE_CHARS) return
    try {
      db.kvSet(key, value)
    } catch (error) {
      console.error('A setting could not be saved:', error)
    }
  })
  ipcMain.on('storage:remove', (_event, key: unknown) => {
    if (!isStorageKey(key)) return
    try {
      db.kvRemove(key)
    } catch (error) {
      console.error('A setting could not be removed:', error)
    }
  })
  ipcMain.handle('history:add', (_event, run: unknown): number | undefined => {
    try {
      return db.addRun(run)
    } catch (error) {
      console.error('The run could not be saved:', error)
      return undefined
    }
  })
  ipcMain.handle('history:get', (_event, id: unknown): HistoryRunDetail | undefined => {
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1) return undefined
    try {
      return db.getRun(id)
    } catch (error) {
      console.error('The run could not be read:', error)
      return undefined
    }
  })
  ipcMain.handle('history:list', (_event, input: unknown): HistoryRun[] => {
    const { songId, limit } = (typeof input === 'object' && input !== null ? input : {}) as {
      songId?: unknown
      limit?: unknown
    }
    const song = typeof songId === 'string' && songId.length <= MAX_SONG_ID_CHARS ? songId : undefined
    const count =
      typeof limit === 'number' && Number.isFinite(limit)
        ? Math.min(MAX_LIST_LIMIT, Math.max(1, Math.floor(limit)))
        : DEFAULT_LIST_LIMIT
    try {
      return db.listRuns(song, count)
    } catch (error) {
      console.error('The runs could not be listed:', error)
      return []
    }
  })
  ipcMain.handle('history:progress', (_event, input: unknown): ProgressData => {
    const { offsetMinutes, timeZone } = (typeof input === 'object' && input !== null ? input : {}) as { offsetMinutes?: unknown; timeZone?: unknown }
    const offset =
      typeof offsetMinutes === 'number' && Number.isInteger(offsetMinutes) && Math.abs(offsetMinutes) <= MAX_OFFSET_MINUTES
        ? offsetMinutes
        : 0
    try {
      return typeof timeZone === 'string' && timeZone.length > 0 && timeZone.length <= MAX_TIME_ZONE_NAME ? db.progress(offset, timeZone) : db.progress(offset)
    } catch (error) {
      console.error('The progress could not be read:', error)
      return { rows: [], firstDays: [] }
    }
  })
}

const SCAN_BEING_READ = 'This scan is still being read. Stop it first or wait.'

export interface ScansIpcOptions {
  /** The scans folder in the user data folder. */
  folder: string
  /** Shows the file dialog. Resolves to the chosen paths, or undefined when Bar cancels. */
  chooseFiles: () => Promise<string[] | undefined>
  /** The scan Claude Code is reading now, if any. Such a scan cannot be removed. */
  activeScanId?: () => string | undefined
  /** Called after a scan folder was removed, so what is kept for it (like a video) can go too. */
  onScanGone?: (scanId: string) => void | Promise<void>
}

type ReadScanFile = { ok: true; file: ScanFile } | { ok: false; error: string }

// Reads one chosen file. The type is checked by its name and the size before the file is read.
async function readScanFile(path: string): Promise<ReadScanFile> {
  const name = basename(path)
  const type = scanFileType(name)
  if (!type) return { ok: false, error: FILE_NOT_SCANNABLE }
  try {
    if ((await stat(path)).size > MAX_SCAN_FILE_BYTES) return { ok: false, error: FILE_TOO_BIG }
    const bytes = await readFile(path)
    return { ok: true, file: { name, kind: type.kind, ext: type.ext, data: new Uint8Array(bytes) } }
  } catch {
    return { ok: false, error: FILE_NOT_READ }
  }
}

// The scan questions for "Scan sheet music". The renderer never gives a path: the file dialog is opened here.
// `scan:choose` takes an optional scan id to add files to a scan that is already open; without one it makes
// a new scan. Only a checked id is ever joined into a path.
export function registerScansIpc({ folder, chooseFiles, activeScanId, onScanGone }: ScansIpcOptions): void {
  ipcMain.handle('scan:choose', async (_event, scanId: unknown): Promise<ScanChooseReply> => {
    if (scanId !== undefined && !(isScanId(scanId) && (await scanExists(folder, scanId)))) {
      return { ok: false, error: SCAN_NOT_FOUND }
    }
    const paths = await chooseFiles()
    if (paths === undefined || paths.length === 0) return { ok: false, cancelled: true }
    // Each photo is one page. The pages the scan has and the photos chosen must fit in 40, checked before any file is read.
    const photos = paths.filter((path) => scanFileType(basename(path))?.kind === 'image').length
    const current = isScanId(scanId) ? (await listPages(folder, scanId)).length : 0
    if (current + photos > MAX_SCAN_PAGES) return { ok: false, error: TOO_MANY_PAGES }
    const files: ScanFile[] = []
    for (const path of paths) {
      const read = await readScanFile(path)
      if (!read.ok) return read
      files.push(read.file)
    }
    try {
      const id = isScanId(scanId) ? scanId : await createScan(folder)
      return { ok: true, scanId: id, files }
    } catch (error) {
      console.error('The scan could not be started:', error)
      return { ok: false, error: SCAN_NOT_STARTED }
    }
  })
  // The unfinished scans (no input: the folder is fixed here), and removing one by its id (checked as a UUID).
  ipcMain.handle('scans:list', async (): Promise<UnfinishedScan[]> => listUnfinishedScans(folder))
  ipcMain.handle('scans:remove', async (_event, input: unknown): Promise<ScanRemoveReply> => {
    const checked = checkScanRef(input)
    if (!checked.ok) return checked
    if (activeScanId?.() === checked.scanId) return { ok: false, error: SCAN_BEING_READ }
    const removed = await removeScan(folder, checked.scanId)
    if (removed.ok) await onScanGone?.(checked.scanId)
    return removed
  })
  ipcMain.handle('scan:save-pages', async (_event, input: unknown): Promise<ScanPagesReply> => {
    const checked = checkSavePages(input)
    if (!checked.ok) return checked
    return savePages(folder, checked.scanId, checked.pages)
  })
  ipcMain.handle('scan:remove-page', async (_event, input: unknown): Promise<ScanPagesReply> => {
    const checked = checkPageRef(input)
    if (!checked.ok) return checked
    return removePage(folder, checked.scanId, checked.index)
  })
  ipcMain.handle('scan:page', async (_event, input: unknown): Promise<ScanPageReply> => {
    const checked = checkPageRef(input)
    if (!checked.ok) return checked
    const page = await readPage(folder, checked.scanId, checked.index)
    return page ? { ok: true, ext: page.ext, data: page.data } : { ok: false, error: PAGE_NOT_FOUND }
  })
  // The cleaned copy of a page. The bytes are checked as a PNG before they are saved next to the page.
  ipcMain.handle('scan:save-clean', async (_event, input: unknown): Promise<CleanReply> => {
    const checked = checkSaveClean(input)
    if (!checked.ok) return checked
    return saveClean(folder, checked.scanId, checked.index, checked.data)
  })
  ipcMain.handle('scan:clean-page', async (_event, input: unknown): Promise<CleanPageReply> => {
    const checked = checkPageRef(input)
    if (!checked.ok) return checked
    const stored = await readCleanChoice(folder, checked.scanId, checked.index)
    if (!stored) return { ok: false, error: PAGE_NOT_FOUND }
    return stored.choice === 'original' ? { ok: true, choice: 'original' } : { ok: true, ext: 'png', data: stored.data }
  })
  // Removes the cleaned copy of a page, so the original is used again.
  ipcMain.handle('scan:remove-clean', async (_event, input: unknown): Promise<CleanReply> => {
    const checked = checkPageRef(input)
    if (!checked.ok) return checked
    return removeClean(folder, checked.scanId, checked.index)
  })
  // The lines of one page: the boxes and the cut picture of each line. The pictures are checked as PNGs
  // before they are saved, and the boxes as whole numbers.
  ipcMain.handle('scan:save-lines', async (_event, input: unknown): Promise<LinesReply> => {
    const checked = checkSaveLines(input)
    if (!checked.ok) return checked
    return saveLines(folder, checked.scanId, checked.pageIndex, checked.lines)
  })
  // The review draft of a scan (the song Claude read plus its line spans). It is checked before it is saved.
  ipcMain.handle('scans:saveReview', async (_event, input: unknown): Promise<ReviewSaveReply> => {
    const checked = checkSaveReview(input)
    if (!checked.ok) return checked
    return saveReviewDraft(folder, checked.scanId, checked.draft)
  })
  ipcMain.handle('scans:review', async (_event, input: unknown): Promise<ReviewReadReply> => {
    const checked = checkScanRef(input)
    if (!checked.ok) return checked
    return readReviewDraft(folder, checked.scanId)
  })
  // The boxes of every page's lines, in page order (the content of lines.json).
  ipcMain.handle('scan:lines', async (_event, input: unknown): Promise<LinesListReply> => {
    const checked = checkScanRef(input)
    if (!checked.ok) return checked
    return readLines(folder, checked.scanId)
  })
  // One line's cut picture, by its page index and line index (both from 0).
  ipcMain.handle('scan:line-image', async (_event, input: unknown): Promise<LineImageReply> => {
    const checked = checkLineRef(input)
    if (!checked.ok) return checked
    return readLineImage(folder, checked.scanId, checked.pageIndex, checked.lineIndex)
  })
}

export interface ScannerIpcOptions {
  /** Reads the line pictures with Claude, one at a time. */
  runner: ScanRunner
  /** Checks that Claude Code is installed and signed in. */
  check: () => Promise<ClaudeCheck>
}

// The scanner: Claude reads the line pictures of a scan. The renderer only gives a scan id (checked as a
// UUID) and whether to try the failed lines again; paths, the model and the arguments are made here. Nothing
// rejects: a bad request or a problem comes back as a plain reply. Progress goes to the window as
// 'scanner:progress' events (see sendScanProgress).
export function registerScannerIpc({ runner, check }: ScannerIpcOptions): void {
  ipcMain.handle('scanner:check', async (): Promise<ClaudeCheck> => {
    try {
      return await check()
    } catch {
      return { status: 'unknown', text: 'Claude Code could not be checked. Try again.' }
    }
  })
  ipcMain.handle('scanner:start', async (_event, input: unknown): Promise<ScannerStartReply> => {
    const checked = checkScannerStart(input)
    if (!checked.ok) return checked
    try {
      return await runner.start(checked.scanId, { redo: checked.redo })
    } catch {
      return { ok: false, error: READING_NOT_STARTED }
    }
  })
  ipcMain.handle('scanner:stop', (): ScannerStopReply => {
    runner.stop()
    return { ok: true }
  })
  ipcMain.handle('scanner:result', async (_event, input: unknown): Promise<ScannerResultReply> => {
    const checked = checkScanRef(input)
    if (!checked.ok) return checked
    try {
      return await runner.result(checked.scanId)
    } catch {
      return { ok: false, error: SCAN_NOT_FOUND }
    }
  })
}

export interface SimplifyIpcOptions {
  /** Makes the simpler versions of a song with Claude, one level at a time. */
  runner: SimplifyRunner
}

// Simpler versions made by Claude. The renderer only gives a song id (checked as a UUID): the song is loaded
// here, and no path, text, model or arguments ever come from the screen. Nothing rejects: a bad request or a
// problem comes back as a plain reply. Progress goes to the window as 'simplify:progress' events.
export function registerSimplifyIpc({ runner }: SimplifyIpcOptions): void {
  ipcMain.handle('simplify:start', async (_event, input: unknown): Promise<SimplifyStartReply> => {
    const checked = checkSimplifyStart(input)
    if (!checked.ok) return checked
    try {
      return await runner.start(checked.songId)
    } catch {
      return { ok: false, error: SIMPLIFY_NOT_STARTED }
    }
  })
  ipcMain.handle('simplify:stop', (): SimplifyStopReply => {
    runner.stop()
    return { ok: true }
  })
  ipcMain.handle('simplify:status', (): SimplifyStatusReply => runner.status())
}

// Gives each simplify progress event to the screen. Does nothing when there is no window.
export function sendSimplifyProgress(getWindow: () => BrowserWindow | null): (event: SimplifyProgress) => void {
  return (event) => {
    const win = getWindow()
    if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return
    win.webContents.send('simplify:progress', event)
  }
}

// Gives each progress event to the screen. Does nothing when there is no window. Only this window is told.
export function sendScanProgress(getWindow: () => BrowserWindow | null): (event: ScanProgress) => void {
  return (event) => {
    const win = getWindow()
    if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return
    win.webContents.send('scanner:progress', event)
  }
}

// Only the sound questions the Sound screen may ask. Each one checks its input,
// and none of them rejects: a bad request comes back as a plain reply.
// `currentSettings` is the saved settings. A start with no input (Start sound, Try again) uses them.
export function registerAudioIpc(audio: AudioController, currentSettings: () => SoundSettings): void {
  ipcMain.handle('audio:state', () => audio.state())
  ipcMain.handle('audio:list-outputs', () => audio.listOutputs())
  ipcMain.handle('audio:start', (_event, input: unknown) => {
    if (input === undefined || input === null) return audio.retry(currentSettings())
    const parsed = parseStartConfig(input)
    if (!parsed.ok) return { phase: 'failed', error: parsed.error, piano: audio.state().piano }
    return audio.start(parsed.value)
  })
  // The volume while Bar drags the slider. It only changes the level; the saved setting is written by settings:set.
  ipcMain.handle('audio:set-volume', (_event, input: unknown): VolumeReply => {
    const parsed = parseVolume(input)
    if (!parsed.ok) return parsed
    audio.setVolume(parsed.value)
    return { ok: true }
  })
  ipcMain.handle('audio:test-tone', (_event, input: unknown) => {
    const parsed = parseToneArgs(input)
    if (!parsed.ok) return { ok: false, error: parsed.error }
    return audio.testTone(parsed.value)
  })
  ipcMain.handle('audio:status', () => audio.status())
  // The piano questions: the status, and a reconnect. Key events go to the screen by sendMidiEvents.
  ipcMain.handle('midi:status', () => audio.midiStatus())
  ipcMain.handle('midi:reconnect', () => audio.reconnectMidi())
  // Listen mode: the engine plays the song. The events are checked here before they reach the engine.
  ipcMain.handle('song:play', (_event, input: unknown) => {
    const parsed = parseSongPlay(input)
    if (!parsed.ok) return parsed
    return audio.playSong(parsed.value.events, parsed.value.fromMs, parsed.value.loop)
  })
  ipcMain.handle('song:stop', () => audio.stopSong())
  ipcMain.handle('song:position', () => audio.songPosition())
  // Count-in and metronome clicks. The clicks are checked here before they reach the engine.
  ipcMain.handle('clicks:play', (_event, input: unknown) => {
    const parsed = parseClickPlay(input)
    if (!parsed.ok) return parsed
    return audio.playClicks(parsed.value)
  })
  ipcMain.handle('clicks:stop', () => audio.stopClicks())
  registerLatencyIpc(audio)
}

// The sound settings. The renderer only sends the whole set; it is checked with checkSettings and
// saved to the fixed settings file in `folder` (the user data folder). Then the sound is applied.
// `initial` is what was loaded at start, so settings:get answers without reading the disk.
// Returns a function that gives the settings saved now (used by the sound start).
export function registerSettingsIpc(audio: AudioController, folder: string, initial: SoundSettings): () => SoundSettings {
  let current = initial
  ipcMain.handle('settings:get', (): SoundSettings => current)
  ipcMain.handle('settings:set', async (_event, input: unknown): Promise<SettingsSetReply> => {
    const checked = checkSettings(input, process.platform)
    if (!checked.ok) return checked
    const next = checked.value
    try {
      saveSettings(folder, next)
    } catch (error) {
      console.error('The sound settings could not be saved:', error)
      return { ok: false, error: 'The settings could not be saved.' }
    }
    current = next
    const state = await audio.applySettings(next)
    return { ok: true, settings: next, state }
  })
  return () => current
}

// The delay test. The renderer only asks; no input from it is used. The report files always
// have these two fixed names in the app's user data folder, and the folder is opened only for
// the file this process saved.
function registerLatencyIpc(audio: AudioController): void {
  let savedReport: string | undefined
  ipcMain.handle('latency:summary', () => audio.latencySummary())
  ipcMain.handle('latency:clear', () => audio.clearLatency())
  ipcMain.handle('latency:save', (): LatencySaveReply => {
    const report = audio.latencyReport(new Date())
    if (!report.ok) return report
    const folder = app.getPath('userData')
    const textPath = join(folder, 'latency-report.txt')
    try {
      writeFileSync(textPath, report.text, 'utf8')
      writeFileSync(join(folder, 'latency-report.json'), report.json, 'utf8')
    } catch (error) {
      console.error('The delay report could not be saved:', error)
      return { ok: false, error: 'The report could not be saved.' }
    }
    savedReport = textPath
    return { ok: true, path: textPath }
  })
  ipcMain.handle('latency:open-folder', () => {
    if (!savedReport) return { ok: false, error: 'Save the report first.' }
    shell.showItemInFolder(savedReport)
    return { ok: true }
  })
}

// Copies each batch of key events to the screen. Does nothing when there is no window.
// The screen is told only the events; the sound never waits for it.
export function sendMidiEvents(getWindow: () => BrowserWindow | null): (events: MidiEvent[]) => void {
  return (events) => {
    const win = getWindow()
    if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return
    win.webContents.send('midi:event', events)
  }
}
