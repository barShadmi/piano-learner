import { useEffect, useRef, useState } from 'react'
import type { VideoProgress } from '../../../shared/video'
import { draftFromVideoSong } from '../../../shared/videoDraft'
import { songFromVideoNotes } from '../../../shared/videoSong'
import styles from './Video.module.css'
import { videoSession } from './videoSession'

const NOT_READ = 'The video could not be read. Try again.'
const NO_NOTES =
  'No notes were found. Go back, check that the box covers the keyboard and that the two hand colours are right, then try again.'
const MARKS_LOST = 'The keyboard marks were lost. Go back and mark the keyboard again.'
const SURE_ENOUGH = 0.5

export default function VideoScan({ videoId }: { videoId: string }) {
  const session = videoSession(videoId)
  const calibration = session?.calibration
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState<VideoProgress | undefined>(undefined)
  const [message, setMessage] = useState(calibration ? '' : MARKS_LOST)
  const [stopping, setStopping] = useState(false)
  // After a saved song with a doubtful tempo: the scan to check, and the tempo guessed.
  const [saved, setSaved] = useState<{ scanId: string; bpm: number } | undefined>(undefined)
  const [saveFailed, setSaveFailed] = useState(false)
  // A run number: starting again makes a new one, so an old answer is never mixed with a new run.
  const run = useRef(0)
  const started = useRef(false)

  useEffect(() => {
    return window.pianoLearner.video.onProgress((event) => setProgress(event))
  }, [])

  const start = async (): Promise<void> => {
    if (!calibration || !session) return
    const mine = ++run.current
    setRunning(true)
    setStopping(false)
    setMessage('')
    setSaved(undefined)
    setSaveFailed(false)
    setProgress({ progress: 0 })
    try {
      const reply = await window.pianoLearner.video.scan(videoId, calibration)
      if (mine !== run.current) return
      setProgress(undefined)
      if (!reply.ok) {
        setMessage(reply.error)
        return
      }
      if (reply.notes.length === 0) {
        setMessage(NO_NOTES)
        return
      }
      const result = songFromVideoNotes(reply.notes, {
        title: session.title,
        source: { kind: 'video', ...session.source }
      })
      const saveReply = await window.pianoLearner.video.saveDraft({
        title: session.title,
        draft: draftFromVideoSong(result.song),
        source: session.source
      })
      if (mine !== run.current) return
      if (!saveReply.ok) {
        setMessage(saveReply.error)
        setSaveFailed(true)
        return
      }
      if (result.quality >= SURE_ENOUGH) {
        window.location.hash = `#/scan/${saveReply.scanId}/review`
        return
      }
      setSaved({ scanId: saveReply.scanId, bpm: result.bpm })
      setMessage(
        `I am not sure about the tempo. My guess is ${result.bpm} beats a minute. You can fix the notes on the next screen.`
      )
    } catch (error) {
      console.error('The video could not be read:', error)
      if (mine === run.current) {
        setProgress(undefined)
        setMessage(NOT_READ)
      }
    } finally {
      if (mine === run.current) setRunning(false)
    }
  }

  useEffect(() => {
    if (started.current) return
    started.current = true
    void start()
    // Reads once when the screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const stop = async (): Promise<void> => {
    if (stopping) return
    setStopping(true)
    try {
      await window.pianoLearner.video.cancel()
    } catch (error) {
      console.error('The reading could not be stopped:', error)
    }
  }

  const percent = progress === undefined ? 0 : Math.round(Math.max(0, Math.min(1, progress.progress)) * 100)
  const status = running && progress !== undefined ? (stopping ? 'Stopping…' : `Reading the notes: ${percent}%`) : message

  return (
    <main className={styles.screen}>
      <div className={styles.header}>
        <h1 className={styles.title} id="video-scan-title">
          Read the video
        </h1>
        <div className={styles.actions}>
          {running ? (
            <button type="button" className="button button-secondary" aria-disabled={stopping} onClick={() => void stop()}>
              Stop
            </button>
          ) : null}
          {saved ? (
            <a href={`#/scan/${saved.scanId}/review`} className="button">
              Check the notes
            </a>
          ) : null}
          {!running && calibration && !saved && !saveFailed ? (
            <button type="button" className="button" onClick={() => void start()}>
              Try again
            </button>
          ) : null}
          {!running && calibration ? (
            <a href={`#/video/${videoId}`} className="button button-secondary">
              Back to the keyboard marks
            </a>
          ) : null}
          {!running && !calibration ? (
            <a href={`#/video/${videoId}`} className="button">
              Back to the keyboard marks
            </a>
          ) : null}
          {saveFailed ? (
            <a href="#/" className="button button-secondary">
              Back to the library
            </a>
          ) : null}
        </div>
      </div>
      <p className={styles.status} role="status">
        {status}
      </p>
      {running && progress !== undefined ? (
        <progress className={styles.meter} max={100} value={percent} aria-label="Reading the notes" />
      ) : null}
    </main>
  )
}
