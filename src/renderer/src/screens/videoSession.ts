// What the three video screens pass to each other. Kept in memory only: it is gone when the app closes.
import type { Calibration, VideoInfo } from '../../../shared/video'

export interface VideoSource {
  url?: string
  fileName?: string
}

export interface VideoSession {
  title: string
  source: VideoSource
  info?: VideoInfo
  calibration?: Calibration
}

const sessions = new Map<string, VideoSession>()

export function rememberVideo(videoId: string, session: VideoSession): void {
  sessions.set(videoId, session)
}

export function videoSession(videoId: string): VideoSession | undefined {
  return sessions.get(videoId)
}

export function rememberCalibration(videoId: string, calibration: Calibration): void {
  const session = sessions.get(videoId)
  if (session) session.calibration = calibration
}

export function forgetVideos(): void {
  sessions.clear()
}
