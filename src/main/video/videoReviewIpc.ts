import { isScanId } from '../../shared/scans'
import type { IpcMain } from 'electron'
import {
  MAX_TEMPO_CHOICE,
  MIN_TEMPO_CHOICE,
  VIDEO_BAD_TIME,
  VIDEO_NOT_AVAILABLE,
  checkVideoSettings,
  type VideoDetailsReply,
  type VideoScanFrameReply,
  type VideoSettingsReply
} from '../../shared/video'
import type { VideoKeep } from './videoKeep'
import type { VideoStore } from './videoStore'

export const MAX_TIME_S = 24 * 60 * 60
export const MAX_BEAT = 100_000
// Beat 0 may be a little before the video starts (a pickup), but never by hours.
export const MAX_START_S = 60 * 60

const MSG_SETTINGS_NOT_SAVED = 'The song settings could not be saved.'

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

export type FrameResult =
  | { ok: true; data: Uint8Array; width: number; height: number; scale: number }
  | { ok: false; error: string }

/** What the main side keeps for a video song's review pictures, by scan id. */
export type KeptVideos = Map<string, { videoId: string; startS: number; bpm: number }>

export interface VideoReviewOptions {
  /** One still picture of a video file. `background` pictures give way to a person's job. */
  readFrame(path: string, timeS: number, background?: boolean): Promise<FrameResult>
  store: Pick<VideoStore, 'get'>
  keep: VideoKeep
  kept: KeptVideos
  /** True while a person's import (probe, scan, download) is waiting: background pictures stop. */
  shouldStop(): boolean
}

export interface VideoReview {
  /** Takes the picture at the start of every line in the background. */
  prefetch(scanId: string, videoId: string, beats: number[]): void
  /** Ends when the pictures being taken in the background are done. Used by tests. */
  settled(): Promise<void>
}

export function registerVideoReviewIpc(ipcMain: Pick<IpcMain, 'handle'>, options: VideoReviewOptions): VideoReview {
  const { readFrame, store, keep, kept, shouldStop } = options

  // Where beat 0 is in the video and the song's tempo: from memory, or from the scan's folder after a restart.
  async function timingOf(scanId: string): Promise<{ startS: number; bpm: number } | undefined> {
    const entry = kept.get(scanId)
    if (entry) return entry
    const info = await keep.read(scanId)
    return info && info.startS !== undefined ? { startS: info.startS, bpm: info.bpm } : undefined
  }

  // The picture at the start of every line is taken once, in the background, while the video is still there, and kept
  // with the draft. After a restart (the video is gone) those pictures still show. It stops when the scan is gone, when
  // the timing was changed (the pictures would not fit any more), when two pictures in a row cannot be read, or when
  // a person starts an import (the import comes first).
  const prefetching = new Set<Promise<void>>()
  function prefetch(scanId: string, videoId: string, beats: number[]): void {
    const first = kept.get(scanId)
    if (!first) return
    const task: Promise<void> = (async () => {
      let failures = 0
      for (const beat of beats) {
        if (shouldStop()) return
        const entry = kept.get(scanId)
        const path = entry && entry.videoId === videoId ? store.get(videoId) : undefined
        if (!entry || !path || entry.startS !== first.startS || entry.bpm !== first.bpm || failures >= 2) return
        const timeS = Math.max(0, entry.startS + (beat * 60) / entry.bpm)
        if (timeS > MAX_TIME_S || (await keep.readFrame(scanId, timeS))) continue
        const reply = await readFrame(path, timeS, true)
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

  return {
    prefetch,
    async settled() {
      while (prefetching.size > 0) await Promise.all([...prefetching])
    }
  }
}
