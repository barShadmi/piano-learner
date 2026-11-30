import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { defaultLoop, type LoopSetting } from '../../../shared/loop'
import { loopAriaLabel, loopLabel } from './playState'
import styles from './Play.module.css'

// One row of the panel: the name, then minus, "Bar 5" and plus. The buttons are 44 px and keyboard operable.
// At the end of the song a button does nothing and says so with aria-disabled (it stays focusable).
function Stepper({
  label,
  value,
  canBack,
  canForward,
  onBack,
  onForward
}: {
  label: string
  value: number
  canBack: boolean
  canForward: boolean
  onBack: () => void
  onForward: () => void
}) {
  return (
    <div className={styles.handsRow} role="group" aria-label={label}>
      <span className={styles.handsLabel}>{label}</span>
      <div className={styles.loopStepper}>
        <button
          type="button"
          className={`button button-secondary ${styles.loopStep}`}
          aria-label={`${label}: previous`}
          aria-disabled={!canBack}
          onClick={() => canBack && onBack()}
        >
          −
        </button>
        <span className={styles.loopValue} role="status">
          Bar {value}
        </span>
        <button
          type="button"
          className={`button button-secondary ${styles.loopStep}`}
          aria-label={`${label}: next`}
          aria-disabled={!canForward}
          onClick={() => canForward && onForward()}
        >
          +
        </button>
      </div>
    </div>
  )
}

// "Loop: off" or "Loop: 5–8" in the header, next to the tempo and the hands. It opens a small panel over the
// falling notes (no row of its own: the notes need every pixel) with a switch, the first and last bar, and a button for
// the whole song. Escape, a click elsewhere, moving focus away, or the button again closes it.
// `belowId` is the element the panel opens under (the legend), so the panel never covers the controls above it.
export default function LoopMenu({
  loop,
  barCount,
  onChange,
  belowId
}: {
  loop: LoopSetting
  barCount: number
  onChange: (next: LoopSetting) => void
  belowId?: string
}) {
  const [open, setOpen] = useState(false)
  const [top, setTop] = useState<number | undefined>(undefined)
  const wrap = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)

  useLayoutEffect(() => {
    if (!open) return
    const below = belowId === undefined ? null : document.getElementById(belowId)
    const bottom = (below ?? button.current)?.getBoundingClientRect().bottom
    setTop(bottom === undefined ? undefined : bottom + 4)
  }, [open, belowId])

  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent): void => {
      if (wrap.current && e.target instanceof Node && !wrap.current.contains(e.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])

  const last = Math.max(1, barCount)
  return (
    <div
      className={styles.loopMenu}
      ref={wrap}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          setOpen(false)
          button.current?.focus()
        }
      }}
      onBlur={(e) => {
        // Focus moved out of the menu (Tab past the last button): close it, so it never sits over a control.
        if (open && !(e.relatedTarget instanceof Node && wrap.current?.contains(e.relatedTarget))) setOpen(false)
      }}
    >
      <button
        type="button"
        ref={button}
        className={`button button-secondary ${styles.handsButton}`}
        aria-label={loopAriaLabel(loop)}
        aria-expanded={open}
        aria-controls={open ? 'play-loop-panel' : undefined}
        onClick={() => setOpen((now) => !now)}
      >
        {loopLabel(loop)}
        <span aria-hidden="true" className={styles.caret}>
          {open ? '▴' : '▾'}
        </span>
      </button>
      {open ? (
        <div id="play-loop-panel" role="group" aria-label="Loop" tabIndex={-1} className={styles.handsPanel} style={{ top }}>
          <p className={styles.panelHint}>Repeats these bars. A bar is one measure.</p>
          <label className={styles.loopSwitch}>
            <input
              type="checkbox"
              role="switch"
              checked={loop.on}
              onChange={(e) => onChange({ ...loop, on: e.target.checked })}
            />
            Loop {loop.on ? 'on' : 'off'}
          </label>
          <Stepper
            label="From bar"
            value={loop.fromBar}
            canBack={loop.fromBar > 1}
            canForward={loop.fromBar < last}
            onBack={() => onChange({ ...loop, fromBar: loop.fromBar - 1 })}
            onForward={() => {
              const fromBar = loop.fromBar + 1
              onChange({ ...loop, fromBar, toBar: Math.max(loop.toBar, fromBar) })
            }}
          />
          <Stepper
            label="To bar"
            value={loop.toBar}
            canBack={loop.toBar > 1}
            canForward={loop.toBar < last}
            onBack={() => {
              const toBar = loop.toBar - 1
              onChange({ ...loop, toBar, fromBar: Math.min(loop.fromBar, toBar) })
            }}
            onForward={() => onChange({ ...loop, toBar: loop.toBar + 1 })}
          />
          <button
            type="button"
            className={`button button-secondary ${styles.loopWhole}`}
            onClick={() => onChange({ ...defaultLoop(last), on: loop.on })}
          >
            Whole song
          </button>
        </div>
      ) : null}
    </div>
  )
}
