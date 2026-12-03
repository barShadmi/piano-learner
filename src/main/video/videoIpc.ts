import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm } from 'node:fs/promises'
import { basename, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { isScanId } from '../../shared/scans'
import type { BrowserWindow, Dialog, IpcMain } from 'electron'
import type { Helper, RequestOptions } from '../helper/helperProcess'
import {
  VIDEO_BAD_CALIBRATION,
  VIDEO_BAD_ID,
  VIDEO_BAD_TIME,
  VIDEO_BAD_URL,
  VIDEO_BUSY,
  VIDEO_EXTENSIONS,
  checkCalibration,
  checkVideoNotes,
  isVideoId,
  isYoutubeUrl,
  type VideoCancelReply,
  type VideoDownloadReply,
  type VideoFrameReply,
  type VideoNote,
  type VideoPickReply,
  type VideoProbeReply,
  type VideoProgress,
  type VideoScanReply
} from '../../shared/video'
import { registerVideoDraftIpc } from './videoDraftIpc'
import { createVideoKeep } from './videoKeep'
import { MAX_TIME_S, finite, isRecord, registerVideoReviewIpc, type FrameResult, type KeptVideos } from './videoReviewIpc'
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
const MSG_BAD_PATH_PICKED = 'That video file could not be found. Choose it again.'
const MSG_BAD_PATH = 'The downloaded video could not be found. Try the link again.'
const LONG_JOB_MS = 60 * 60 * 1000

// Is the path inside this folder (or the folder itself)? Written so "videos-mine" is not inside "videos".
function isInside(folder: string, path: string): boolean {
  const rel = relative(resolve(folder), resolve(path))
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel))
}

function checkNotes(value: unknown): VideoNote[] | undefined {
  return isRecord(value) ? checkVideoNotes(value.notes) : undefined
}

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
  // True while the running job is a background picture, which a person's job may wait for.
  let busyIsBackground = false
  // Person's jobs (download, probe, scan) that are waiting or running: background pictures give way to them.
  let userActive = 0
  let cancelRequested = false
  // Counts every Stop, so a person's job that was waiting for a background picture can tell it was stopped.
  let stopCount = 0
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
  async function job<T>(work: () => Promise<T>, stoppedText = MSG_CANCELLED, background = false): Promise<{ ok: true; value: T } | { ok: false; error: string }> {
    if (busy) return { ok: false, error: VIDEO_BUSY }
    busy = true
    busyIsBackground = background
    cancelRequested = false
    try {
      return { ok: true, value: await work() }
    } catch (error) {
      if (cancelRequested) return { ok: false, error: stoppedText }
      return { ok: false, error: error instanceof Error && error.message ? error.message : MSG_BAD_ANSWER }
    } finally {
      busy = false
      busyIsBackground = false
      const waiting = frameWaiters
      frameWaiters = []
      for (const wake of waiting) wake()
    }
  }

  // Like job, but waits for a running job instead of being turned away. A background picture lets a person's job
  // go first.
  async function queuedJob<T>(work: () => Promise<T>, background = false): Promise<{ ok: true; value: T } | { ok: false; error: string }> {
    while (busy || (background && userActive > 0)) await new Promise<void>((resolve) => frameWaiters.push(resolve))
    return job(work, MSG_CANCELLED, background)
  }

  // A person's job: it waits for the one background picture that may be running, but is turned away when another
  // person's job runs.
  async function userJob<T>(work: () => Promise<T>, stoppedText = MSG_CANCELLED, stopsBefore = stopCount): Promise<{ ok: true; value: T } | { ok: false; error: string }> {
    userActive++
    try {
      while (busy && busyIsBackground && stopCount === stopsBefore) await new Promise<void>((resolve) => frameWaiters.push(resolve))
      if (stopCount !== stopsBefore) return { ok: false, error: stoppedText }
      return await job(work, stoppedText)
    } finally {
      userActive--
      // A background picture that was waiting for this job can go on.
      const waiting = frameWaiters
      frameWaiters = []
      for (const wake of waiting) wake()
    }
  }

  // The videos kept for the review pictures, by scan id. In memory only: after a restart the old downloads are
  // cleaned away above. The pictures Bar looked at (and the timing for them) are kept in the scan's folder (videoKeep),
  // so after a restart those still show and any other place has no picture.
  const kept: KeptVideos = new Map()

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
    const stopsBefore = stopCount
    await ready
    const done = await userJob(
      () =>
        getHelper().request('download', { url, outDir: videosFolder }, {
          timeoutMs: LONG_JOB_MS,
          onProgress: sendProgress(undefined)
        }),
      MSG_DOWNLOAD_STOPPED,
      stopsBefore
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
    const done = await userJob(() => getHelper().request('probe', { path }))
    if (!done.ok) return done
    const r = done.value
    if (!isRecord(r) || !finite(r.width) || !finite(r.height) || !finite(r.fps) || !finite(r.frameCount) || !finite(r.durationS)) {
      return { ok: false, error: MSG_BAD_ANSWER }
    }
    return { ok: true, width: r.width, height: r.height, fps: r.fps, frameCount: r.frameCount, durationS: r.durationS }
  })

  // One still picture, as the helper makes it. Waits for a running job instead of being turned away.
  async function readFrame(path: string, timeS: number, background = false): Promise<FrameResult> {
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
    }, background)
    if (!done.ok) return done
    const { answer, data } = done.value
    if (!isRecord(answer) || !finite(answer.width) || !finite(answer.height) || !finite(answer.scale)) {
      return { ok: false, error: MSG_BAD_ANSWER }
    }
    return { ok: true, data: new Uint8Array(data), width: answer.width, height: answer.height, scale: answer.scale }
  }

  const review = registerVideoReviewIpc(ipcMain, { readFrame, store, keep, kept, shouldStop: () => userActive > 0 })

  ipcMain.handle('video:frame', async (_event, input: unknown): Promise<VideoFrameReply> => {
    const path = videoPath(input)
    if (!path) return { ok: false, error: VIDEO_BAD_ID }
    const timeS = (input as Record<string, unknown>).timeS
    if (!finite(timeS) || timeS < 0 || timeS > MAX_TIME_S) return { ok: false, error: VIDEO_BAD_TIME }
    return readFrame(path, timeS)
  })

  ipcMain.handle('video:scan', async (_event, input: unknown): Promise<VideoScanReply> => {
    const path = videoPath(input)
    if (!path) return { ok: false, error: VIDEO_BAD_ID }
    const calibration = checkCalibration((input as Record<string, unknown>).calibration)
    if (!calibration) return { ok: false, error: VIDEO_BAD_CALIBRATION }
    const videoId = (input as { videoId: string }).videoId
    const done = await userJob(() =>
      getHelper().request('scan', { path, calibration }, { timeoutMs: LONG_JOB_MS, onProgress: sendProgress(videoId) })
    )
    if (!done.ok) return done
    const notes = checkNotes(done.value)
    if (!notes) return { ok: false, error: MSG_BAD_ANSWER }
    return { ok: true, notes }
  })

  registerVideoDraftIpc(ipcMain, { store, keep, kept, scansFolder, prefetch: review.prefetch })

  ipcMain.handle('video:cancel', async (): Promise<VideoCancelReply> => {
    stopCount++
    if (busy) cancelRequested = true
    // A person's job waiting for a background picture ends now.
    const waiting = frameWaiters
    frameWaiters = []
    for (const wake of waiting) wake()
    // Nothing to stop when the helper was never made.
    await helper?.stop()
    return { ok: true }
  })

  return {
    ready,
    settled: () => review.settled(),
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
