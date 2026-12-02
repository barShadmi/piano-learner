import { memo, useEffect, useRef, useState, type RefObject } from 'react'
import { defaultLoop, type LoopSetting } from '../../../shared/loop'
import BarStepper from './BarStepper'
import { loopAriaLabel, loopLabel } from './playState'
import styles from './Play.module.css'
import { usePanelPlacement } from './usePanelPlacement'

// One row of the panel: the name, then the shared bar stepper.
function Stepper({
  label,
  value,
  last,
  onSet
}: {
  label: string
  value: number
  last: number
  onSet: (bar: number) => void
}) {
  return (
    <div className={styles.handsRow} role="group" aria-label={label}>
      {/* The row is named by its group (aria-label), so the visible label is hidden from the reader: it is not said twice. */}
      <span className={styles.handsLabel} aria-hidden="true">
        {label}
      </span>
      <BarStepper value={value} last={last} onSet={onSet} previousLabel={`${label}: previous, bar ${value}`} nextLabel={`${label}: next, bar ${value}`} />
    </div>
  )
}

// "Loop: off" or "Loop: 5–8" in the header, next to the tempo and the hands. It opens a small panel over the
// falling notes (no row of its own: the notes need every pixel) with a switch, the first and last bar, and a button for
// the whole song. Escape, a click elsewhere, moving focus away, or the button again closes it.
// `belowId` is the element the panel opens under (the legend), so the panel never covers the controls above it.
function LoopMenu({
  loop,
  barCount,
  onChange,
  belowId,
  buttonRef
}: {
  loop: LoopSetting
  barCount: number
  onChange: (next: LoopSetting) => void
  belowId?: string
  /** The header button, so the screen can move focus to it (after the result card's button that loops the slip bars). */
  buttonRef?: RefObject<HTMLButtonElement | null>
}) {
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  const ownButton = useRef<HTMLButtonElement>(null)
  const button = buttonRef ?? ownButton

  const placement = usePanelPlacement(open, button, belowId)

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
        <div id="play-loop-panel" role="group" aria-label="Loop" tabIndex={-1} className={styles.handsPanel} style={placement}>
          <p className={styles.panelHint}>Plays these bars again and again. A bar is the music between two upright lines on the sheet.</p>
          {/* A fixed label: the tick alone shows the state. Changing a bar also turns the loop on, so a range set here plays. */}
          <label className={styles.loopSwitch}>
            <input
              type="checkbox"
              role="switch"
              checked={loop.on}
              onChange={(e) => onChange({ ...loop, on: e.target.checked })}
            />
            Loop these bars
          </label>
          <Stepper
            label="From bar"
            value={loop.fromBar}
            last={last}
            onSet={(fromBar) => onChange({ ...loop, on: true, fromBar, toBar: Math.max(loop.toBar, fromBar) })}
          />
          <Stepper
            label="To bar"
            value={loop.toBar}
            last={last}
            onSet={(toBar) => onChange({ ...loop, on: true, toBar, fromBar: Math.min(loop.fromBar, toBar) })}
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

export default memo(LoopMenu)
