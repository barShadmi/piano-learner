import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { noteName } from '../../../shared/noteName'
import { checkCalibration, type Rgb, type VideoInfo } from '../../../shared/video'
import styles from './VideoCalibrate.module.css'
import {
  KEY_PRESETS,
  cLabels,
  guessKeys,
  isScanPitch,
  meanColour,
  moveEdge,
  parseNoteName,
  type Box,
  type Edge
} from './videoCalibration'
import { rememberCalibration, rememberVideo, videoSession } from './videoSession'

const NOT_READ = 'The picture could not be read. Try again.'
const BAD_RANGE = 'Type the first and last key like A0 and C8. Both must be between A0 and C8, and the first must be lower.'
const NEED_COLOURS = 'Pick the colour of a right hand note and a left hand note first.'
const MOMENT_STEPS = 1000
const FRAME_DELAY_MS = 200
const BIG_STEP = 10
const CROSS_WORDS = 'Use the arrow keys to move the cross, then Enter.'

interface Frame {
  width: number
  height: number
  scale: number
}

const EDGE_LABEL: Record<Edge, string> = {
  left: 'Keyboard left edge',
  right: 'Keyboard right edge',
  top: 'Keyboard top edge',
  bottom: 'Keyboard bottom edge'
}

// The colour of a design token, read once for the canvas drawing.
function token(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

const rgbText = (rgb: Rgb): string => `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`

export default function VideoCalibrate({ videoId }: { videoId: string }) {
  const remembered = videoSession(videoId)
  const [info, setInfo] = useState<VideoInfo | undefined>(remembered?.info)
  const [moment, setMoment] = useState(Math.round(MOMENT_STEPS * 0.2))
  const [frame, setFrame] = useState<Frame | undefined>(undefined)
  const [box, setBox] = useState<Box | undefined>(undefined)
  const [firstText, setFirstText] = useState(noteName(KEY_PRESETS[0].first))
  const [lastText, setLastText] = useState(noteName(KEY_PRESETS[0].last))
  const [picking, setPicking] = useState<'right' | 'left' | null>(null)
  // The cross-hair for picking with the keys, in picture pixels.
  const [cross, setCross] = useState<{ x: number; y: number } | undefined>(undefined)
  // Counts theme changes, so the marks are drawn again in the new colours.
  const [themeTick, setThemeTick] = useState(0)
  const [hands, setHands] = useState<{ right?: Rgb; left?: Rgb }>({})
  const [message, setMessage] = useState('')
  const [lost, setLost] = useState(false)

  const baseCanvas = useRef<HTMLCanvasElement>(null)
  const overlayCanvas = useRef<HTMLCanvasElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const firstLoad = useRef(true)
  const crossRef = useRef<HTMLDivElement>(null)
  const rightButton = useRef<HTMLButtonElement>(null)
  const leftButton = useRef<HTMLButtonElement>(null)

  const timeS = info === undefined ? 0 : (moment / MOMENT_STEPS) * info.durationS

  // The marks take their colours from the theme when they are drawn: draw again when the theme changes.
  useEffect(() => {
    const bump = (): void => setThemeTick((tick) => tick + 1)
    const watcher = new MutationObserver(bump)
    watcher.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    const scheme = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : undefined
    scheme?.addEventListener?.('change', bump)
    return () => {
      watcher.disconnect()
      scheme?.removeEventListener?.('change', bump)
    }
  }, [])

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
        rememberVideo(videoId, { title: 'Video', source: {}, ...videoSession(videoId), info: found })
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

  // The picture at the chosen moment. The first one comes at once, later ones wait until the slider rests.
  useEffect(() => {
    if (info === undefined) return
    let stopped = false
    const wait = firstLoad.current ? 0 : FRAME_DELAY_MS
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const reply = await window.pianoLearner.video.frame(videoId, timeS)
          if (stopped) return
          if (!reply.ok) {
            setMessage(reply.error)
            return
          }
          const bitmap = await createImageBitmap(new Blob([reply.data.slice()], { type: 'image/jpeg' }))
          if (stopped) {
            bitmap.close()
            return
          }
          const canvas = baseCanvas.current
          if (canvas) {
            canvas.width = reply.width
            canvas.height = reply.height
            canvas.getContext('2d', { willReadFrequently: true })?.drawImage(bitmap, 0, 0, reply.width, reply.height)
          }
          bitmap.close()
          firstLoad.current = false
          setMessage('')
          setFrame({ width: reply.width, height: reply.height, scale: reply.scale })
          // The box starts as the bottom fifth of the picture.
          setBox((current) => current ?? { left: 0, right: reply.width, top: Math.round(reply.height * 0.8), bottom: reply.height })
        } catch (error) {
          console.error('The picture could not be shown:', error)
          if (!stopped) setMessage(NOT_READ)
        }
      })()
    }, wait)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [videoId, info, timeS])

  const first = parseNoteName(firstText)
  const last = parseNoteName(lastText)
  const rangeOk = first !== undefined && last !== undefined && isScanPitch(first) && isScanPitch(last) && first < last

  // Draw the marks over the picture: the box, the guessed keys and the C names.
  useEffect(() => {
    const canvas = overlayCanvas.current
    if (!canvas || !frame || !box) return
    canvas.width = frame.width
    canvas.height = frame.height
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, frame.width, frame.height)
    const line = Math.max(2, Math.round(frame.width / 400))
    const accent = token('--accent')
    const light = token('--surface')
    const keyLine = token('--correct')
    ctx.lineWidth = line * 3
    ctx.strokeStyle = light
    ctx.strokeRect(box.left, box.top, box.right - box.left, box.bottom - box.top)
    ctx.lineWidth = line
    ctx.strokeStyle = accent
    ctx.strokeRect(box.left, box.top, box.right - box.left, box.bottom - box.top)
    if (!rangeOk) return
    ctx.strokeStyle = keyLine
    ctx.lineWidth = line
    const keys = guessKeys(box, first, last)
    const blackBottom = box.top + (box.bottom - box.top) * 0.6
    for (const key of keys) {
      ctx.beginPath()
      if (key.black) {
        ctx.rect(key.left, box.top, key.right - key.left, blackBottom - box.top)
      } else {
        ctx.moveTo(key.left, box.top)
        ctx.lineTo(key.left, box.bottom)
      }
      ctx.stroke()
    }
    ctx.font = `${Math.max(12, Math.round(frame.width / 70))}px sans-serif`
    ctx.textAlign = 'center'
    for (const label of cLabels(box, first, last)) {
      const width = ctx.measureText(label.text).width
      const y = box.bottom - line * 4
      ctx.fillStyle = light
      ctx.fillRect(label.x - width / 2 - 2, y - Math.round(frame.width / 70) - 2, width + 4, Math.round(frame.width / 70) + 6)
      ctx.fillStyle = token('--text')
      ctx.fillText(label.text, label.x, y)
    }
  }, [frame, box, first, last, rangeOk, themeTick])

  const nudge = (edge: Edge, delta: number): void => {
    if (!frame) return
    setBox((current) => (current ? moveEdge(current, edge, delta, frame) : current))
  }

  const onHandleKey = (edge: Edge) => (event: ReactKeyboardEvent<HTMLElement>) => {
    const step = event.shiftKey ? BIG_STEP : 1
    const horizontal = edge === 'left' || edge === 'right'
    let delta = 0
    if (horizontal && event.key === 'ArrowLeft') delta = -step
    else if (horizontal && event.key === 'ArrowRight') delta = step
    else if (!horizontal && event.key === 'ArrowUp') delta = -step
    else if (!horizontal && event.key === 'ArrowDown') delta = step
    if (delta === 0) return
    event.preventDefault()
    nudge(edge, delta)
  }

  const onHandleDrag = (edge: Edge) => (event: ReactPointerEvent<HTMLElement>) => {
    if (event.buttons === 0 || !frame || !box) return
    const rect = stage.current?.getBoundingClientRect()
    if (!rect || rect.width === 0 || rect.height === 0) return
    const x = ((event.clientX - rect.left) / rect.width) * frame.width
    const y = ((event.clientY - rect.top) / rect.height) * frame.height
    nudge(edge, (edge === 'left' || edge === 'right' ? x : y) - box[edge])
  }

  const pickAt = (hand: 'right' | 'left', x: number, y: number): void => {
    if (!frame) return
    const ctx = baseCanvas.current?.getContext('2d', { willReadFrequently: true })
    if (!ctx) return
    const x0 = Math.max(0, Math.min(frame.width - 5, Math.round(x) - 2))
    const y0 = Math.max(0, Math.min(frame.height - 5, Math.round(y) - 2))
    const colour = meanColour(ctx.getImageData(x0, y0, 5, 5).data, 5, 2, 2)
    setHands((current) => ({ ...current, [hand]: colour }))
    setMessage(`${hand === 'right' ? 'Right' : 'Left'} hand colour picked.`)
    setPicking(null)
    setCross(undefined)
    ;(hand === 'right' ? rightButton : leftButton).current?.focus()
  }

  const pickColour = (event: React.MouseEvent<HTMLCanvasElement>): void => {
    if (picking === null || !frame) return
    const rect = event.currentTarget.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return
    pickAt(
      picking,
      Math.round(((event.clientX - rect.left) / rect.width) * frame.width),
      Math.round(((event.clientY - rect.top) / rect.height) * frame.height)
    )
  }

  // A hand button starts (or stops) picking. The cross starts over the picture above the keyboard.
  const startPicking = (hand: 'right' | 'left'): void => {
    if (picking === hand) {
      setPicking(null)
      setCross(undefined)
      setMessage('')
      return
    }
    setPicking(hand)
    if (frame && box) {
      setCross({ x: Math.round(frame.width / 2), y: Math.round(box.top / 2) })
      setMessage(CROSS_WORDS)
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
      const hand = picking
      setPicking(null)
      setCross(undefined)
      setMessage('')
      ;(hand === 'right' ? rightButton : leftButton).current?.focus()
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
      setMessage(BAD_RANGE)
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
      setMessage('The keyboard marks are not valid. Move the box over the keyboard and try again.')
      return
    }
    rememberCalibration(videoId, calibration)
    window.location.hash = `#/video/${videoId}/scan`
  }

  const labels = first !== undefined && last !== undefined && rangeOk ? cLabels({ left: 0, right: 1, top: 0, bottom: 1 }, first, last) : []
  const cRange =
    labels.length === 0 ? 'none' : labels.length === 1 ? labels[0].text : `${labels[0].text} to ${labels[labels.length - 1].text}`
  const ready = frame !== undefined && rangeOk && hands.right !== undefined && hands.left !== undefined
  const status = message || (frame && !rangeOk ? BAD_RANGE : '')
  const edges: Edge[] = ['left', 'right', 'top', 'bottom']
  const handlePlace = (edge: Edge): { left: string; top: string } => {
    if (!frame || !box) return { left: '0%', top: '0%' }
    const middleX = (box.left + box.right) / 2
    const middleY = (box.top + box.bottom) / 2
    const x = edge === 'left' ? box.left : edge === 'right' ? box.right : middleX
    const y = edge === 'top' ? box.top : edge === 'bottom' ? box.bottom : middleY
    return { left: `${(x / frame.width) * 100}%`, top: `${(y / frame.height) * 100}%` }
  }

  return (
    <main className={styles.screen}>
      <div className={styles.header}>
        <h1 className={styles.title} id="calibrate-title">
          Mark the keyboard
        </h1>
        <div className={styles.actions}>
          <a href="#/video" className="button button-secondary">
            Back to video choice
          </a>
        </div>
      </div>
      <p className={styles.status} role="status">
        {status}
      </p>
      {lost ? (
        <p className={styles.hint}>
          <a href="#/video" className="button">
            Pick a video again
          </a>
        </p>
      ) : (
        <div className={styles.layout}>
          <section className={styles.panel} aria-labelledby="calibrate-picture">
            <h2 className={styles.panelTitle} id="calibrate-picture">
              Picture from the video
            </h2>
            <p className={styles.hint}>
              Drag the four handles, or focus one and use the arrow keys (Shift for bigger steps), until the box covers the
              keys. The top line is where the falling notes touch the keys.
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
                onClick={pickColour}
              />
              {frame && box
                ? edges.map((edge) => (
                    <div
                      key={edge}
                      role="slider"
                      tabIndex={0}
                      className={styles.handle}
                      style={handlePlace(edge)}
                      aria-label={EDGE_LABEL[edge]}
                      aria-orientation={edge === 'left' || edge === 'right' ? 'horizontal' : 'vertical'}
                      aria-valuemin={0}
                      aria-valuemax={edge === 'left' || edge === 'right' ? frame.width : frame.height}
                      aria-valuenow={Math.round(box[edge])}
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
                  aria-label={`Colour picker for a ${picking} hand note. ${CROSS_WORDS} Escape stops.`}
                  onKeyDown={onCrossKey}
                />
              ) : null}
            </div>
            <label className={styles.moment} htmlFor="video-moment">
              Moment in the video
            </label>
            <input
              id="video-moment"
              className={styles.slider}
              type="range"
              min={0}
              max={MOMENT_STEPS}
              step={1}
              value={moment}
              onChange={(event) => setMoment(Number(event.target.value))}
            />
            <span className={styles.moment}>
              {Math.round(timeS)} s of {Math.round(info?.durationS ?? 0)} s
            </span>
          </section>
          <section className={styles.panel} aria-labelledby="calibrate-marks">
            <h2 className={styles.panelTitle} id="calibrate-marks">
              Your marks
            </h2>
            <fieldset className={styles.group}>
              <legend className={styles.legend}>How many keys does the keyboard show?</legend>
              <div className={styles.presets}>
                {KEY_PRESETS.map((preset) => (
                  <label key={preset.keys} className={styles.choice} htmlFor={`keys-${preset.keys}`}>
                    <input
                      id={`keys-${preset.keys}`}
                      type="radio"
                      name="keys"
                      checked={first === preset.first && last === preset.last}
                      onChange={() => {
                        setFirstText(noteName(preset.first))
                        setLastText(noteName(preset.last))
                      }}
                    />
                    {preset.keys} keys
                  </label>
                ))}
              </div>
              <div className={styles.names}>
                <div className={styles.nameField}>
                  <label htmlFor="first-note">First note</label>
                  <input
                    id="first-note"
                    className={styles.field}
                    type="text"
                    value={firstText}
                    spellCheck={false}
                    autoComplete="off"
                    onChange={(event) => setFirstText(event.target.value)}
                  />
                </div>
                <div className={styles.nameField}>
                  <label htmlFor="last-note">Last note</label>
                  <input
                    id="last-note"
                    className={styles.field}
                    type="text"
                    value={lastText}
                    spellCheck={false}
                    autoComplete="off"
                    onChange={(event) => setLastText(event.target.value)}
                  />
                </div>
              </div>
              {rangeOk ? null : <p className={styles.problem}>{BAD_RANGE}</p>}
            </fieldset>
            <p className={styles.hint}>
              Green lines on the keys, C names ({cRange}) on the C keys.
            </p>
            {(['right', 'left'] as const).map((hand) => {
              const word = hand === 'right' ? 'Right' : 'Left'
              const colour = hands[hand]
              return (
                <div key={hand} className={styles.handRow}>
                  <button
                    type="button"
                    ref={hand === 'right' ? rightButton : leftButton}
                    className={`button button-secondary ${styles.handButton}`}
                    aria-pressed={picking === hand}
                    onClick={() => startPicking(hand)}
                  >
                    This is a {hand} hand note
                  </button>
                  <div className={styles.swatch} data-hand={hand}>
                    {colour ? (
                      <>
                        <span className={styles.chip} style={{ background: rgbText(colour) }} />
                        <span>{word}</span>
                      </>
                    ) : (
                      <>
                        <span>{word}: not picked yet</span>
                      </>
                    )}
                  </div>
                </div>
              )
            })}
            <p className={styles.hint}>
              Press a hand button, then click a falling note, or use the arrow keys and Enter.
            </p>
            <button type="button" className="button" aria-disabled={!ready} onClick={readNotes}>
              Read the notes
            </button>
          </section>
        </div>
      )}
    </main>
  )
}
