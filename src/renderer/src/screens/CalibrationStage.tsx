// The picture from the video with the marks over it: the box handles, the picking cross and a zoom on the keys.
import { useEffect, useRef, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'
import type { Hand } from './HandColourPicker'
import type { Frame } from './useVideoFrame'
import type { Box, Edge } from './videoCalibration'
import styles from './VideoCalibrate.module.css'

const EDGE_LABEL: Record<Edge, string> = {
  left: 'Keyboard left edge',
  right: 'Keyboard right edge',
  top: 'Keyboard top edge',
  bottom: 'Keyboard bottom edge'
}
const EDGE_PLACE: Record<Edge, string> = { left: 'the left', right: 'the left', top: 'the top', bottom: 'the top' }
const EDGES: Edge[] = ['left', 'right', 'top', 'bottom']

interface Props {
  frame: Frame | undefined
  box: Box | undefined
  zoomed: boolean
  picking: Hand | null
  cross: { x: number; y: number } | undefined
  baseCanvas: RefObject<HTMLCanvasElement | null>
  overlayCanvas: RefObject<HTMLCanvasElement | null>
  stage: RefObject<HTMLDivElement | null>
  crossRef: RefObject<HTMLDivElement | null>
  handleRefs: RefObject<Partial<Record<Edge, HTMLDivElement | null>>>
  onPictureClick: (event: ReactMouseEvent<HTMLCanvasElement>) => void
  onHandleKey: (edge: Edge) => (event: ReactKeyboardEvent<HTMLElement>) => void
  onHandleDrag: (edge: Edge) => (event: ReactPointerEvent<HTMLElement>) => void
  onCrossKey: (event: ReactKeyboardEvent<HTMLElement>) => void
}

export default function CalibrationStage({
  frame,
  box,
  zoomed,
  picking,
  cross,
  baseCanvas,
  overlayCanvas,
  stage,
  crossRef,
  handleRefs,
  onPictureClick,
  onHandleKey,
  onHandleDrag,
  onCrossKey
}: Props) {
  const zoomWindow = useRef<HTMLDivElement>(null)

  // Zoomed in, the window shows the keyboard strip: the box is brought to the middle of it.
  useEffect(() => {
    const view = zoomWindow.current
    const stageEl = stage.current
    if (!zoomed || !view || !stageEl || !frame || !box) {
      if (view) view.scrollTo?.({ left: 0, top: 0 })
      return
    }
    const midX = ((box.left + box.right) / 2 / frame.width) * stageEl.clientWidth
    const midY = ((box.top + box.bottom) / 2 / frame.height) * stageEl.clientHeight
    view.scrollTo?.({ left: midX - view.clientWidth / 2, top: midY - view.clientHeight / 2 })
    // Only when the zoom is switched, not on every move of a handle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoomed])

  // The handles sit at the middle of the left and right edges, and a third and two thirds along the top and bottom,
  // so a short box keeps them apart.
  const handlePlace = (edge: Edge): { left: string; top: string } => {
    if (!frame || !box) return { left: '0%', top: '0%' }
    const width = box.right - box.left
    const x = edge === 'left' ? box.left : edge === 'right' ? box.right : box.left + width * (edge === 'top' ? 1 / 3 : 2 / 3)
    const y = edge === 'top' ? box.top : edge === 'bottom' ? box.bottom : (box.top + box.bottom) / 2
    return { left: `${(x / frame.width) * 100}%`, top: `${(y / frame.height) * 100}%` }
  }

  return (
    <div
      className={zoomed ? styles.zoomWindow : undefined}
      ref={zoomWindow}
      data-zoom-window={zoomed ? '' : undefined}
      tabIndex={zoomed ? 0 : undefined}
      role={zoomed ? 'group' : undefined}
      aria-label={zoomed ? 'The keys, magnified. Scroll to move around.' : undefined}
    >
      <div
        className={`${styles.stage} ${zoomed ? styles.stageZoomed : ''}`}
        ref={stage}
        data-stage=""
        data-zoomed={zoomed ? 'true' : 'false'}
        style={frame ? ({ '--aspect': frame.width / frame.height } as CSSProperties) : undefined}
      >
        <canvas ref={baseCanvas} className={styles.canvas} role="img" aria-label="A picture from the video with the keyboard marked" />
        <canvas
          ref={overlayCanvas}
          aria-hidden="true"
          className={`${styles.overlay} ${picking === null ? '' : styles.picking}`}
          onClick={onPictureClick}
        />
        {frame && box
          ? EDGES.map((edge) => (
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
    </div>
  )
}
