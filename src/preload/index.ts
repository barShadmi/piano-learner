import { contextBridge, ipcRenderer } from 'electron'
import type { ClickEvent, MidiEvent, SongEvent, SongLoop, StartConfig, ToneArgs } from '../shared/audio'
import type { SoundSettings } from '../shared/settings'
import type { Draft } from '../shared/review'
import type {
  Calibration,
  VideoCancelReply,
  VideoDownloadReply,
  VideoFrameReply,
  VideoSaveDraftInput,
  VideoScanFrameReply,
  VideoPickReply,
  VideoProbeReply,
  VideoProgress,
  VideoSaveDraftReply,
  VideoScanReply,
  VideoDetailsReply,
  VideoSettingsInput,
  VideoSettingsReply
} from '../shared/video'
import type { UpdateStatus, UpdatesInfo } from '../shared/updates'
import type { HistoryRun, HistoryRunDetail, ProgressData, RunInput, StorageSnapshot } from '../shared/history'
import type { SongGetReply, SongImportReply, SongSummary } from '../shared/songs'
import type {
  SimplifyProgress,
  SimplifyStartReply,
  SimplifyStatusReply,
  SimplifyStopReply
} from '../shared/simplifyRun'
import type {
  CleanPageReply,
  CleanReply,
  LineImageReply,
  LinesListReply,
  LinesReply,
  LineToSave,
  ScanChooseReply,
  ScanPage,
  ScanPagesReply,
  ReviewReadReply,
  ReviewSaveReply,
  SaveReviewedReply,
  ScanPageReply,
  ScanProgress,
  ScannerCheckReply,
  ScannerResultReply,
  ScannerStartReply,
  ScannerStopReply,
  ScanRemoveReply,
  UnfinishedScan
} from '../shared/scans'

// The main process passes a forced theme as a command-line argument.
const themeArg = process.argv.find((arg) => arg.startsWith('--piano-theme='))
const themeValue = themeArg?.slice('--piano-theme='.length)
const forcedTheme = themeValue === 'light' || themeValue === 'dark' ? themeValue : undefined

// The screens may only ask these sound questions. The main process checks every input.
// Live playing sound never goes through here: it stays inside the native engine.
const audio = {
  state: () => ipcRenderer.invoke('audio:state'),
  listOutputs: () => ipcRenderer.invoke('audio:list-outputs'),
  start: (config?: StartConfig) => ipcRenderer.invoke('audio:start', config),
  testTone: (args?: ToneArgs) => ipcRenderer.invoke('audio:test-tone', args),
  status: () => ipcRenderer.invoke('audio:status'),
  setVolume: (volume: number) => ipcRenderer.invoke('audio:set-volume', volume)
}

// The sound settings Bar chooses. The main process checks the whole set it is sent and saves it.
const settings = {
  get: () => ipcRenderer.invoke('settings:get'),
  set: (next: SoundSettings) => ipcRenderer.invoke('settings:set', next)
}

// The piano. Key events arrive in batches. onEvents returns a function that stops listening.
// The screens never get ipcRenderer itself.
const midi = {
  status: () => ipcRenderer.invoke('midi:status'),
  reconnect: () => ipcRenderer.invoke('midi:reconnect'),
  onEvents: (callback: (events: MidiEvent[]) => void): (() => void) => {
    const listener = (_event: unknown, events: MidiEvent[]): void => callback(events)
    ipcRenderer.on('midi:event', listener)
    return () => {
      ipcRenderer.removeListener('midi:event', listener)
    }
  }
}

// Listen mode. The native engine plays the song; the screens only start it, stop it and read where it is.
const song = {
  play: (events: SongEvent[], fromMs: number, loop?: SongLoop) =>
    ipcRenderer.invoke('song:play', { events, fromMs, loop }),
  stop: () => ipcRenderer.invoke('song:stop'),
  position: () => ipcRenderer.invoke('song:position')
}

// Count-in and metronome clicks. The native engine makes them; the screens only send the times and stop them.
const clicks = {
  play: (events: ClickEvent[]) => ipcRenderer.invoke('clicks:play', { events }),
  stop: () => ipcRenderer.invoke('clicks:stop')
}

// The delay test asks for the numbers, forgets them, and saves or shows the report. It never plays or times sound.
const latency = {
  summary: () => ipcRenderer.invoke('latency:summary'),
  clear: () => ipcRenderer.invoke('latency:clear'),
  save: () => ipcRenderer.invoke('latency:save'),
  showFile: () => ipcRenderer.invoke('latency:open-folder')
}

// Bar's saved settings. `all` is one synchronous call, made once at start to fill the screen's copy; `set` and
// `remove` are fire and forget. The main process checks every key and value and keeps them in the history database.
const storage = {
  all: (): StorageSnapshot => {
    const reply: unknown = ipcRenderer.sendSync('storage:all')
    return typeof reply === 'object' && reply !== null ? (reply as StorageSnapshot) : {}
  },
  set: (key: string, value: string): void => ipcRenderer.send('storage:set', key, value),
  remove: (key: string): void => ipcRenderer.send('storage:remove', key)
}

// The history of finished runs. The main process checks the run and the list questions.
const history = {
  addRun: (run: RunInput): Promise<number | undefined> => ipcRenderer.invoke('history:add', run),
  listRuns: (songId?: string, limit?: number): Promise<HistoryRun[]> =>
    ipcRenderer.invoke('history:list', { songId, limit }),
  getRun: (id: number): Promise<HistoryRunDetail | undefined> => ipcRenderer.invoke('history:get', id),
  progress: (offsetMinutes: number, timeZone?: string): Promise<ProgressData> =>
    ipcRenderer.invoke('history:progress', timeZone === undefined ? { offsetMinutes } : { offsetMinutes, timeZone })
}

// Updates of the installed app. The main process does the checking; the screen asks and listens.
const updates = {
  status: (): Promise<UpdatesInfo> => ipcRenderer.invoke('updates:status'),
  check: (): Promise<void> => ipcRenderer.invoke('updates:check'),
  install: (): Promise<void> => ipcRenderer.invoke('updates:install'),
  practising: (on: boolean): Promise<void> => ipcRenderer.invoke('updates:practising', on),
  onStatus: (callback: (status: UpdateStatus) => void): (() => void) => {
    const listener = (_event: unknown, status: UpdateStatus): void => callback(status)
    ipcRenderer.on('updates:onStatus', listener)
    return () => {
      ipcRenderer.removeListener('updates:onStatus', listener)
    }
  }
}

// The song library. The screens only ask for the list, one song by id, or an import (the file dialog is in the main process).
const songs = {
  list: (): Promise<SongSummary[]> => ipcRenderer.invoke('songs:list'),
  get: (id: string): Promise<SongGetReply> => ipcRenderer.invoke('songs:get', id),
  import: (): Promise<SongImportReply> => ipcRenderer.invoke('songs:import'),
  remove: (id: string): Promise<boolean> => ipcRenderer.invoke('songs:remove', id),
  // Saves the reviewed song of a scan. The main process builds it from the saved draft; no notes or paths are sent.
  saveReviewed: (scanId: string, title: string, composer?: string): Promise<SaveReviewedReply> =>
    ipcRenderer.invoke('songs:saveReviewed', { scanId, title, composer })
}

// Scan sheet music. The screens never give a path: the main process opens the dialog and reads the files.
// They send page pictures back to be saved, and ask for a page by its index (from 0).
const scans = {
  choose: (scanId?: string): Promise<ScanChooseReply> => ipcRenderer.invoke('scan:choose', scanId),
  savePages: (scanId: string, pages: ScanPage[]): Promise<ScanPagesReply> =>
    ipcRenderer.invoke('scan:save-pages', { scanId, pages }),
  removePage: (scanId: string, index: number): Promise<ScanPagesReply> =>
    ipcRenderer.invoke('scan:remove-page', { scanId, index }),
  page: (scanId: string, index: number): Promise<ScanPageReply> => ipcRenderer.invoke('scan:page', { scanId, index }),
  // The cleaned copy of a page: a PNG, saved next to the page. The main process checks the bytes.
  saveClean: (scanId: string, index: number, data: Uint8Array): Promise<CleanReply> =>
    ipcRenderer.invoke('scan:save-clean', { scanId, index, data }),
  cleanPage: (scanId: string, index: number): Promise<CleanPageReply> =>
    ipcRenderer.invoke('scan:clean-page', { scanId, index }),
  removeClean: (scanId: string, index: number): Promise<CleanReply> =>
    ipcRenderer.invoke('scan:remove-clean', { scanId, index }),
  // The lines of one page (the boxes and the cut picture of each line, as PNG bytes). The main process checks them.
  saveLines: (scanId: string, pageIndex: number, lines: LineToSave[]): Promise<LinesReply> =>
    ipcRenderer.invoke('scan:save-lines', { scanId, pageIndex, lines }),
  lines: (scanId: string): Promise<LinesListReply> => ipcRenderer.invoke('scan:lines', { scanId }),
  lineImage: (scanId: string, pageIndex: number, lineIndex: number): Promise<LineImageReply> =>
    ipcRenderer.invoke('scan:line-image', { scanId, pageIndex, lineIndex }),
  // The review draft of a scan, saved on every change and read when the review screen opens.
  saveReview: (scanId: string, draft: Draft): Promise<ReviewSaveReply> =>
    ipcRenderer.invoke('scans:saveReview', { scanId, draft }),
  review: (scanId: string): Promise<ReviewReadReply> => ipcRenderer.invoke('scans:review', { scanId }),
  // The scans that were started and have no saved song, and removing one (the whole folder) by its id.
  unfinished: (): Promise<UnfinishedScan[]> => ipcRenderer.invoke('scans:list'),
  remove: (scanId: string): Promise<ScanRemoveReply> => ipcRenderer.invoke('scans:remove', { scanId })
}

// Claude reads the line pictures of a scan (in the main process). The screens give a scan id and nothing else:
// no path, no prompt, no model. Progress arrives as events; onProgress returns a function that stops listening.
const scanner = {
  check: (): Promise<ScannerCheckReply> => ipcRenderer.invoke('scanner:check'),
  start: (scanId: string, redo?: boolean): Promise<ScannerStartReply> =>
    ipcRenderer.invoke('scanner:start', { scanId, redo: redo === true }),
  stop: (): Promise<ScannerStopReply> => ipcRenderer.invoke('scanner:stop'),
  result: (scanId: string): Promise<ScannerResultReply> => ipcRenderer.invoke('scanner:result', { scanId }),
  onProgress: (callback: (event: ScanProgress) => void): (() => void) => {
    const listener = (_event: unknown, progress: ScanProgress): void => callback(progress)
    ipcRenderer.on('scanner:progress', listener)
    return () => {
      ipcRenderer.removeListener('scanner:progress', listener)
    }
  }
}

// Claude makes simpler versions of a song (in the main process). The screens give a song id and nothing else:
// no path, no text, no model. Progress arrives as events; onProgress returns a function that stops listening.
const simplify = {
  start: (songId: string): Promise<SimplifyStartReply> => ipcRenderer.invoke('simplify:start', { songId }),
  stop: (): Promise<SimplifyStopReply> => ipcRenderer.invoke('simplify:stop'),
  status: (): Promise<SimplifyStatusReply> => ipcRenderer.invoke('simplify:status'),
  onProgress: (callback: (event: SimplifyProgress) => void): (() => void) => {
    const listener = (_event: unknown, progress: SimplifyProgress): void => callback(progress)
    ipcRenderer.on('simplify:progress', listener)
    return () => {
      ipcRenderer.removeListener('simplify:progress', listener)
    }
  }
}

// Video import. The screens hold a video id and never a path: the main process opens the dialog, keeps the
// path, and checks every link, time and mark. Progress arrives as events; onProgress returns a function that stops listening.
const video = {
  pick: (): Promise<VideoPickReply> => ipcRenderer.invoke('video:pick'),
  download: (url: string): Promise<VideoDownloadReply> => ipcRenderer.invoke('video:download', { url }),
  probe: (videoId: string): Promise<VideoProbeReply> => ipcRenderer.invoke('video:probe', { videoId }),
  frame: (videoId: string, timeS: number): Promise<VideoFrameReply> =>
    ipcRenderer.invoke('video:frame', { videoId, timeS }),
  scan: (videoId: string, calibration: Calibration): Promise<VideoScanReply> =>
    ipcRenderer.invoke('video:scan', { videoId, calibration }),
  // The picture of a video song at a beat, for the review screen. Only a scan id and a beat are sent.
  frameForScan: (input: { scanId: string; beat: number }): Promise<VideoScanFrameReply> =>
    ipcRenderer.invoke('video:frameForScan', { scanId: input.scanId, beat: input.beat }),
  saveDraft: (input: VideoSaveDraftInput): Promise<VideoSaveDraftReply> =>
    ipcRenderer.invoke('video:saveDraft', input),
  // What was kept for a video song (its scan notes and song settings), and saving new song settings. Only ids and numbers.
  details: (scanId: string): Promise<VideoDetailsReply> => ipcRenderer.invoke('video:details', { scanId }),
  saveSettings: (input: VideoSettingsInput): Promise<VideoSettingsReply> =>
    ipcRenderer.invoke('video:saveSettings', {
      scanId: input.scanId,
      settings: input.settings,
      startS: input.startS,
      bpm: input.bpm
    }),
  cancel: (): Promise<VideoCancelReply> => ipcRenderer.invoke('video:cancel'),
  onProgress: (callback: (event: VideoProgress) => void): (() => void) => {
    const listener = (_event: unknown, progress: VideoProgress): void => callback(progress)
    ipcRenderer.on('video:progress', listener)
    return () => {
      ipcRenderer.removeListener('video:progress', listener)
    }
  }
}

// forcedTheme is added only when it is set, so a normal launch exposes just version, audio, latency, midi, settings, storage, history, updates, song, clicks, songs, scans, scanner, simplify and video.
const api = {
  version: '0.0.1',
  audio,
  latency,
  midi,
  settings,
  storage,
  history,
  updates,
  song,
  clicks,
  songs,
  scans,
  scanner,
  simplify,
  video,
  ...(forcedTheme ? { forcedTheme } : {})
}

contextBridge.exposeInMainWorld('pianoLearner', api)
