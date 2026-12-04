// What the app keeps next to the draft of a song read from a video, so the review still works after a restart
// and the video itself is not needed: the notes the scan found, Bar's song settings, and the pictures Bar looked at.
// It all lives in the scan's own folder, so it goes when the draft goes.
import { lstat, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isScanId } from '../../shared/scans'
import {
  checkCalibration,
  checkVideoNotes,
  checkVideoSettings,
  type VideoDetails,
  type VideoSettings
} from '../../shared/video'
import { scanExists } from '../scanStore'

const INFO_FILE = 'video-notes.json'
const FRAMES_FOLDER = 'video-frames'
const MAX_INFO_BYTES = 4 * 1024 * 1024
/** At most this many pictures are kept for one song: enough for every line, a few nudges and each setting tried. */
export const MAX_KEPT_FRAMES = 150
const MAX_FRAME_BYTES = 2 * 1024 * 1024
const FRAME_NAME = /^(\d+)_(\d+)x(\d+)_([0-9.]+)\.jpg$/

export interface KeptFrame {
  data: Uint8Array
  width: number
  height: number
  scale: number
}

export type KeptInfoInput = Omit<VideoDetails, 'notes' | 'startS'> & { notes?: VideoDetails['notes']; startS?: number }

export interface VideoKeep {
  /** Writes the notes and the timing of a new draft. False when it could not be kept. */
  saveInfo(scanId: unknown, info: KeptInfoInput): Promise<boolean>
  /** Writes Bar's new choices and the timing that follows from them, keeping the notes. */
  saveSettings(scanId: unknown, change: { settings: VideoSettings; startS: number; bpm: number }): Promise<boolean>
  /** What was kept for the scan, or null when nothing was (or the file is broken). */
  read(scanId: unknown): Promise<VideoDetails | null>
  cacheFrame(scanId: unknown, timeS: number, frame: KeptFrame): Promise<void>
  readFrame(scanId: unknown, timeS: number): Promise<KeptFrame | undefined>
  /** Deletes the notes and the pictures. Fine when there are none. */
  discard(scanId: unknown): Promise<void>
}

const frameKey = (timeS: number): string => String(Math.round(timeS * 1000))

async function writeAtomic(target: string, data: Uint8Array | string): Promise<void> {
  const temp = `${target}.tmp`
  try {
    await writeFile(temp, data)
    await rename(temp, target)
  } catch (error) {
    await rm(temp, { force: true }).catch(() => undefined)
    throw error
  }
}

export function createVideoKeep(scansFolder: string): VideoKeep {
  // Scans that were discarded: nothing is kept for them any more, even by a picture that was being made.
  const discarded = new Set<string>()
  // Writes for one scan go one after another, so two changes never share a temporary file.
  const queues = new Map<string, Promise<unknown>>()
  function inOrder<T>(scanId: string, task: () => Promise<T>): Promise<T> {
    const next = (queues.get(scanId) ?? Promise.resolve()).catch(() => undefined).then(task)
    queues.set(scanId, next)
    const forget = (): void => {
      if (queues.get(scanId) === next) queues.delete(scanId)
    }
    next.then(forget, forget)
    return next
  }

  async function readNow(scanId: string): Promise<VideoDetails | null> {
    const file = join(scansFolder, scanId, INFO_FILE)
    try {
      const info = await lstat(file)
      if (!info.isFile() || info.size > MAX_INFO_BYTES) return null
      const raw = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>
      const notes = checkVideoNotes(raw.notes ?? [])
      const settings = checkVideoSettings(raw.settings ?? {})
      const { startS, bpm } = raw
      if (!notes || !settings) return null
      if (startS !== undefined && !(typeof startS === 'number' && Number.isFinite(startS))) return null
      if (typeof bpm !== 'number' || !Number.isFinite(bpm) || bpm <= 0) return null
      const calibration = raw.calibration === undefined ? undefined : checkCalibration(raw.calibration)
      return { notes, bpm, settings, ...(startS === undefined ? {} : { startS }), ...(calibration ? { calibration } : {}) }
    } catch {
      return null
    }
  }

  async function writeInfo(scanId: string, details: VideoDetails): Promise<boolean> {
    try {
      await writeAtomic(join(scansFolder, scanId, INFO_FILE), JSON.stringify(details))
      return true
    } catch (error) {
      console.error('The video notes could not be kept:', error)
      return false
    }
  }

  return {
    saveInfo(scanId, info) {
      if (!isScanId(scanId)) return Promise.resolve(false)
      return inOrder(scanId, async () => {
        if (!(await scanExists(scansFolder, scanId))) return false
        return writeInfo(scanId, { ...info, notes: info.notes ?? [] })
      })
    },
    saveSettings(scanId, change) {
      if (!isScanId(scanId)) return Promise.resolve(false)
      return inOrder(scanId, async () => {
        if (!(await scanExists(scansFolder, scanId))) return false
        const old = await readNow(scanId)
        if (!old) return false
        return writeInfo(scanId, { ...old, ...change })
      })
    },
    read(scanId) {
      if (!isScanId(scanId)) return Promise.resolve(null)
      return inOrder(scanId, () => readNow(scanId))
    },
    cacheFrame(scanId, timeS, frame) {
      if (!isScanId(scanId) || !Number.isFinite(timeS) || timeS < 0) return Promise.resolve()
      return inOrder(scanId, async () => {
        if (frame.data.byteLength > MAX_FRAME_BYTES || discarded.has(scanId)) return
        const dir = join(scansFolder, scanId, FRAMES_FOLDER)
        try {
          if (discarded.has(scanId) || !(await scanExists(scansFolder, scanId))) return
          await mkdir(dir, { recursive: true })
          const names = (await readdir(dir)).filter((name) => FRAME_NAME.test(name))
          if (names.length >= MAX_KEPT_FRAMES) return
          const name = `${frameKey(timeS)}_${frame.width}x${frame.height}_${frame.scale}.jpg`
          await writeAtomic(join(dir, name), frame.data)
        } catch (error) {
          console.error('The video picture could not be kept:', error)
        }
      })
    },
    readFrame(scanId, timeS) {
      if (!isScanId(scanId) || !Number.isFinite(timeS) || timeS < 0) return Promise.resolve(undefined)
      return inOrder(scanId, async () => {
        const dir = join(scansFolder, scanId, FRAMES_FOLDER)
        try {
          const prefix = `${frameKey(timeS)}_`
          const name = (await readdir(dir)).find((n) => n.startsWith(prefix) && FRAME_NAME.test(n))
          const match = name === undefined ? null : FRAME_NAME.exec(name)
          if (!name || !match) return undefined
          if ((await lstat(join(dir, name))).size > MAX_FRAME_BYTES) return undefined
          const data = new Uint8Array(await readFile(join(dir, name)))
          const [width, height, scale] = [Number(match[2]), Number(match[3]), Number(match[4])]
          if (!(width > 0) || !(height > 0) || !(scale > 0)) return undefined
          return { data, width, height, scale }
        } catch {
          return undefined
        }
      })
    },
    discard(scanId) {
      if (!isScanId(scanId)) return Promise.resolve()
      discarded.add(scanId)
      return inOrder(scanId, async () => {
        const dir = join(scansFolder, scanId)
        await rm(join(dir, INFO_FILE), { force: true }).catch(() => undefined)
        await rm(join(dir, FRAMES_FOLDER), { recursive: true, force: true }).catch(() => undefined)
      })
    }
  }
}
