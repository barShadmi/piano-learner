import { useEffect, useRef, useState } from 'react'
import type { VideoProgress } from '../../../shared/video'
import { draftFromVideoSong } from '../../../shared/videoDraft'
import { songFromVideoNotes } from '../../../shared/videoSong'
import { ScreenTitle, ScreenTools } from '../ShellSlots'
import page from '../styles/page.module.css'
import BackLink from './BackLink'
import FlowSteps from './FlowSteps'
import flow from './flow.module.css'
import styles from './Video.module.css'
import { videoSession } from './videoSession'

const NOT_READ = 'The video could not be read. Try again.'
const NO_NOTES =
  'No notes were found. Go back, check that the box covers the keyboard and that the two hand colours are right, then try again.'
const MARKS_LOST = 'The keyboard marks were lost. Go back and mark the keyboard again.'
const SURE_ENOUGH = 0.5
const TEMPO_DOUBT =
  'The note lengths may be twice or half what they should be. If they look wrong, use Song settings on the next screen.'
const TIME_HINT = 'This can take a few minutes for a long video. You can leave this screen open and wait.'

export default function VideoScan({ videoId }: { videoId: string }) {
  const session = videoSession(videoId)
  const calibration = session?.calibration
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState<VideoProgress | undefined>(undefined)
  const [message, setMessage] = useState(calibration ? '' : MARKS_LOST)
  const [stopping, setStopping] = useState(false)
  // After a saved song with a doubtful tempo: the scan to check.
  const [saved, setSaved] = useState<{ scanId: string } | undefined>(undefined)
  const [saveFailed, setSaveFailed] = useState(false)
  // A run number: starting again makes a new one, so an old answer is never mixed with a new run.
  const run = useRef(0)
  const started = useRef(false)
  const mounted = useRef(true)
  const reading = useRef(false)
  const actions = useRef<HTMLDivElement>(null)
  // Set when Stop was pressed, so focus can go to the first new action once Stop is gone.
  const focusActions = useRef(false)

  useEffect(() => {
    return window.pianoLearner.video.onProgress((event) => setProgress(event))
  }, [])

  // Leaving the screen stops the reading. The check waits one turn so React's test double mount does not stop it.
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      setTimeout(() => {
        if (mounted.current || !reading.current) return
        window.pianoLearner.video.cancel().then(
          () => undefined,
          () => undefined
        )
      }, 0)
    }
  }, [])

  useEffect(() => {
    if (running || !focusActions.current) return
    focusActions.current = false
    actions.current?.querySelector<HTMLElement>('a, button')?.focus()
  }, [running])

  const start = async (): Promise<void> => {
    if (!calibration || !session) return
    const mine = ++run.current
    reading.current = true
    setRunning(true)
    setStopping(false)
    setMessage('')
    setSaved(undefined)
    setSaveFailed(false)
    setProgress({ progress: 0 })
    try {
      const reply = await window.pianoLearner.video.scan(videoId, calibration)
      if (mine !== run.current || !mounted.current) return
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
        videoId,
        title: session.title,
        draft: draftFromVideoSong(result.song),
        startS: result.startS,
        // Kept with the draft, so the review can change the speed, bar length and key without reading the video again.
        notes: reply.notes,
        calibration
      })
      if (mine !== run.current || !mounted.current) return
      if (!saveReply.ok) {
        setMessage(saveReply.error)
        setSaveFailed(true)
        return
      }
      if (result.quality >= SURE_ENOUGH) {
        window.location.hash = `#/scan/${saveReply.scanId}/review`
        return
      }
      setSaved({ scanId: saveReply.scanId })
      setMessage(TEMPO_DOUBT)
    } catch (error) {
      console.error('The video could not be read:', error)
      if (mine === run.current && mounted.current) {
        setProgress(undefined)
        setMessage(NOT_READ)
      }
    } finally {
      if (mine === run.current) {
        reading.current = false
        if (mounted.current) setRunning(false)
      }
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
    focusActions.current = true
    try {
      await window.pianoLearner.video.cancel()
    } catch (error) {
      console.error('The reading could not be stopped:', error)
    }
  }

  const percent = progress === undefined ? 0 : Math.round(Math.max(0, Math.min(1, progress.progress)) * 100)
  // Read out when reading starts and when it ends. The percentage changes all the time, so it is not spoken.
  const status = running ? 'Reading the notes…' : message

  return (
    <main className={page.page}>
      <ScreenTitle id="video-scan-title">Reading the notes</ScreenTitle>
      <ScreenTools>
        <div className={page.actions} ref={actions}>
          {running ? (
            <button type="button" className={`button button-secondary ${page.soft}`} aria-disabled={stopping} onClick={() => void stop()}>
              Stop reading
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
            <BackLink to={`#/video/${videoId}`}>Back to the keyboard marks</BackLink>
          ) : null}
          {!running && !calibration ? (
            <a href={`#/video/${videoId}`} className="button">
              Back to the keyboard marks
            </a>
          ) : null}
          {saveFailed ? <BackLink to="#/">Back to your songs</BackLink> : null}
        </div>
      </ScreenTools>
      <FlowSteps flow="video" current="read" />
      <p className={running ? `${page.status} ${styles.srOnly}` : page.status} role="status">
        {status}
      </p>
      {session || running ? (
        <section className={page.group} aria-labelledby="video-scan-title">
          <div className={`${page.row} ${page.stack}`}>
            {session ? <p className={page.big}>{session.title}</p> : null}
            {running ? (
              <>
                <p className={styles.hint}>{TIME_HINT}</p>
                <div className={flow.meterRow}>
                  <progress className={flow.meter} max={100} value={percent} aria-label="Reading the notes" />
                  <span className={flow.percent} data-progress-text="">
                    {stopping ? 'Stopping…' : `${percent}%`}
                  </span>
                </div>
              </>
            ) : null}
          </div>
        </section>
      ) : null}
    </main>
  )
}
