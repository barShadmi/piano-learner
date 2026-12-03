import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm } from 'node:fs/promises'
import { basename, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { MAX_SONG_TEXT, isScanId } from '../../shared/scans'
import type { BrowserWindow, Dialog, IpcMain } from 'electron'
import type { Helper, RequestOptions } from '../helper/helperProcess'
import {
  DEFAULT_VIDEO_TITLE,
  MAX_TEMPO_CHOICE,
  MIN_TEMPO_CHOICE,
  VIDEO_BAD_CALIBRATION,
  VIDEO_BAD_ID,
  VIDEO_BAD_TIME,
  VIDEO_BAD_URL,
  VIDEO_NOT_AVAILABLE,
  VIDEO_BUSY,
  VIDEO_EXTENSIONS,
  checkCalibration,
  checkVideoNotes,
  checkVideoSettings,
  isVideoId,
  isYoutubeUrl,
  type VideoCancelReply,
  type VideoDetailsReply,
  type VideoDownloadReply,
  type VideoFrameReply,
  type VideoNote,
  type VideoPickReply,
  type VideoProbeReply,
  type VideoProgress,
  type VideoSaveDraftReply,
  type VideoScanFrameReply,
  type VideoScanReply,
  type VideoSettingsReply
} from '../../shared/video'
import { checkReviewDraft, createScan, removeScan, saveReviewDraft, saveVideoMarker } from '../scanStore'
import { createVideoKeep } from './videoKeep'
import { cleanFolder, createVideoStore } from './videoStore'

export interface VideoIpcOptions {
  dialog: Pick<Dialog, 'showOpenDialog'>
  getWindow: () => BrowserWindow | null
  /** Called on the first request only, so the helper is not started until a video is used. */
  helper: () => Helper
  userData: string
  /** End-to-end tests only: a video file to use instead of showing the dialog. main/index.ts never sets it in a packaged app. */
  e2eFile?: string
}

const MSG_WRONG_TYPE = 'Choose a video file (mp4, mkv, webm or mov).'
const MSG_INSIDE_APP_FOLDER = 'That file is inside the PianoLearner video folders. Choose a video from another folder.'
const MSG_CANCELLED = 'Reading stopped. Press Try again to start over.'
const MSG_DOWNLOAD_STOPPED = 'Download stopped.'
const MSG_BAD_ANSWER = 'The video reader gave an answer the app could not read. Try again.'
const MSG_NO_PICTURE = 'The picture could not be read. Try another time in the video.'
const MSG_NOT_SAVED = 'The notes could not be saved. Try reading the video again.'
const MSG_BAD_PATH_PICKED = 'That video file could not be found. Choose it again.'
const MSG_BAD_PATH = 'The downloaded video could not be found. Try the link again.'
const MSG_SETTINGS_NOT_SAVED = 'The song settings could not be saved.'
const MAX_TIME_S = 24 * 60 * 60
const LONG_JOB_MS = 60 * 60 * 1000

// Is the path inside this folder (or the folder itself)? Written so "videos-mine" is not inside "videos".
function isInside(folder: string, path: string): boolean {
  const rel = relative(resolve(folder), resolve(path))
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function checkNotes(value: unknown): VideoNote[] | undefined {
  return isRecord(value) ? checkVideoNotes(value.notes) : undefined
}

const MAX_BEAT = 100_000
// Beat 0 may be a little before the video starts (a pickup), but never by hours.
const MAX_START_S = 60 * 60

/** What the main side keeps for a video song's review pictures. */
export interface VideoControl {
  /** The scan is saved as a song or removed: forget its video and delete a downloaded copy. */
  scanGone(scanId: unknown): Promise<void>
  /** Ends when the start-up clean of the video folders is done. */
  ready: Promise<void>
  /** Ends when the pictures being taken in the background (the start of each line of a new draft) are done. Used by tests. */
  settled(): Promise<void>
}

export function registerVideoIpc(ipcMain: Pick<IpcMain, 'handle'>, options: VideoIpcOptions): VideoControl {
  const videosFolder = join(options.userData, 'videos')
  const tempFolder = join(options.userData, 'video-tmp')
  const scansFolder = join(options.userData, 'scans')
  const store = createVideoStore(videosFolder)
  const keep = createVideoKeep(scansFolder)
  let helper: Helper | undefined
  let busy = false
  let cancelRequested = false
  // Frame requests that came in while a job runs. They wait here, one at a time, and never get VIDEO_BUSY.
  let frameWaiters: Array<() => void> = []
  // Old downloads and half-made pictures from a run that did not finish. Nothing is read or written until this is done.
  const ready = Promise.all([cleanFolder(videosFolder), cleanFolder(tempFolder)]).then(() => undefined)

  function getHelper(): Helper {
    helper ??= options.helper()
    return helper
  }

  function sendProgress(videoId: string | undefined): NonNullable<RequestOptions['onProgress']> {
    return (progress, note) => {
      const win = options.getWindow()
      if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return
      const payload: VideoProgress = { progress }
      if (videoId !== undefined) payload.videoId = videoId
      if (note !== undefined) payload.note = note
      win.webContents.send('video:progress', payload)
    }
  }

  // Runs one helper job. Only one at a time. A cancel turns the helper's "stopped" error into a plain sentence.
  async function job<T>(work: () => Promise<T>, stoppedText = MSG_CANCELLED): Promise<{ ok: true; value: T } | { ok: false; error: string }> {
    if (busy) return { ok: false, error: VIDEO_BUSY }
    busy = true
    cancelRequested = false
    try {
      return { ok: true, value: await work() }
    } catch (error) {
      if (cancelRequested) return { ok: false, error: stoppedText }
      return { ok: false, error: error instanceof Error && error.message ? error.message : MSG_BAD_ANSWER }
    } finally {
      busy = false
      const waiting = frameWaiters
      frameWaiters = []
      for (const wake of waiting) wake()
    }
  }

  // Like job, but waits for a running job instead of being turned away.
  async function queuedJob<T>(work: () => Promise<T>): Promise<{ ok: true; value: T } | { ok: false; error: string }> {
    while (busy) await new Promise<void>((resolve) => frameWaiters.push(resolve))
    return job(work)
  }

  // The videos kept for the review pictures, by scan id. In memory only: after a restart the old downloads are
  // cleaned away above. The pictures Bar looked at (and the timing for them) are kept in the scan's folder (videoKeep),
  // so after a restart those still show and any other place has no picture.
  const kept = new Map<string, { videoId: string; startS: number; bpm: number }>()

  // Where beat 0 is in the video and the song's tempo: from memory, or from the scan's folder after a restart.
  async function timingOf(scanId: string): Promise<{ startS: number; bpm: number } | undefined> {
    const entry = kept.get(scanId)
    if (entry) return entry
    const info = await keep.read(scanId)
    return info && info.startS !== undefined ? { startS: info.startS, bpm: info.bpm } : undefined
  }

  // The picture at the start of every line is taken once, in the background, while the video is still there, and kept
  // with the draft. After a restart (the video is gone) those pictures still show. It stops when the scan is gone, when
  // the timing was changed (the pictures would not fit any more) or when two pictures in a row cannot be read.
  const prefetching = new Set<Promise<void>>()
  function prefetch(scanId: string, videoId: string, beats: number[]): void {
    const first = kept.get(scanId)
    if (!first) return
    const task: Promise<void> = (async () => {
      let failures = 0
      for (const beat of beats) {
        const entry = kept.get(scanId)
        const path = entry && entry.videoId === videoId ? store.get(videoId) : undefined
        if (!entry || !path || entry.startS !== first.startS || entry.bpm !== first.bpm || failures >= 2) return
        const timeS = Math.max(0, entry.startS + (beat * 60) / entry.bpm)
        if (timeS > MAX_TIME_S || (await keep.readFrame(scanId, timeS))) continue
        const reply = await readFrame(path, timeS)
        if (!reply.ok) {
          failures++
          continue
        }
        // The scan may have gone while the picture was made.
        if (kept.has(scanId)) await keep.cacheFrame(scanId, timeS, reply)
      }
    })()
      .catch((error) => console.error('The video pictures could not be kept:', error))
      .finally(() => prefetching.delete(task))
    prefetching.add(task)
  }

  function videoPath(input: unknown): string | undefined {
    return isRecord(input) && isVideoId(input.videoId) ? store.get(input.videoId) : undefined
  }

  ipcMain.handle('video:pick', async (): Promise<VideoPickReply> => {
    const dialogOptions = {
      title: 'Import video',
      properties: ['openFile' as const],
      filters: [{ name: 'Videos', extensions: VIDEO_EXTENSIONS }]
    }
    let picked: string | undefined
    if (options.e2eFile !== undefined) {
      picked = options.e2eFile
    } else {
      const win = options.getWindow()
      const result = win
        ? await options.dialog.showOpenDialog(win, dialogOptions)
        : await options.dialog.showOpenDialog(dialogOptions)
      picked = result.canceled ? undefined : result.filePaths[0]
    }
    if (picked === undefined) return { ok: false, cancelled: true }
    if (!isAbsolute(picked) || !VIDEO_EXTENSIONS.includes(extname(picked).slice(1).toLowerCase())) {
      return { ok: false, error: MSG_WRONG_TYPE }
    }
    // The app empties these two folders at start, so a file Bar picked must never live in them.
    if (isInside(videosFolder, picked) || isInside(tempFolder, picked)) return { ok: false, error: MSG_INSIDE_APP_FOLDER }
    // A file from the test hook must exist (a file from the dialog always does).
    if (options.e2eFile !== undefined && !existsSync(picked)) return { ok: false, error: MSG_BAD_PATH_PICKED }
    return { ok: true, videoId: store.add(picked, { fileName: basename(picked) }), name: basename(picked) }
  })

  ipcMain.handle('video:download', async (_event, input: unknown): Promise<VideoDownloadReply> => {
    if (!isRecord(input) || !isYoutubeUrl(input.url)) return { ok: false, error: VIDEO_BAD_URL }
    const url = input.url
    await ready
    const done = await job(
      () =>
        getHelper().request('download', { url, outDir: videosFolder }, {
          timeoutMs: LONG_JOB_MS,
          onProgress: sendProgress(undefined)
        }),
      MSG_DOWNLOAD_STOPPED
    )
    if (!done.ok) return done
    const reply = done.value
    const videoId = isRecord(reply) ? store.addDownload(reply.path, { url }) : undefined
    if (!videoId) return { ok: false, error: MSG_BAD_PATH }
    const title = isRecord(reply) && typeof reply.title === 'string' ? reply.title : ''
    return { ok: true, videoId, title }
  })

  ipcMain.handle('video:probe', async (_event, input: unknown): Promise<VideoProbeReply> => {
    const path = videoPath(input)
    if (!path) return { ok: false, error: VIDEO_BAD_ID }
    const done = await job(() => getHelper().request('probe', { path }))
    if (!done.ok) return done
    const r = done.value
    if (!isRecord(r) || !finite(r.width) || !finite(r.height) || !finite(r.fps) || !finite(r.frameCount) || !finite(r.durationS)) {
      return { ok: false, error: MSG_BAD_ANSWER }
    }
    return { ok: true, width: r.width, height: r.height, fps: r.fps, frameCount: r.frameCount, durationS: r.durationS }
  })

  // One still picture, as the helper makes it. Waits for a running job instead of being turned away.
  async function readFrame(
    path: string,
    timeS: number
  ): Promise<{ ok: true; data: Uint8Array; width: number; height: number; scale: number } | { ok: false; error: string }> {
    const out = join(tempFolder, `${randomUUID()}.jpg`)
    await ready
    const done = await queuedJob(async () => {
      try {
        await mkdir(tempFolder, { recursive: true })
        const answer = await getHelper().request('frame', { path, timeS, out })
        let data: Buffer
        try {
          data = await readFile(out)
        } catch {
          throw new Error(MSG_NO_PICTURE)
        }
        return { answer, data }
      } finally {
        await rm(out, { force: true })
      }
    })
    if (!done.ok) return done
    const { answer, data } = done.value
    if (!isRecord(answer) || !finite(answer.width) || !finite(answer.height) || !finite(answer.scale)) {
      return { ok: false, error: MSG_BAD_ANSWER }
    }
    return { ok: true, data: new Uint8Array(data), width: answer.width, height: answer.height, scale: answer.scale }
  }

  ipcMain.handle('video:frame', async (_event, input: unknown): Promise<VideoFrameReply> => {
    const path = videoPath(input)
    if (!path) return { ok: false, error: VIDEO_BAD_ID }
    const timeS = (input as Record<string, unknown>).timeS
    if (!finite(timeS) || timeS < 0 || timeS > MAX_TIME_S) return { ok: false, error: VIDEO_BAD_TIME }
    return readFrame(path, timeS)
  })

  // The picture of a video song at a beat, for the review screen. The screen gives a scan id and a beat; the
  // video, its start and its tempo are what was kept when the draft was saved.
  ipcMain.handle('video:frameForScan', async (_event, input: unknown): Promise<VideoScanFrameReply> => {
    if (!isRecord(input) || !isScanId(input.scanId) || !finite(input.beat) || input.beat < 0 || input.beat > MAX_BEAT) {
      return { ok: false, error: VIDEO_NOT_AVAILABLE }
    }
    const scanId = input.scanId
    const timing = await timingOf(scanId)
    if (!timing) return { ok: false, error: VIDEO_NOT_AVAILABLE }
    const timeS = Math.max(0, timing.startS + (input.beat * 60) / timing.bpm)
    if (timeS > MAX_TIME_S) return { ok: false, error: VIDEO_BAD_TIME }
    // A picture that was shown before is kept with the draft, so it still shows when the video is gone.
    const cached = await keep.readFrame(scanId, timeS)
    if (cached) return { ok: true, ...cached, timeS }
    const entry = kept.get(scanId)
    const path = entry ? store.get(entry.videoId) : undefined
    if (!path) return { ok: false, error: VIDEO_NOT_AVAILABLE }
    const reply = await readFrame(path, timeS)
    if (!reply.ok) return reply
    await keep.cacheFrame(scanId, timeS, reply)
    return { ...reply, timeS }
  })

  ipcMain.handle('video:scan', async (_event, input: unknown): Promise<VideoScanReply> => {
    const path = videoPath(input)
    if (!path) return { ok: false, error: VIDEO_BAD_ID }
    const calibration = checkCalibration((input as Record<string, unknown>).calibration)
    if (!calibration) return { ok: false, error: VIDEO_BAD_CALIBRATION }
    const videoId = (input as { videoId: string }).videoId
    const done = await job(() =>
      getHelper().request('scan', { path, calibration }, { timeoutMs: LONG_JOB_MS, onProgress: sendProgress(videoId) })
    )
    if (!done.ok) return done
    const notes = checkNotes(done.value)
    if (!notes) return { ok: false, error: MSG_BAD_ANSWER }
    return { ok: true, notes }
  })

  // Puts the notes read from a video into a new scan folder, as a review draft with a video marker, so the
  // review screen opens it like a scan. The notes, title and source are all checked here. No helper is needed.
  ipcMain.handle('video:saveDraft', async (_event, input: unknown): Promise<VideoSaveDraftReply> => {
    if (!isRecord(input)) return { ok: false, error: MSG_NOT_SAVED }
    const { videoId, title, draft, startS, notes, calibration } = input
    if (!isVideoId(videoId) || typeof title !== 'string' || title.length > MAX_SONG_TEXT) return { ok: false, error: MSG_NOT_SAVED }
    // The source comes from what the app knows about this video, never from the screen.
    const checkedSource = store.sourceOf(videoId)
    const checkedDraft = checkReviewDraft(draft)
    if (!checkedSource || !checkedDraft) return { ok: false, error: MSG_NOT_SAVED }
    // Where beat 0 is in the video. Without it the video is not kept and the review has no pictures.
    if (startS !== undefined && (!finite(startS) || startS < -MAX_START_S || startS > MAX_TIME_S)) {
      return { ok: false, error: MSG_NOT_SAVED }
    }
    // The notes the scan found and the keyboard marks are kept with the draft, so the review can change the song settings.
    const checkedNotes = notes === undefined ? undefined : checkVideoNotes(notes)
    const checkedCalibration = calibration === undefined ? undefined : checkCalibration(calibration)
    if ((notes !== undefined && !checkedNotes) || (calibration !== undefined && !checkedCalibration)) {
      return { ok: false, error: MSG_NOT_SAVED }
    }
    const named = {
      ...checkedDraft,
      song: { ...checkedDraft.song, title: title.trim() || DEFAULT_VIDEO_TITLE, source: { kind: 'video' as const, ...checkedSource } }
    }
    const scanId = await createScan(scansFolder)
    const marker = await saveVideoMarker(scansFolder, scanId, checkedSource)
    const saved = marker.ok ? await saveReviewDraft(scansFolder, scanId, named) : marker
    if (!saved.ok) {
      await removeScan(scansFolder, scanId)
      return { ok: false, error: MSG_NOT_SAVED }
    }
    // The review screen shows pictures of the video, so the video is kept until the song is saved or the scan is
    // removed (scanGone). With no start time there are no pictures, so a downloaded copy is not needed any more.
    const bpm = named.song.tempos[0]?.bpm
    if (startS !== undefined && finite(bpm) && bpm > 0) kept.set(scanId, { videoId, startS, bpm })
    else await store.discard(videoId)
    // Failing to keep the notes only means no song settings later: the draft itself is saved.
    if (finite(bpm) && bpm > 0 && (checkedNotes !== undefined || startS !== undefined)) {
      await keep.saveInfo(scanId, {
        ...(checkedNotes ? { notes: checkedNotes } : {}),
        ...(startS === undefined ? {} : { startS }),
        bpm,
        ...(checkedCalibration ? { calibration: checkedCalibration } : {}),
        settings: {}
      })
    }
    if (kept.has(scanId)) prefetch(scanId, videoId, checkedDraft.lines.map((line) => line.startBeat))
    return { ok: true, scanId }
  })

  // What was kept for a video song: the scan notes, the keyboard marks, the timing and Bar's song settings.
  ipcMain.handle('video:details', async (_event, input: unknown): Promise<VideoDetailsReply> => {
    if (!isRecord(input) || !isScanId(input.scanId)) return { ok: false, error: VIDEO_NOT_AVAILABLE }
    return { ok: true, details: await keep.read(input.scanId) }
  })

  // Bar changed the song settings: they are kept, with the start time and tempo that follow, which the pictures use.
  ipcMain.handle('video:saveSettings', async (_event, input: unknown): Promise<VideoSettingsReply> => {
    if (!isRecord(input) || !isScanId(input.scanId)) return { ok: false, error: MSG_SETTINGS_NOT_SAVED }
    const settings = checkVideoSettings(input.settings)
    const { startS, bpm } = input
    if (!settings || !finite(startS) || startS < -MAX_START_S || startS > MAX_TIME_S) return { ok: false, error: MSG_SETTINGS_NOT_SAVED }
    if (!finite(bpm) || bpm < MIN_TEMPO_CHOICE || bpm > MAX_TEMPO_CHOICE) return { ok: false, error: MSG_SETTINGS_NOT_SAVED }
    const saved = await keep.saveSettings(input.scanId, { settings, startS, bpm })
    if (!saved) return { ok: false, error: MSG_SETTINGS_NOT_SAVED }
    const entry = kept.get(input.scanId)
    if (entry) kept.set(input.scanId, { ...entry, startS, bpm })
    return { ok: true }
  })

  ipcMain.handle('video:cancel', async (): Promise<VideoCancelReply> => {
    if (busy) cancelRequested = true
    // Nothing to stop when the helper was never made.
    await helper?.stop()
    return { ok: true }
  })

  return {
    ready,
    async settled() {
      while (prefetching.size > 0) await Promise.all([...prefetching])
    },
    async scanGone(scanId) {
      if (!isScanId(scanId)) return
      // The notes and kept pictures go with the draft, also after a restart (when nothing is in memory).
      // Forgotten first, so nothing that is still being made is kept for it.
      const entry = kept.get(scanId)
      kept.delete(scanId)
      await keep.discard(scanId)
      if (!entry) return
      await store.discard(entry.videoId)
    }
  }
}
