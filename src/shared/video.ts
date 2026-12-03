// Types and checks for video import, shared by the main process, the preload and the screens.
// The screens only ever hold a video id (a uuid), never a path.

export const VIDEO_EXTENSIONS = ['mp4', 'mkv', 'webm', 'mov']

export const MAX_VIDEO_PIXEL = 8192
export const LOWEST_PITCH = 21
export const HIGHEST_PITCH = 108

export const VIDEO_BUSY = 'A video is already being read. Wait for it to finish, or press Stop.'
/** The sentence Bar sees when he presses Stop. helper/cancel.py keeps a copy; helper/tests/test_cancel.py checks they match. */
export const VIDEO_STOPPED = 'Reading stopped. Press Try again to start over.'
export const VIDEO_BAD_ID = 'That video is not available any more. Choose it again.'
export const VIDEO_BAD_URL = 'That link is not a YouTube video. Copy the link from a video page and try again.'
export const VIDEO_BAD_TIME = 'That time is not inside the video. Move the slider and try again.'
export const VIDEO_NOT_AVAILABLE = 'The video picture is not available for this song.'
export const VIDEO_BAD_CALIBRATION = 'The keyboard marks do not fit the picture. Move the box over the keyboard and try again.'

export type Rgb = [number, number, number]

export interface Calibration {
  keyboard: { left: number; right: number; top: number; bottom: number }
  firstPitch: number
  lastPitch: number
  hands: { right: Rgb; left: Rgb }
}

export interface VideoInfo {
  width: number
  height: number
  fps: number
  frameCount: number
  durationS: number
}

/** One note as the video scan reports it, in seconds. */
export interface VideoNote {
  /** MIDI note number */
  pitch: number
  startS: number
  endS: number
  hand: 'left' | 'right'
}

/** Choices Bar made on the review screen that replace what the app guessed from the notes. Missing means "the app's guess". */
export interface VideoSettings {
  /** Quarter notes per minute. */
  bpm?: number
  beatsPerBar?: 3 | 4
  /** Sixteenth notes of pickup before the first full bar. */
  pickup?: number
  keyFifths?: number
  /** Bar looked at the note lengths and said "keep them", so the app does not ask again. */
  tempoKept?: boolean
}
export const MIN_TEMPO_CHOICE = 20
export const MAX_TEMPO_CHOICE = 300
/** The longest pickup the screen may ask for: one 4/4 bar of sixteenths. */
export const MAX_PICKUP = 16

/** A clean copy of the settings, or undefined when any value is not allowed. */
export function checkVideoSettings(value: unknown): VideoSettings | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const { bpm, beatsPerBar, pickup, keyFifths, tempoKept } = value as Record<string, unknown>
  const out: VideoSettings = {}
  if (bpm !== undefined) {
    if (typeof bpm !== 'number' || !Number.isFinite(bpm) || bpm < MIN_TEMPO_CHOICE || bpm > MAX_TEMPO_CHOICE) return undefined
    out.bpm = bpm
  }
  if (beatsPerBar !== undefined) {
    if (beatsPerBar !== 3 && beatsPerBar !== 4) return undefined
    out.beatsPerBar = beatsPerBar
  }
  if (pickup !== undefined) {
    if (!Number.isInteger(pickup) || (pickup as number) < 0 || (pickup as number) > MAX_PICKUP) return undefined
    out.pickup = pickup as number
  }
  if (keyFifths !== undefined) {
    if (!Number.isInteger(keyFifths) || (keyFifths as number) < -7 || (keyFifths as number) > 7) return undefined
    out.keyFifths = keyFifths as number
  }
  if (tempoKept !== undefined) {
    if (typeof tempoKept !== 'boolean') return undefined
    if (tempoKept) out.tempoKept = true
  }
  return out
}

/** The most notes a scan may report (the helper refuses more too, see helper/commands/scan.py). */
export const MAX_VIDEO_NOTES = 15_000

/** A clean copy of a list of scan notes, or undefined when it is too long or any note is not valid. */
export function checkVideoNotes(list: unknown): VideoNote[] | undefined {
  if (!Array.isArray(list) || list.length > MAX_VIDEO_NOTES) return undefined
  const notes: VideoNote[] = []
  for (const n of list as unknown[]) {
    if (typeof n !== 'object' || n === null || Array.isArray(n)) return undefined
    const { pitch, startS, endS, hand } = n as Record<string, unknown>
    if (!Number.isInteger(pitch) || (pitch as number) < LOWEST_PITCH || (pitch as number) > HIGHEST_PITCH) return undefined
    if (typeof startS !== 'number' || typeof endS !== 'number' || !Number.isFinite(startS) || !Number.isFinite(endS)) return undefined
    if (startS < 0 || endS < startS) return undefined
    if (hand !== 'left' && hand !== 'right') return undefined
    notes.push({ pitch: pitch as number, startS, endS, hand })
  }
  return notes
}

export interface VideoProgress {
  videoId?: string
  progress: number
  note?: string
}

export type VideoError = { ok: false; error: string }
export type VideoPickReply =
  | { ok: true; videoId: string; name: string }
  | VideoError
  | { ok: false; cancelled: true }
export type VideoDownloadReply = { ok: true; videoId: string; title: string } | VideoError
export type VideoProbeReply = ({ ok: true } & VideoInfo) | VideoError
export type VideoFrameReply =
  | { ok: true; data: Uint8Array; width: number; height: number; scale: number }
  | VideoError
/** The picture for a beat of a video song: like a frame, plus the time in the video it is from. */
export type VideoScanFrameReply =
  | { ok: true; data: Uint8Array; width: number; height: number; scale: number; timeS: number }
  | VideoError
export type VideoScanReply = { ok: true; notes: VideoNote[] } | VideoError
export type VideoCancelReply = { ok: true }

/** Where a video song came from. Both are optional, and each is plain text up to MAX_VIDEO_SOURCE_TEXT characters. */
export interface VideoSource {
  url?: string
  fileName?: string
}
export const MAX_VIDEO_SOURCE_TEXT = 500
/** The title a video song has when Bar gave none. */
export const DEFAULT_VIDEO_TITLE = 'Video song'
/** What the screen sends to keep a video for a scan's pictures: the video id, a title, the draft and where beat 0 is in the video. */
export interface VideoSaveDraftInput {
  videoId: string
  title: string
  draft: unknown
  /** Video time in seconds of beat 0 of the song. Without it the video is not kept. */
  startS?: number
  /** The notes the scan found and the keyboard marks, kept with the draft so the review can change the song settings. */
  notes?: VideoNote[]
  calibration?: Calibration
}
/** What is kept next to a video song's draft so the review can read the notes again with other choices. */
export interface VideoDetails {
  /** The notes the scan found, in seconds. */
  notes: VideoNote[]
  /** Video time of beat 0 (for the pictures; missing when the video is not kept) and the tempo of the saved song. */
  startS?: number
  bpm: number
  /** Where the keyboard is in the video picture, so the review can name the keys on it. Missing for an old scan. */
  calibration?: Calibration
  settings: VideoSettings
}
export type VideoDetailsReply = { ok: true; details: VideoDetails | null } | VideoError
/** The settings Bar chose, with the video time of beat 0 and the tempo that result from them. */
export interface VideoSettingsInput {
  scanId: string
  settings: VideoSettings
  startS: number
  bpm: number
}
export type VideoSettingsReply = { ok: true } | VideoError
export type VideoSaveDraftReply = { ok: true; scanId: string } | VideoError

/** A clean copy of the source (only url and fileName, as text), or undefined when it is not valid or has neither. */
export function checkVideoSource(value: unknown): VideoSource | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const { url, fileName } = value as Record<string, unknown>
  const out: VideoSource = {}
  for (const [key, text] of [['url', url], ['fileName', fileName]] as const) {
    if (text === undefined) continue
    if (typeof text !== 'string' || text.length > MAX_VIDEO_SOURCE_TEXT) return undefined
    if (text.trim() !== '') out[key] = text
  }
  // A video song needs at least one of the two, because the song format asks for it.
  return out.url === undefined && out.fileName === undefined ? undefined : out
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isVideoId(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value)
}

const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'])
const MAX_URL_LENGTH = 2048

// Only https links to YouTube itself. No other host, no port, no user name or password.
export function isYoutubeUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_URL_LENGTH) return false
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return false
  }
  return (
    url.protocol === 'https:' &&
    YOUTUBE_HOSTS.has(url.hostname) &&
    url.port === '' &&
    url.username === '' &&
    url.password === ''
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function pixel(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= MAX_VIDEO_PIXEL
}

function pitch(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= LOWEST_PITCH && (value as number) <= HIGHEST_PITCH
}

function rgb(value: unknown): Rgb | undefined {
  if (!Array.isArray(value) || value.length !== 3) return undefined
  for (const c of value) {
    if (!Number.isInteger(c) || (c as number) < 0 || (c as number) > 255) return undefined
  }
  return [value[0] as number, value[1] as number, value[2] as number]
}

// Returns a clean copy, or undefined when anything is missing, not a number, or out of range.
export function checkCalibration(input: unknown): Calibration | undefined {
  if (!isRecord(input) || !isRecord(input.keyboard) || !isRecord(input.hands)) return undefined
  const { left, right, top, bottom } = input.keyboard
  if (!pixel(left) || !pixel(right) || !pixel(top) || !pixel(bottom)) return undefined
  if (left >= right || top >= bottom) return undefined
  const { firstPitch, lastPitch } = input
  if (!pitch(firstPitch) || !pitch(lastPitch) || firstPitch >= lastPitch) return undefined
  const rightHand = rgb(input.hands.right)
  const leftHand = rgb(input.hands.left)
  if (!rightHand || !leftHand) return undefined
  return {
    keyboard: { left, right, top, bottom },
    firstPitch,
    lastPitch,
    hands: { right: rightHand, left: leftHand }
  }
}
