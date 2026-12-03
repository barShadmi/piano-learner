import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { noteName } from '../../../shared/noteName'
import { DEFAULT_VIDEO_TITLE, VIDEO_BAD_CALIBRATION, checkCalibration, type Rgb, type VideoInfo } from '../../../shared/video'
import BackLink from './BackLink'
import HandColourPicker, { type Hand } from './HandColourPicker'
import KeyRangeFields from './KeyRangeFields'
import { drawMarks, readMarkStyle } from './drawMarks'
import styles from './VideoCalibrate.module.css'
import {
  KEY_PRESETS,
  boxFromCalibration,
  checkHandPick,
  formatTime,
  isScanPitch,
  meanColour,
  moveEdge,
  mostCommonColour,
  nearestEdge,
  parseNoteName,
  type Box,
  type Edge,
  type PickProblem
} from './videoCalibration'
import { rememberCalibration, rememberVideo, videoSession } from './videoSession'
import { useRedrawTick } from './useRedrawTick'
import { useVideoFrame } from './useVideoFrame'

const NOT_READ = 'The picture could not be read. Try again.'
const NEED_COLOURS = 'Pick the colour of a right hand note and a left hand note first.'
const MOMENT_STEPS = 1000
const BIG_STEP = 10
const CROSS_WORDS = 'click a falling note in the picture, or move the cross onto one with the arrow keys and press Enter.'
const EVERYWHERE = 1_000_000

const EDGE_LABEL: Record<Edge, string> = {
  left: 'Keyboard left edge',
  right: 'Keyboard right edge',
  top: 'Keyboard top edge',
  bottom: 'Keyboard bottom edge'
}
const EDGE_WORD: Record<Edge, string> = { left: 'Left', right: 'Right', top: 'Top', bottom: 'Bottom' }
const EDGE_PLACE: Record<Edge, string> = { left: 'the left', right: 'the left', top: 'the top', bottom: 'the top' }

const PICK_PROBLEM: Record<PickProblem, (other: string) => string> = {
  background: () => 'That spot is the empty background behind the notes, not a note.',
  white: () => 'That spot is white, like a white key or a light background.',
  black: () => 'That spot is black, like a black key or a dark background.',
  other: (other) => `That is nearly the same colour as the ${other} hand. The two hands need two different colours.`
}

export default function VideoCalibrate({ videoId }: { videoId: string }) {
  const remembered = videoSession(videoId)
  const saved = remembered?.calibration
  const [info, setInfo] = useState<VideoInfo | undefined>(remembered?.info)
  const [moment, setMoment] = useState(Math.round(MOMENT_STEPS * 0.2))
  // The box Bar has moved. Until he moves it, the box is the first guess (see `box` below).
  const [movedBox, setMovedBox] = useState<Box | undefined>(undefined)
  const [firstText, setFirstText] = useState(noteName(saved?.firstPitch ?? KEY_PRESETS[0].first))
  const [lastText, setLastText] = useState(noteName(saved?.lastPitch ?? KEY_PRESETS[0].last))
  const [picking, setPicking] = useState<Hand | null>(null)
  // The cross-hair for picking with the keys, in picture pixels.
  const [cross, setCross] = useState<{ x: number; y: number } | undefined>(undefined)
  const [hands, setHands] = useState<{ right?: Rgb; left?: Rgb }>(saved ? { right: saved.hands.right, left: saved.hands.left } : {})
  // Where the last pick landed, in picture pixels, so it can be ringed on the picture.
  const [landing, setLanding] = useState<{ x: number; y: number } | undefined>(undefined)
  const [message, setMessage] = useState('')
  // The box before the last click-move of an edge (undefined: the first guess), so Undo can put it back.
  const [undo, setUndo] = useState<{ box: Box | undefined; edge: Edge } | undefined>(undefined)
  const [lost, setLost] = useState(false)

  const baseCanvas = useRef<HTMLCanvasElement>(null)
  const overlayCanvas = useRef<HTMLCanvasElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const crossRef = useRef<HTMLDivElement>(null)
  const handleRefs = useRef<Partial<Record<Edge, HTMLDivElement | null>>>({})
  const buttons = { right: useRef<HTMLButtonElement>(null), left: useRef<HTMLButtonElement>(null) }
  const redraw = useRedrawTick(stage)

  const timeS = info === undefined ? 0 : (moment / MOMENT_STEPS) * info.durationS
  const { frame, error: frameError } = useVideoFrame(videoId, info !== undefined, timeS, baseCanvas)
  // The box starts as the saved marks when Bar comes back from the scan, else as the bottom fifth of the picture.
  const firstBox: Box | undefined = frame
    ? saved
      ? boxFromCalibration(saved.keyboard, frame.scale)
      : { left: 0, right: frame.width, top: Math.round(frame.height * 0.8), bottom: frame.height }
    : undefined
  const box = movedBox ?? firstBox

  // The cross takes the keyboard when it appears.
  useEffect(() => {
    if (cross !== undefined) crossRef.current?.focus()
    // Only when it appears, not on every move.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cross === undefined])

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

  const nudge = (edge: Edge, delta: number): void => {
    if (!frame) return
    setUndo(undefined)
    if (box) setMovedBox(moveEdge(box, edge, delta, frame))
  }

  const onHandleKey = (edge: Edge) => (event: ReactKeyboardEvent<HTMLElement>) => {
    const step = event.shiftKey ? BIG_STEP : 1
    const horizontal = edge === 'left' || edge === 'right'
    let delta = 0
    if (event.key === 'Home') delta = -EVERYWHERE
    else if (event.key === 'End') delta = EVERYWHERE
    else if (horizontal && event.key === 'ArrowLeft') delta = -step
    else if (horizontal && event.key === 'ArrowRight') delta = step
    else if (!horizontal && event.key === 'ArrowUp') delta = -step
    else if (!horizontal && event.key === 'ArrowDown') delta = step
    if (delta === 0) return
    event.preventDefault()
    nudge(edge, delta)
  }

  const pointInPicture = (clientX: number, clientY: number): { x: number; y: number } | undefined => {
    const rect = stage.current?.getBoundingClientRect()
    if (!frame || !rect || rect.width === 0 || rect.height === 0) return undefined
    return { x: ((clientX - rect.left) / rect.width) * frame.width, y: ((clientY - rect.top) / rect.height) * frame.height }
  }

  const onHandleDrag = (edge: Edge) => (event: ReactPointerEvent<HTMLElement>) => {
    if (event.buttons === 0 || !box) return
    const at = pointInPicture(event.clientX, event.clientY)
    if (at) nudge(edge, (edge === 'left' || edge === 'right' ? at.x : at.y) - box[edge])
  }

  const stopPicking = (hand: Hand, words = ''): void => {
    setPicking(null)
    setCross(undefined)
    setMessage(words)
    buttons[hand].current?.focus()
  }

  const pickAt = (hand: Hand, x: number, y: number): void => {
    if (!frame) return
    const ctx = baseCanvas.current?.getContext('2d', { willReadFrequently: true })
    if (!ctx) return
    const x0 = Math.max(0, Math.min(frame.width - 5, Math.round(x) - 2))
    const y0 = Math.max(0, Math.min(frame.height - 5, Math.round(y) - 2))
    const colour = meanColour(ctx.getImageData(x0, y0, 5, 5).data, 5, 2, 2)
    const background = mostCommonColour(ctx.getImageData(0, 0, frame.width, frame.height).data)
    const other: Hand = hand === 'right' ? 'left' : 'right'
    const problem = checkHandPick(colour, background, hands[other])
    setLanding({ x, y })
    if (problem) {
      stopPicking(hand, `${PICK_PROBLEM[problem](other)} The ring on the picture shows where you clicked. Press the button and try a note again.`)
      return
    }
    setHands((current) => ({ ...current, [hand]: colour }))
    stopPicking(hand, `${hand === 'right' ? 'Right' : 'Left'} hand colour picked. The ring shows where.`)
  }

  const onPictureClick = (event: React.MouseEvent<HTMLCanvasElement>): void => {
    if (!frame) return
    const at = pointInPicture(event.clientX, event.clientY)
    if (!at) return
    if (picking !== null) {
      pickAt(picking, Math.round(at.x), Math.round(at.y))
      return
    }
    // Without a hand button pressed, a click moves the nearest edge there: a way to place the box without dragging.
    if (box) {
      const edge = nearestEdge(box, at.x, at.y)
      const before = movedBox
      nudge(edge, (edge === 'left' || edge === 'right' ? at.x : at.y) - box[edge])
      setUndo({ box: before, edge })
      setMessage(`${EDGE_WORD[edge]} edge moved to where you clicked.`)
    }
  }

  const undoMove = (): void => {
    if (!undo) return
    setMovedBox(undo.box)
    setUndo(undefined)
    setMessage('')
    // The handle stays on the screen (it only moves), so it can take the focus at once.
    handleRefs.current[undo.edge]?.focus()
  }

  // A hand button starts (or stops) picking. The cross starts over the picture above the keyboard.
  const startPicking = (hand: Hand): void => {
    if (picking === hand) {
      setPicking(null)
      setCross(undefined)
      setMessage('')
      return
    }
    setPicking(hand)
    setUndo(undefined)
    if (frame && box) {
      setCross({ x: Math.round(frame.width / 2), y: Math.round(box.top / 2) })
      setMessage(`${hand === 'right' ? 'Right' : 'Left'} hand: ${CROSS_WORDS}`)
    }
  }

  const onCrossKey = (event: ReactKeyboardEvent<HTMLElement>): void => {
    if (!frame || !cross || picking === null) return
    const step = event.shiftKey ? BIG_STEP : 1
    let dx = 0
    let dy = 0
    if (event.key === 'ArrowLeft') dx = -step
    else if (event.key === 'ArrowRight') dx = step
    else if (event.key === 'ArrowUp') dy = -step
    else if (event.key === 'ArrowDown') dy = step
    else if (event.key === 'Enter') {
      event.preventDefault()
      pickAt(picking, cross.x, cross.y)
      return
    } else if (event.key === 'Escape') {
      event.preventDefault()
      stopPicking(picking)
      return
    } else return
    event.preventDefault()
    setCross({
      x: Math.max(0, Math.min(frame.width, cross.x + dx)),
      y: Math.max(0, Math.min(frame.height, cross.y + dy))
    })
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
  const edges: Edge[] = ['left', 'right', 'top', 'bottom']
  // The handles sit at the middle of the left and right edges, and a third and two thirds along the top and bottom,
  // so a short box keeps them apart.
  const handlePlace = (edge: Edge): { left: string; top: string } => {
    if (!frame || !box) return { left: '0%', top: '0%' }
    const width = box.right - box.left
    const x = edge === 'left' ? box.left : edge === 'right' ? box.right : box.left + width * (edge === 'top' ? 1 / 3 : 2 / 3)
    const y = edge === 'top' ? box.top : edge === 'bottom' ? box.bottom : (box.top + box.bottom) / 2
    return { left: `${(x / frame.width) * 100}%`, top: `${(y / frame.height) * 100}%` }
  }
  const durationS = info?.durationS ?? 0
  const momentText = `${formatTime(timeS)} of ${formatTime(durationS)}`
  const statusLine = (
    <p className={styles.status} role="status">
      {status}
    </p>
  )

  return (
    <main className={styles.screen}>
      <div className={styles.header}>
        <h1 className={styles.title} id="calibrate-title">
          Mark the keyboard
        </h1>
        <div className={styles.actions}>
          <BackLink to="#/video">Back to the video choice</BackLink>
        </div>
      </div>
      {lost ? (
        <>
          {statusLine}
          <p className={styles.hint}>
            <a href="#/video" className="button">
              Choose a video again
            </a>
          </p>
        </>
      ) : (
        <div className={styles.layout}>
          <section className={styles.panel} aria-labelledby="calibrate-picture">
            <h2 className={styles.panelTitle} id="calibrate-picture">
              1. Put the box on the keys
            </h2>
            <p className={styles.hint}>
              Drag a handle, or click one and use the arrow keys. Or click the picture to move the nearest edge. The top line
              is where the falling notes touch the keys.
            </p>
            <div
              className={styles.stage}
              ref={stage}
              style={frame ? ({ '--aspect': frame.width / frame.height } as React.CSSProperties) : undefined}
            >
              <canvas
                ref={baseCanvas}
                className={styles.canvas}
                role="img"
                aria-label="A picture from the video with the keyboard marked"
              />
              <canvas
                ref={overlayCanvas}
                aria-hidden="true"
                className={`${styles.overlay} ${picking === null ? '' : styles.picking}`}
                onClick={onPictureClick}
              />
              {frame && box
                ? edges.map((edge) => (
                    <div
                      key={edge}
                      ref={(el) => {
                        handleRefs.current[edge] = el
                      }}
                      role="slider"
                      tabIndex={0}
                      className={styles.handle}
                      style={handlePlace(edge)}
                      aria-label={EDGE_LABEL[edge]}
                      aria-orientation={edge === 'left' || edge === 'right' ? 'horizontal' : 'vertical'}
                      aria-valuemin={0}
                      aria-valuemax={edge === 'left' || edge === 'right' ? frame.width : frame.height}
                      aria-valuenow={Math.round(box[edge])}
                      aria-valuetext={`${Math.round(box[edge])} pixels from ${EDGE_PLACE[edge]} of the picture`}
                      onKeyDown={onHandleKey(edge)}
                      onPointerDown={(event) => event.currentTarget.setPointerCapture?.(event.pointerId)}
                      onPointerMove={onHandleDrag(edge)}
                    />
                  ))
                : null}
              {frame && cross && picking !== null ? (
                <div
                  ref={crossRef}
                  role="application"
                  tabIndex={0}
                  className={styles.cross}
                  data-cross=""
                  data-x={cross.x}
                  data-y={cross.y}
                  style={{ left: `${(cross.x / frame.width) * 100}%`, top: `${(cross.y / frame.height) * 100}%` }}
                  aria-label={`Colour picker for a ${picking} hand note. Use the arrow keys to move the cross onto a note and press Enter. Escape stops.`}
                  onKeyDown={onCrossKey}
                />
              ) : null}
            </div>
            <div className={styles.momentRow}>
              <label className={styles.moment} htmlFor="video-moment">
                Moment in the video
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
            <h2 className={styles.panelTitle} id="calibrate-marks">
              2. Say which keys it shows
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
            <h2 className={styles.panelTitle}>3. Pick the hand colours</h2>
            <HandColourPicker hands={hands} picking={picking} onStart={startPicking} buttons={buttons} />
            <div className={styles.statusRow}>
              {statusLine}
              {undo ? (
                <button type="button" className={`button button-secondary ${styles.undo}`} onClick={undoMove}>
                  Undo
                </button>
              ) : null}
            </div>
            <div className={styles.readRow}>
              <h2 className={styles.panelTitle}>4. Read the notes</h2>
              <button type="button" className="button" aria-disabled={!ready} onClick={readNotes}>
                Read the notes
              </button>
            </div>
            {todoText ? <p className={styles.hint}>Still to do: {todoText}.</p> : null}
          </section>
        </div>
      )}
    </main>
  )
}
