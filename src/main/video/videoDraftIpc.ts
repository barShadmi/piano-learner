import { MAX_SONG_TEXT } from '../../shared/scans'
import type { IpcMain } from 'electron'
import {
  DEFAULT_VIDEO_TITLE,
  checkCalibration,
  checkVideoNotes,
  isVideoId,
  type VideoSaveDraftReply
} from '../../shared/video'
import { checkReviewDraft, createScan, removeScan, saveReviewDraft, saveVideoMarker } from '../scanStore'
import type { VideoKeep } from './videoKeep'
import { MAX_START_S, MAX_TIME_S, finite, isRecord, type KeptVideos, type VideoReview } from './videoReviewIpc'
import type { VideoStore } from './videoStore'

const MSG_NOT_SAVED = 'The notes could not be saved. Try reading the video again.'

export interface VideoDraftOptions {
  store: Pick<VideoStore, 'sourceOf' | 'discard'>
  keep: VideoKeep
  kept: KeptVideos
  scansFolder: string
  prefetch: VideoReview['prefetch']
}

export function registerVideoDraftIpc(ipcMain: Pick<IpcMain, 'handle'>, options: VideoDraftOptions): void {
  const { store, keep, kept, scansFolder, prefetch } = options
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
}
