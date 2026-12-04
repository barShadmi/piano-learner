import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { handPoses, type HandPose, type HandPoses } from '../../../shared/handPose'
import type { Hand } from '../../../shared/song/types'
import type { NoteTiming } from '../../../shared/timedNotes'
import styles from './Hands.module.css'
import { fanTips, FINGER_HEIGHT, FINGER_TOP, FINGER_WIDTH } from './fingerFan'
import { keyCentre } from './layout'
import { boardOf } from './range'

// The strip fills the keyboard's board (5.5 white keys tall; as wide as the Keyboard's range, 52 white keys for the whole keyboard).
// Everything is drawn in white-key units and turned into pixels with the measured width, so the numbers on the
// fingertips can use the text tokens as they are.
// Used before the strip has been measured (and where there is no layout, as in tests).
const FALLBACK_UNIT_PX = 20
const FALLBACK_GAP_PX = 4

const PALM_WIDTH = 3.4
// The palm is a short pill under the fingers, above the bottom of the keys, below the key letters (the R2, L3 on a lit key), so those stay readable.
const PALM_TOP = 4.85
const PALM_HEIGHT = 0.5

const noPoses: HandPoses = {}

function signature(poses: HandPoses): string {
  return (['right', 'left'] as const)
    .map((hand) => {
      const pose = poses[hand]
      return pose ? `${hand}:${pose.resting ? 'r' : 'a'}:${pose.fingers.map((f) => `${f.pitch}${f.pressed ? '!' : ''}`).join(',')}` : `${hand}:-`
    })
    .join('|')
}

function usePrefersReducedMotion(): boolean {
  const query = (): MediaQueryList | undefined => (typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : undefined)
  const [reduced, setReduced] = useState(() => query()?.matches === true)
  useEffect(() => {
    const list = query()
    const change = (): void => setReduced(list?.matches === true)
    list?.addEventListener?.('change', change)
    return () => list?.removeEventListener?.('change', change)
  }, [])
  return reduced
}

// The poses at the clock's time, found again every frame but only stored when something changed.
function usePoses(notes: readonly NoteTiming[], clock: { nowSeconds(): number }, active: boolean): HandPoses {
  const [poses, setPoses] = useState<HandPoses>(noPoses)
  // Where the hands were last, so a hand with no note near stays there.
  const last = useRef<HandPoses>(noPoses)
  // What the stored poses are (it stays right while inactive), and at which second: a frame at the same second, or with the same poses, does nothing.
  const shownSignature = useRef(signature(noPoses))
  const lastSecond = useRef<number>(NaN)
  useEffect(() => {
    // Not active: no memory of where the hands were.
    if (!active) {
      last.current = noPoses
      lastSecond.current = NaN
      return
    }
    lastSecond.current = NaN
    let frame = 0
    const tick = (): void => {
      const second = clock.nowSeconds()
      if (second !== lastSecond.current) {
        lastSecond.current = second
        const next = handPoses(notes, second, last.current)
        last.current = next
        const sig = signature(next)
        if (sig !== shownSignature.current) {
          shownSignature.current = sig
          setPoses(next)
        }
      }
      frame = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(frame)
  }, [notes, clock, active])
  return active ? poses : noPoses
}

// One piece of a hand (the palm or a fingertip) is a small svg of its own, so it moves with a transform on its own
// element (a compositor-friendly move) instead of a transition on a group inside one big svg.
function Part({ className, left, top, width, height, x, children, ...data }: { className: string; left: number; top: number; width: number; height: number; x: number; children: ReactNode; [key: `data-${string}`]: string | number | boolean | undefined }) {
  return (
    <svg
      className={className}
      data-part
      {...data}
      width={width}
      height={height}
      focusable="false"
      style={{ left: `${left}px`, top: `${top}px`, transform: `translate(${x}px, 0px)` }}
    >
      {children}
    </svg>
  )
}

function HandView({ pose, unit, gapPx, x0, faded }: { pose: HandPose; unit: number; gapPx: number; x0: number; faded: boolean }) {
  const centres = pose.fingers.map((f) => keyCentre(f.pitch) - x0)
  // Fingers close together (a black key beside a white one, two on one key) are fanned sideways so no tip covers another.
  const placed = fanTips(centres, FINGER_WIDTH, gapPx / unit)
  const palmX = placed.reduce((sum, x) => sum + x, 0) / placed.length
  const px = (units: number): number => units * unit
  const side = pose.hand === 'right' ? styles.right : styles.left
  return (
    <div className={`${styles.hand} ${side}`} data-hand={pose.hand} data-anchor={pose.anchorPitch} data-resting={pose.resting} data-faded={faded}>
      <Part className={styles.part} left={px(-PALM_WIDTH / 2)} top={px(PALM_TOP)} width={px(PALM_WIDTH)} height={px(PALM_HEIGHT)} x={px(palmX)} data-palm>
        <rect className={styles.palm} width={px(PALM_WIDTH)} height={px(PALM_HEIGHT)} rx={px(PALM_HEIGHT / 2)} />
        <rect className={styles.edge} width={px(PALM_WIDTH)} height={px(PALM_HEIGHT)} rx={px(PALM_HEIGHT / 2)} />
        <text className={styles.label} data-label x={px(PALM_WIDTH / 2)} y={px(PALM_HEIGHT / 2)} textAnchor="middle" dominantBaseline="central">
          {pose.hand === 'right' ? 'R' : 'L'}
        </text>
      </Part>
      {pose.fingers.map((f, i) => (
        <Part
          key={f.finger}
          className={`${styles.part} ${styles.finger}`}
          left={px(-FINGER_WIDTH / 2)}
          top={px(FINGER_TOP)}
          width={px(FINGER_WIDTH)}
          height={px(FINGER_HEIGHT)}
          x={px(placed[i])}
          data-finger={f.finger}
          data-pitch={f.pitch}
          data-pressed={f.pressed}
        >
          <rect className={styles.tip} width={px(FINGER_WIDTH)} height={px(FINGER_HEIGHT)} rx={px(FINGER_WIDTH / 2)} />
          <rect className={styles.edge} width={px(FINGER_WIDTH)} height={px(FINGER_HEIGHT)} rx={px(FINGER_WIDTH / 2)} />
          <text className={styles.number} x={px(FINGER_WIDTH / 2)} y={px(FINGER_HEIGHT / 2)} textAnchor="middle" dominantBaseline="central">
            {f.finger}
          </text>
        </Part>
      ))}
    </div>
  )
}

/**
 * Two simple hands drawn on the keys (give this to Keyboard as its `overlay`), following the fingering of the notes it is given (they need fingers).
 * It is a picture only: a screen reader gets the same help from the text and the keyboard hints.
 * `range` is the Keyboard's `range` (the keys it draws); without it the whole 88 keys are assumed, so give both the same range.
 * `clock` tells it which second of the song it is. While `active` is false it draws no hand. `fadedHand` is the hand Bar is not practising: it is drawn dim, like a resting hand.
 */
export default function Hands({ notes, clock, active = true, fadedHand, range }: { notes: readonly NoteTiming[]; clock: { nowSeconds(): number }; active?: boolean; fadedHand?: Hand; range?: readonly [number, number] }) {
  const poses = usePoses(notes, clock, active)
  const { x0, whites } = boardOf(range)
  const reduced = usePrefersReducedMotion()
  const box = useRef<HTMLDivElement>(null)
  const [unit, setUnit] = useState(FALLBACK_UNIT_PX)
  // The least space between two fingertips is the --space-1 token (4 px when the style is not there, as in tests).
  const [gapPx, setGapPx] = useState(FALLBACK_GAP_PX)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const measure = (): void => {
      const width = el.getBoundingClientRect().width
      if (width > 0) setUnit(width / whites)
      const gap = parseFloat(getComputedStyle(el).getPropertyValue('--space-1'))
      setGapPx(gap > 0 ? gap : FALLBACK_GAP_PX)
    }
    measure()
    if (typeof ResizeObserver !== 'function') return
    const watcher = new ResizeObserver(measure)
    watcher.observe(el)
    return () => watcher.disconnect()
  }, [whites])
  return (
    <div ref={box} className={styles.hands} data-hands data-glide={!reduced} aria-hidden="true">
      {(['left', 'right'] as const).map((hand) => (poses[hand] ? <HandView key={hand} pose={poses[hand]} unit={unit} gapPx={gapPx} x0={x0} faded={fadedHand === hand} /> : null))}
    </div>
  )
}
