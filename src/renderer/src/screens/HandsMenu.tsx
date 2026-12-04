import { memo, useEffect, useRef, useState, type RefObject } from 'react'
import type { Hand } from '../../../shared/song'
import type { HandChoice, HandsSetting, OtherHand } from '../../../shared/hands'
import styles from './Play.module.css'
import { usePanelPlacement } from './usePanelPlacement'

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
  onChange,
  disabledOptions,
  describedBy
}: {
  labelledBy: string
  name: string
  value: T
  options: ReadonlyArray<readonly [T, string]>
  onChange: (value: T) => void
  /** Choices that cannot be picked, with the reason shown as the title. */
  disabledOptions?: ReadonlyMap<T, string>
  /** The id of the text that explains the choices (why one cannot be picked). */
  describedBy?: string
}) {
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} aria-describedby={describedBy} className={styles.viewSwitch}>
      {options.map(([option, text]) => (
        <label key={option} className={styles.viewOption} title={disabledOptions?.get(option)}>
          <input
            type="radio"
            name={name}
            value={option}
            checked={value === option}
            disabled={disabledOptions?.has(option)}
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
function HandsMenu({
  hands,
  onChange,
  belowId,
  noNotesFor,
  handHints,
  buttonRef
}: {
  hands: HandsSetting
  onChange: (next: HandsSetting) => void
  belowId?: string
  /** Hands the song has no notes for. Such a hand cannot be picked (unless it is the one already chosen). */
  noNotesFor?: readonly Hand[]
  /** One line per hand, left first; empty or missing: none. Shown in the panel, which is drawn over the notes and takes no room. */
  handHints?: readonly string[]
  /** The header button, so the screen can move focus to it (after a next-step button changed the hand). */
  buttonRef?: RefObject<HTMLButtonElement | null>
}) {
  const disabledOptions = new Map<HandChoice, string>()
  for (const hand of noNotesFor ?? []) {
    if (hands.choice !== hand) disabledOptions.set(hand, `This song has no ${hand}-hand notes`)
  }
  const missing = (noNotesFor ?? []).filter((hand) => hands.choice !== hand)
  const reason = missing.length === 0 ? undefined : `This song has no ${missing.join(' or ')}-hand notes.`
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
        <div id="play-hands-panel" role="group" aria-label="Hands" tabIndex={-1} className={styles.handsPanel} style={placement}>
          <div className={styles.handsRow}>
            <span className={styles.handsLabel} id="play-hands-label">
              Which hand
            </span>
            <Segmented
              labelledBy="play-hands-label"
              name="play-hands"
              value={hands.choice}
              options={HAND_OPTIONS}
              disabledOptions={disabledOptions}
              describedBy={reason === undefined ? undefined : 'play-hands-reason'}
              onChange={(choice) => onChange({ ...hands, choice })}
            />
          </div>
          {reason !== undefined ? (
            <p className={styles.panelHint} id="play-hands-reason">
              {reason}
            </p>
          ) : null}
          {handHints?.map((line) => (
            <p key={line} className={styles.panelHint}>
              {line}
            </p>
          ))}
          {hands.choice !== 'both' ? (
            <>
              <div className={styles.handsRow}>
                <span className={styles.handsLabel} id="play-other-label">
                  Other hand
                </span>
                <Segmented
                  labelledBy="play-other-label"
                  name="play-other-hand"
                  value={hands.other}
                  options={OTHER_OPTIONS}
                  describedBy="play-other-hint"
                  onChange={(other) => onChange({ ...hands, other })}
                />
              </div>
              <p className={styles.panelHint} id="play-other-hint">
                Hear it: the app plays the other hand&apos;s notes while you practise.
              </p>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

export default memo(HandsMenu)
