import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { handPoses, type HandPose, type HandPoses } from '../../../shared/handPose'
import type { Hand } from '../../../shared/song/types'
import type { NoteTiming } from '../../../shared/timedNotes'
import styles from './Hands.module.css'
import { keyCentre } from './layout'

// The strip fills the keyboard's board: 52 white keys wide and 5.5 white keys tall (the keyboard keeps these proportions).
// Everything is drawn in white-key units and turned into pixels with the measured width, so the numbers on the
// fingertips can use the text tokens as they are. It assumes the full 88-key keyboard.
const WHITE_KEYS = 52
const BOARD_UNITS = 5.5
// Used before the strip has been measured (and where there is no layout, as in tests).
const FALLBACK_UNIT_PX = 20

const FINGER_WIDTH = 0.8
const PALM_WIDTH = 3.4
// Black keys end at 62% of the board, so the fingertips start just below them, on the white keys' lower part.
const FINGER_TOP = 3.5
const FINGER_LENGTH = [0.75, 0.85, 0.9, 0.85, 0.75] as const
// The palm is a short pill under the fingers, above the bottom of the keys, below the key letters (the R2, L3 on a lit key), so those stay readable.
const PALM_TOP = 4.85
const PALM_HEIGHT = 0.5
// A finger that plays moves down this far.
const PRESS_DROP = 0.25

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
  useEffect(() => {
    // Not active: no memory of where the hands were.
    if (!active) {
      last.current = noPoses
      return
    }
    let frame = 0
    const tick = (): void => {
      const next = handPoses(notes, clock.nowSeconds(), last.current)
      last.current = next
      // Stored only when something changed, so the screen is not redrawn on every frame.
      setPoses((shown) => (signature(shown) === signature(next) ? shown : next))
      frame = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(frame)
  }, [notes, clock, active])
  return active ? poses : noPoses
}

function HandView({ pose, unit, faded }: { pose: HandPose; unit: number; faded: boolean }) {
  const centres = pose.fingers.map((f) => keyCentre(f.pitch))
  const palmX = centres.reduce((sum, x) => sum + x, 0) / centres.length
  const px = (units: number): number => units * unit
  const side = pose.hand === 'right' ? styles.right : styles.left
  return (
    <g className={`${styles.hand} ${side}`} data-hand={pose.hand} data-anchor={pose.anchorPitch} data-resting={pose.resting} data-faded={faded}>
      <g className={styles.part} style={{ transform: `translate(${px(palmX)}px, 0px)` }}>
        <rect className={styles.palm} x={px(-PALM_WIDTH / 2)} y={px(PALM_TOP)} width={px(PALM_WIDTH)} height={px(PALM_HEIGHT)} rx={px(PALM_HEIGHT / 2)} />
        <rect className={styles.edge} x={px(-PALM_WIDTH / 2)} y={px(PALM_TOP)} width={px(PALM_WIDTH)} height={px(PALM_HEIGHT)} rx={px(PALM_HEIGHT / 2)} />
        <text className={styles.label} data-label x={0} y={px(PALM_TOP + PALM_HEIGHT / 2)} textAnchor="middle" dominantBaseline="central">
          {pose.hand === 'right' ? 'R' : 'L'}
        </text>
      </g>
      {pose.fingers.map((f, i) => {
        const length = FINGER_LENGTH[f.finger - 1]
        return (
          <g
            key={f.finger}
            className={`${styles.part} ${styles.finger}`}
            data-finger={f.finger}
            data-pitch={f.pitch}
            data-pressed={f.pressed}
            style={{ transform: `translate(${px(centres[i])}px, ${px(f.pressed ? PRESS_DROP : 0)}px)` }}
          >
            <rect className={styles.tip} x={px(-FINGER_WIDTH / 2)} y={px(FINGER_TOP)} width={px(FINGER_WIDTH)} height={px(length)} rx={px(FINGER_WIDTH / 2)} />
            <rect className={styles.edge} x={px(-FINGER_WIDTH / 2)} y={px(FINGER_TOP)} width={px(FINGER_WIDTH)} height={px(length)} rx={px(FINGER_WIDTH / 2)} />
            <text className={styles.number} x={0} y={px(FINGER_TOP + 0.38)} textAnchor="middle" dominantBaseline="central">
              {f.finger}
            </text>
          </g>
        )
      })}
    </g>
  )
}

/**
 * Two simple hands drawn on the keys (give this to Keyboard as its `overlay`), following the fingering of the notes it is given (they need fingers).
 * It is a picture only: a screen reader gets the same help from the text and the keyboard hints.
 * `clock` tells it which second of the song it is. While `active` is false it draws no hand. `fadedHand` is the hand Bar is not practising: it is drawn dim, like a resting hand.
 */
export default function Hands({ notes, clock, active = true, fadedHand }: { notes: readonly NoteTiming[]; clock: { nowSeconds(): number }; active?: boolean; fadedHand?: Hand }) {
  const poses = usePoses(notes, clock, active)
  const reduced = usePrefersReducedMotion()
  const box = useRef<HTMLDivElement>(null)
  const [unit, setUnit] = useState(FALLBACK_UNIT_PX)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const measure = (): void => {
      const width = el.getBoundingClientRect().width
      if (width > 0) setUnit(width / WHITE_KEYS)
    }
    measure()
    if (typeof ResizeObserver !== 'function') return
    const watcher = new ResizeObserver(measure)
    watcher.observe(el)
    return () => watcher.disconnect()
  }, [])
  return (
    <div ref={box} className={styles.hands} data-hands data-glide={!reduced} aria-hidden="true">
      <svg className={styles.svg} viewBox={`0 0 ${WHITE_KEYS * unit} ${BOARD_UNITS * unit}`} focusable="false">
        {(['left', 'right'] as const).map((hand) => (poses[hand] ? <HandView key={hand} pose={poses[hand]} unit={unit} faded={fadedHand === hand} /> : null))}
      </svg>
    </div>
  )
}
