import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { noteName } from '../../../shared/noteName'
import { DEFAULT_VIDEO_TITLE, VIDEO_BAD_CALIBRATION, checkCalibration, type VideoInfo } from '../../../shared/video'
import { ScreenTitle, ScreenTools } from '../ShellSlots'
import page from '../styles/page.module.css'
import BackLink from './BackLink'
import CalibrationStage from './CalibrationStage'
import FlowSteps from './FlowSteps'
import HandColourPicker from './HandColourPicker'
import KeyRangeFields from './KeyRangeFields'
import { drawMarks, readMarkStyle } from './drawMarks'
import styles from './VideoCalibrate.module.css'
import { KEY_PRESETS, boxFromCalibration, formatTime, isScanPitch, parseNoteName, type Box } from './videoCalibration'
import { rememberCalibration, rememberVideo, videoSession } from './videoSession'
import { useBoxHandles } from './useBoxHandles'
import { useColourPick } from './useColourPick'
import { useRedrawTick } from './useRedrawTick'
import { useVideoFrame } from './useVideoFrame'

const NOT_READ = 'The picture could not be read. Try again.'
const SMALL_VIDEO = 720
const NEED_COLOURS = 'Pick the colour of a right hand note and a left hand note first.'
const MOMENT_STEPS = 1000




export default function VideoCalibrate({ videoId }: { videoId: string }) {
  const remembered = videoSession(videoId)
  const saved = remembered?.calibration
  const [info, setInfo] = useState<VideoInfo | undefined>(remembered?.info)
  const [moment, setMoment] = useState(Math.round(MOMENT_STEPS * 0.2))
  const [firstText, setFirstText] = useState(noteName(saved?.firstPitch ?? KEY_PRESETS[0].first))
  const [lastText, setLastText] = useState(noteName(saved?.lastPitch ?? KEY_PRESETS[0].last))
  const [message, setMessage] = useState('')
  const [lost, setLost] = useState(false)
  const [zoomed, setZoomed] = useState(false)

  const baseCanvas = useRef<HTMLCanvasElement>(null)
  const overlayCanvas = useRef<HTMLCanvasElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const redraw = useRedrawTick(stage)

  const timeS = info === undefined ? 0 : (moment / MOMENT_STEPS) * info.durationS
  const { frame, error: frameError } = useVideoFrame(videoId, info !== undefined, timeS, baseCanvas)
  // The box starts as the saved marks when Bar comes back from the scan, else as the bottom fifth of the picture.
  const firstBox: Box | undefined = frame
    ? saved
      ? boxFromCalibration(saved.keyboard, frame.scale)
      : { left: 0, right: frame.width, top: Math.round(frame.height * 0.8), bottom: frame.height }
    : undefined
  const handles = useBoxHandles({ frame, firstBox, stage, setMessage })
  const { box } = handles
  const pick = useColourPick({
    frame,
    box,
    baseCanvas,
    saved: saved ? { right: saved.hands.right, left: saved.hands.left } : undefined,
    setMessage,
    onStart: handles.forgetUndo
  })
  const { picking, hands, landing } = pick

  // A page opened without the start screen (or after a reload) looks at the video itself.
  useEffect(() => {
    if (info !== undefined) return
    let stopped = false
    void (async () => {
      try {
        const reply = await window.pianoLearner.video.probe(videoId)
        if (stopped) return
        if (!reply.ok) {
          setMessage(reply.error)
          setLost(true)
          return
        }
        const found: VideoInfo = {
          width: reply.width,
          height: reply.height,
          fps: reply.fps,
          frameCount: reply.frameCount,
          durationS: reply.durationS
        }
        rememberVideo(videoId, { title: DEFAULT_VIDEO_TITLE, source: {}, ...videoSession(videoId), info: found })
        setInfo(found)
      } catch (error) {
        console.error('The video could not be looked at:', error)
        setMessage(NOT_READ)
        setLost(true)
      }
    })()
    return () => {
      stopped = true
    }
  }, [videoId, info])

  const first = parseNoteName(firstText)
  const last = parseNoteName(lastText)
  const rangeOk = first !== undefined && last !== undefined && isScanPitch(first) && isScanPitch(last) && first < last

  // Draw the marks over the picture: the box, the guessed keys, the C names and the last pick.
  useEffect(() => {
    const canvas = overlayCanvas.current
    if (!canvas || !frame || !box) return
    canvas.width = frame.width
    canvas.height = frame.height
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const shown = stage.current?.getBoundingClientRect().width ?? 0
    const cssPx = shown > 0 ? frame.width / shown : 1
    drawMarks(ctx, frame, box, rangeOk ? { first, last } : undefined, readMarkStyle(cssPx), landing)
  }, [frame, box, first, last, rangeOk, landing, redraw])

  const onPictureClick = (event: ReactMouseEvent<HTMLCanvasElement>): void => {
    if (!frame) return
    const at = handles.pointInPicture(event.clientX, event.clientY)
    if (!at) return
    if (picking !== null) {
      pick.pickAt(picking, Math.round(at.x), Math.round(at.y))
      return
    }
    // Without a hand button pressed, a click moves the nearest edge there: a way to place the box without dragging.
    handles.moveNearestEdgeTo(at)
  }

  const readNotes = (): void => {
    if (!frame || !box) return
    if (!rangeOk) {
      // The words under the fields already say what is wrong: take Bar there instead of saying it again.
      document.getElementById('first-note')?.focus()
      return
    }
    if (!hands.right || !hands.left) {
      setMessage(NEED_COLOURS)
      return
    }
    const calibration = checkCalibration({
      keyboard: {
        left: Math.round(box.left / frame.scale),
        right: Math.round(box.right / frame.scale),
        top: Math.round(box.top / frame.scale),
        bottom: Math.round(box.bottom / frame.scale)
      },
      firstPitch: first,
      lastPitch: last,
      hands: { right: hands.right, left: hands.left }
    })
    if (!calibration) {
      setMessage(VIDEO_BAD_CALIBRATION)
      return
    }
    rememberCalibration(videoId, calibration)
    window.location.hash = `#/video/${videoId}/scan`
  }

  const todo = [
    ...(rangeOk ? [] : ['the lowest and highest key']),
    ...(hands.right ? [] : ['the right hand colour']),
    ...(hands.left ? [] : ['the left hand colour'])
  ]
  const todoText = todo.length > 1 ? `${todo.slice(0, -1).join(', ')} and ${todo[todo.length - 1]}` : todo[0]
  const ready = frame !== undefined && todo.length === 0
  const status = message || frameError
  const durationS = info?.durationS ?? 0
  const momentText = `${formatTime(timeS)} of ${formatTime(durationS)}`
  const small = info !== undefined && info.height < SMALL_VIDEO
  const statusLine = (
    <p className={styles.status} role="status">
      {status}
    </p>
  )

  return (
    <main className={`${page.page} ${styles.screen}`}>
      <ScreenTitle id="calibrate-title">Mark the keys</ScreenTitle>
      <ScreenTools>
        <BackLink to="#/video">Back to video</BackLink>
      </ScreenTools>
      <FlowSteps flow="video" current="mark" empty={lost} hideShort />
      {lost ? (
        <div className={`${page.group} ${styles.lost}`}>
          <div className={`${page.row} ${page.stack}`}>
            <p className={page.big} role="status">
              {status}
            </p>
            <a href="#/video" className="button">
              Choose a video again
            </a>
          </div>
        </div>
      ) : (
        <div className={styles.layout}>
          <section className={styles.panel} aria-labelledby="calibrate-picture">
            <h2 className={styles.panelTitle} id="calibrate-picture">
              Put the box on the keys
            </h2>
            <p className={styles.hint}>
              Drag a handle, or click one and use the arrow keys. Or click the picture to move the nearest edge. The top line
              is where the falling notes touch the keys.
            </p>
            {small ? (
              <p className={styles.hint}>
                This video is small ({info.height} pixels high), so the keys and notes may be hard to read. A bigger video works better.
              </p>
            ) : null}
            <label className={styles.zoomToggle}>
              <span id="zoom-keys-label">Zoom in on the keys</span>
              <span className={styles.switchBox}>
                <span className={page.switchWord} data-switch-word="" aria-hidden="true">
                  {zoomed ? 'On' : 'Off'}
                </span>
                <input type="checkbox" className={page.switch} aria-labelledby="zoom-keys-label" checked={zoomed} onChange={(event) => setZoomed(event.target.checked)} />
              </span>
            </label>
            <CalibrationStage
              frame={frame}
              box={box}
              zoomed={zoomed}
              picking={picking}
              cross={pick.cross}
              baseCanvas={baseCanvas}
              overlayCanvas={overlayCanvas}
              stage={stage}
              crossRef={pick.crossRef}
              handleRefs={handles.handleRefs}
              onPictureClick={onPictureClick}
              onHandleKey={handles.onHandleKey}
              onHandleDrag={handles.onHandleDrag}
              onCrossKey={pick.onCrossKey}
            />
            <div className={styles.momentRow}>
              <label className={styles.moment} htmlFor="video-moment">
                Time in the video
              </label>
              <span className={styles.moment}>{momentText}</span>
            </div>
            <input
              id="video-moment"
              className={styles.slider}
              type="range"
              min={0}
              max={MOMENT_STEPS}
              step={1}
              value={moment}
              aria-valuetext={momentText}
              onChange={(event) => setMoment(Number(event.target.value))}
            />
            <p className={styles.hint}>
              Move the slider until you see a falling note of each hand.
            </p>
          </section>
          <section className={styles.panel} aria-labelledby="calibrate-marks">
            <div className={styles.block}>
              <h2 className={styles.panelTitle} id="calibrate-marks">
                Say which keys it shows
              </h2>
              <KeyRangeFields
                firstText={firstText}
                lastText={lastText}
                first={first}
                last={last}
                rangeOk={rangeOk}
                onFirst={setFirstText}
                onLast={setLastText}
                onPreset={(from, to) => {
                  setFirstText(noteName(from))
                  setLastText(noteName(to))
                }}
              />
            </div>
            <div className={styles.block}>
              <h2 className={styles.panelTitle}>Pick the hand colours</h2>
              <HandColourPicker hands={hands} picking={picking} onStart={pick.startPicking} buttons={pick.buttons} />
              <div className={styles.statusRow}>
                {statusLine}
                {handles.undo ? (
                  <button type="button" className={`button button-secondary ${styles.undo}`} onClick={handles.undoMove}>
                    Undo
                  </button>
                ) : null}
              </div>
            </div>
          </section>
          <div className={styles.readBar}>
            <div className={styles.readRow}>
              <h2 className={styles.panelTitle}>Read the notes</h2>
              <button type="button" className="button" aria-disabled={!ready} onClick={readNotes}>
                Next: read the notes
              </button>
            </div>
            {todoText ? <p className={styles.hint}>Still to do: {todoText}.</p> : null}
          </div>
        </div>
      )}
    </main>
  )
}
