import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { HandChoice, HandsSetting, OtherHand } from '../../../shared/hands'
import styles from './Play.module.css'

const HAND_OPTIONS: ReadonlyArray<readonly [HandChoice, string]> = [
  ['both', 'Both hands'],
  ['right', 'Right hand'],
  ['left', 'Left hand']
]
const HAND_SHORT: Record<HandChoice, string> = { both: 'Both', right: 'Right', left: 'Left' }
const OTHER_OPTIONS: ReadonlyArray<readonly [OtherHand, string]> = [
  ['hear', 'Hear it'],
  ['mute', 'Mute it']
]

// A short row of choices where one is on: a radio group with 44 px choices, arrow keys and a focus ring.
// The chosen one has a thick border and a dot, so colour is not the only sign.
function Segmented<T extends string>({
  labelledBy,
  name,
  value,
  options,
  onChange
}: {
  labelledBy: string
  name: string
  value: T
  options: ReadonlyArray<readonly [T, string]>
  onChange: (value: T) => void
}) {
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} className={styles.viewSwitch}>
      {options.map(([option, text]) => (
        <label key={option} className={styles.viewOption}>
          <input
            type="radio"
            name={name}
            value={option}
            checked={value === option}
            onChange={() => onChange(option)}
            className={styles.viewInput}
          />
          <span className={styles.viewLabel}>{text}</span>
        </label>
      ))}
    </div>
  )
}

// "Hands: Right" in the header, next to the tempo. It opens a small panel over the falling notes (no row of its
// own: the notes need every pixel) with the two choices: which hand Bar practises, and whether the other hand is
// heard in Listen. Escape, a click elsewhere, moving focus away, or the button again closes it.
// `belowId` is the element the panel opens under (the legend), so the panel never covers the controls above it.
export default function HandsMenu({
  hands,
  onChange,
  belowId
}: {
  hands: HandsSetting
  onChange: (next: HandsSetting) => void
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

  return (
    <div
      className={styles.handsMenu}
      ref={wrap}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          setOpen(false)
          button.current?.focus()
        }
      }}
      onBlur={(e) => {
        // Focus moved out of the menu (Tab past the last choice): close it, so it never sits over a control.
        if (open && !(e.relatedTarget instanceof Node && wrap.current?.contains(e.relatedTarget))) setOpen(false)
      }}
    >
      <button
        type="button"
        ref={button}
        className={`button button-secondary ${styles.handsButton}`}
        aria-expanded={open}
        aria-controls={open ? 'play-hands-panel' : undefined}
        onClick={() => setOpen((now) => !now)}
      >
        Hands: {HAND_SHORT[hands.choice]}
        <span aria-hidden="true" className={styles.caret}>
          {open ? '▴' : '▾'}
        </span>
      </button>
      {open ? (
        <div id="play-hands-panel" role="group" aria-label="Hands" tabIndex={-1} className={styles.handsPanel} style={{ top }}>
          <div className={styles.handsRow}>
            <span className={styles.handsLabel} id="play-hands-label">
              Practice
            </span>
            <Segmented
              labelledBy="play-hands-label"
              name="play-hands"
              value={hands.choice}
              options={HAND_OPTIONS}
              onChange={(choice) => onChange({ ...hands, choice })}
            />
          </div>
          {hands.choice !== 'both' ? (
            <div className={styles.handsRow}>
              <span className={styles.handsLabel} id="play-other-label">
                Other hand in Listen
              </span>
              <Segmented
                labelledBy="play-other-label"
                name="play-other-hand"
                value={hands.other}
                options={OTHER_OPTIONS}
                onChange={(other) => onChange({ ...hands, other })}
              />
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
