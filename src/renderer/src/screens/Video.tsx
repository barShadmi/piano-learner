import { useEffect, useRef, useState } from 'react'
import { DEFAULT_VIDEO_TITLE, VIDEO_BAD_URL, isYoutubeUrl, type VideoProgress } from '../../../shared/video'
import { ScreenTitle, ScreenTools } from '../ShellSlots'
import page from '../styles/page.module.css'
import BackLink from './BackLink'
import FlowSteps from './FlowSteps'
import flow from './flow.module.css'
import styles from './Video.module.css'
import { rememberVideo, type VideoSource } from './videoSession'

const EMPTY_LINK = 'Paste a YouTube link first.'
const EXAMPLE = 'https://www.youtube.com/watch?v=...'
const NOT_STARTED = 'The video could not be started. Try again.'

// "Moonlight Sonata.mp4" becomes "Moonlight Sonata".
function titleOf(fileName: string): string {
  const dot = fileName.lastIndexOf('.')
  return (dot > 0 ? fileName.slice(0, dot) : fileName).trim() || DEFAULT_VIDEO_TITLE
}

// A link pasted without "https://" still works: "www.youtube.com/watch?v=abc" and "http://..." both become https.
function withHttps(text: string): string {
  if (/^http:\/\//i.test(text)) return `https://${text.slice(7)}`
  return /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`
}

export default function Video() {
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<VideoProgress | undefined>(undefined)
  // About the file choice, and about the link (shown under the link field).
  const [message, setMessage] = useState('')
  const [linkError, setLinkError] = useState('')
  const [stopping, setStopping] = useState(false)
  // True while a link is being downloaded or looked at, and false after the screen is left.
  const downloading = useRef(false)
  const mounted = useRef(true)
  const linkField = useRef<HTMLInputElement>(null)

  useEffect(() => {
    return window.pianoLearner.video.onProgress((event) => setProgress(event))
  }, [])

  // Leaving the screen stops a download. The check waits one turn so React's test double mount does not stop it.
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      setTimeout(() => {
        if (mounted.current || !downloading.current) return
        window.pianoLearner.video.cancel().then(
          () => undefined,
          () => undefined
        )
      }, 0)
    }
  }, [])

  // Looks at the video, remembers it for the next screens, and goes to the marking screen.
  const open = async (
    videoId: string,
    title: string,
    source: VideoSource,
    say: (text: string) => void
  ): Promise<void> => {
    const info = await window.pianoLearner.video.probe(videoId)
    if (!mounted.current) return
    if (!info.ok) {
      say(info.error)
      return
    }
    rememberVideo(videoId, { title, source, info })
    window.location.hash = `#/video/${videoId}`
  }

  const getVideo = async (): Promise<void> => {
    if (busy) return
    const typed = link.trim()
    if (typed === '') {
      setLinkError(EMPTY_LINK)
      return
    }
    const url = withHttps(typed)
    if (!isYoutubeUrl(url)) {
      setLinkError(VIDEO_BAD_URL)
      return
    }
    setBusy(true)
    downloading.current = true
    setStopping(false)
    setMessage('')
    setLinkError('')
    setProgress({ progress: 0 })
    try {
      const reply = await window.pianoLearner.video.download(url)
      if (!mounted.current) return
      if (!reply.ok) {
        setLinkError(reply.error)
        return
      }
      await open(reply.videoId, reply.title.trim() || DEFAULT_VIDEO_TITLE, { url }, setLinkError)
    } catch (error) {
      console.error('The video could not be downloaded:', error)
      if (mounted.current) setLinkError(NOT_STARTED)
    } finally {
      downloading.current = false
      if (mounted.current) {
        setProgress(undefined)
        setBusy(false)
        // Stop and the progress bar are gone now: keep the keyboard on the link field.
        linkField.current?.focus()
      }
    }
  }

  const chooseFile = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setMessage('')
    setLinkError('')
    try {
      const reply = await window.pianoLearner.video.pick()
      // A cancelled dialog says nothing.
      if (!reply.ok) {
        if ('error' in reply) setMessage(reply.error)
        return
      }
      await open(reply.videoId, titleOf(reply.name), { fileName: reply.name }, setMessage)
    } catch (error) {
      console.error('The video could not be opened:', error)
      setMessage(NOT_STARTED)
    } finally {
      setBusy(false)
    }
  }

  const stop = async (): Promise<void> => {
    if (stopping) return
    setStopping(true)
    try {
      await window.pianoLearner.video.cancel()
    } catch (error) {
      console.error('The download could not be stopped:', error)
    }
  }

  const percent = progress === undefined ? 0 : Math.round(Math.max(0, Math.min(1, progress.progress)) * 100)
  // Read out once when it starts. The percentage changes all the time, so it sits outside the spoken words.
  const status = progress === undefined ? message : 'Getting the video…'

  return (
    <main className={page.page}>
      <ScreenTitle id="video-title">Import video</ScreenTitle>
      <ScreenTools>
        {progress !== undefined ? (
          <button type="button" className={`button button-secondary ${page.soft}`} aria-disabled={stopping} onClick={() => void stop()}>
            Stop
          </button>
        ) : null}
        <BackLink to="#/">Back to your songs</BackLink>
      </ScreenTools>
      <FlowSteps flow="video" current="video" />
      <p className={page.status} role="status">
        {status}
      </p>
      {progress !== undefined ? (
        <div className={`${flow.meterRow} ${styles.meterRow}`}>
          <progress className={flow.meter} max={100} value={percent} aria-label="Getting the video" />
          <span className={flow.percent} data-progress-text="">
            {percent}%
          </span>
        </div>
      ) : null}
      <div className={page.group}>
        <section className={`${page.row} ${page.stack}`} aria-labelledby="video-link-title">
          <h2 className={page.rowTitle} id="video-link-title">
            Paste a YouTube link
          </h2>
          <p className={styles.hint}>
            Use a falling-note video. It is saved on this PC so the notes can be read.
          </p>
          <label className={styles.label} htmlFor="video-link">
            YouTube link
          </label>
          <input
            id="video-link"
            ref={linkField}
            type="text"
            className={styles.field}
            value={link}
            placeholder={EXAMPLE}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={linkError ? 'true' : undefined}
            aria-describedby={linkError ? 'video-link-error' : undefined}
            onChange={(event) => {
              setLink(event.target.value)
              setLinkError('')
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void getVideo()
            }}
          />
          {linkError ? (
            <p className={styles.error} id="video-link-error" role="alert">
              {linkError}
            </p>
          ) : null}
          <button type="button" className="button" aria-disabled={busy} onClick={() => void getVideo()}>
            Get video
          </button>
        </section>
        <section className={`${page.row} ${page.stack}`} aria-labelledby="video-file-title">
          <h2 className={page.rowTitle} id="video-file-title">
            Choose a video file
          </h2>
          <p className={styles.hint}>Choose a video from this PC (mp4, mkv, webm or mov).</p>
          <button type="button" className="button" aria-disabled={busy} onClick={() => void chooseFile()}>
            Choose a video file
          </button>
        </section>
      </div>
    </main>
  )
}
