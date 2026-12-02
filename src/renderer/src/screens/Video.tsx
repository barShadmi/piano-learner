import { useEffect, useState } from 'react'
import { VIDEO_BAD_URL, isYoutubeUrl, type VideoProgress } from '../../../shared/video'
import styles from './Video.module.css'
import { rememberVideo, type VideoSource } from './videoSession'

const NOT_STARTED = 'The video could not be started. Try again.'

// "Moonlight Sonata.mp4" becomes "Moonlight Sonata".
function titleOf(fileName: string): string {
  const dot = fileName.lastIndexOf('.')
  return dot > 0 ? fileName.slice(0, dot) : fileName
}

export default function Video() {
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<VideoProgress | undefined>(undefined)
  const [message, setMessage] = useState('')

  useEffect(() => {
    return window.pianoLearner.video.onProgress((event) => setProgress(event))
  }, [])

  // Looks at the video, remembers it for the next screens, and goes to the marking screen.
  const open = async (videoId: string, title: string, source: VideoSource): Promise<void> => {
    const info = await window.pianoLearner.video.probe(videoId)
    if (!info.ok) {
      setMessage(info.error)
      return
    }
    rememberVideo(videoId, { title, source, info })
    window.location.hash = `#/video/${videoId}`
  }

  const getVideo = async (): Promise<void> => {
    if (busy) return
    const url = link.trim()
    if (!isYoutubeUrl(url)) {
      setMessage(VIDEO_BAD_URL)
      return
    }
    setBusy(true)
    setMessage('')
    setProgress({ progress: 0 })
    try {
      const reply = await window.pianoLearner.video.download(url)
      if (!reply.ok) {
        setMessage(reply.error)
        return
      }
      await open(reply.videoId, reply.title, { url })
    } catch (error) {
      console.error('The video could not be downloaded:', error)
      setMessage(NOT_STARTED)
    } finally {
      setProgress(undefined)
      setBusy(false)
    }
  }

  const chooseFile = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setMessage('')
    try {
      const reply = await window.pianoLearner.video.pick()
      // A cancelled dialog says nothing.
      if (!reply.ok) {
        if ('error' in reply) setMessage(reply.error)
        return
      }
      await open(reply.videoId, titleOf(reply.name), { fileName: reply.name })
    } catch (error) {
      console.error('The video could not be opened:', error)
      setMessage(NOT_STARTED)
    } finally {
      setBusy(false)
    }
  }

  const percent = progress === undefined ? 0 : Math.round(Math.max(0, Math.min(1, progress.progress)) * 100)
  const status =
    progress === undefined
      ? message
      : `Getting the video: ${percent}%${progress.note ? ` (${progress.note})` : ''}`

  return (
    <main className={styles.screen}>
      <div className={styles.header}>
        <h1 className={styles.title} id="video-title">
          Import video
        </h1>
        <div className={styles.actions}>
          <a href="#/" className="button button-secondary">
            Back to your songs
          </a>
        </div>
      </div>
      <p className={styles.status} role="status">
        {status}
      </p>
      {progress !== undefined ? (
        <progress className={styles.meter} max={100} value={percent} aria-label="Getting the video" />
      ) : null}
      <div className={styles.choices}>
        <section className={styles.panel} aria-labelledby="video-link-title">
          <h2 className={styles.panelTitle} id="video-link-title">
            Paste a YouTube link
          </h2>
          <p className={styles.hint}>Use a falling-note video. It is saved on this PC so the notes can be read.</p>
          <label className={styles.label} htmlFor="video-link">
            YouTube link
          </label>
          <input
            id="video-link"
            type="text"
            className={styles.field}
            value={link}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setLink(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void getVideo()
            }}
          />
          <button type="button" className="button" aria-disabled={busy} onClick={() => void getVideo()}>
            Get video
          </button>
        </section>
        <section className={styles.panel} aria-labelledby="video-file-title">
          <h2 className={styles.panelTitle} id="video-file-title">
            Choose a video file
          </h2>
          <p className={styles.hint}>Pick a video from this PC (mp4, mkv, webm or mov).</p>
          <button type="button" className="button" aria-disabled={busy} onClick={() => void chooseFile()}>
            Choose a video file
          </button>
        </section>
      </div>
    </main>
  )
}
