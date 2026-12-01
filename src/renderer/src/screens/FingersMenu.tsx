import { Fragment, memo, useEffect, useMemo, useRef, useState } from 'react'
import { noteName, spokenNoteName } from '../../../shared/noteName'
import type { Finger, Measure, Note } from '../../../shared/song'
import { stepperKeyTarget } from './playState'
import styles from './Play.module.css'
import { usePanelPlacement } from './usePanelPlacement'

const FINGERS: readonly Finger[] = [1, 2, 3, 4, 5]
const FINGER_WORDS: Record<Finger, string> = { 1: 'thumb', 2: 'index', 3: 'middle', 4: 'ring', 5: 'little' }
const HANDS = ['right', 'left'] as const
const SAME_TIME = 1e-6

// The notes that start inside one bar, in time order. At the same start the right hand comes first.
function notesOfBar(notes: readonly Note[], measures: readonly Measure[], bar: number): Note[] {
  const starts = measures.map((m) => m.start).sort((a, b) => a - b)
  const from = starts[bar - 1] ?? 0
  const to = starts[bar] ?? Infinity
  return notes
    .filter((n) => n.start >= from - SAME_TIME && n.start < to - SAME_TIME)
    .sort(
      (a, b) =>
        a.start - b.start ||
        (a.hand === b.hand ? 0 : a.hand === 'right' ? -1 : 1) ||
        a.pitch - b.pitch ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
    )
}

// Ids of the notes that share a finger with another note of the same hand that starts at the same time.
function sameFingerTwice(list: readonly Note[]): Set<string> {
  const flagged = new Set<string>()
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i]
      const b = list[j]
      if (a.hand === b.hand && Math.abs(a.start - b.start) < SAME_TIME && a.finger !== undefined && a.finger === b.finger) {
        flagged.add(a.id)
        flagged.add(b.id)
      }
    }
  }
  return flagged
}

// "Fingers" in the header, next to Hands and Loop. It opens a small panel over the falling notes with a bar chooser and
// the notes of that bar, each with a finger choice. Escape, a click elsewhere, moving focus away, or the button again
// closes it. `belowId` is the element the panel opens under (the legend), so the panel never covers the controls above it.
function FingersMenu({
  notes,
  measures,
  onChange,
  onResetBar,
  belowId,
  handHint
}: {
  notes: readonly Note[]
  measures: readonly Measure[]
  onChange: (noteId: string, finger: Finger) => void
  onResetBar: (noteIds: string[]) => void
  belowId?: string
  /** A line about how the hand moves (empty or missing: none). */
  handHint?: string
}) {
  const [open, setOpen] = useState(false)
  const [bar, setBar] = useState(1)
  const wrap = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)

  const placement = usePanelPlacement(open, button, belowId, true)

  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent): void => {
      if (wrap.current && e.target instanceof Node && !wrap.current.contains(e.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])

  const last = Math.max(1, measures.length)
  const shownBar = Math.min(Math.max(1, bar), last)
  const inBar = useMemo(() => notesOfBar(notes, measures, shownBar), [notes, measures, shownBar])
  const twice = useMemo(() => sameFingerTwice(inBar), [inBar])

  return (
    <div
      className={styles.fingersMenu}
      ref={wrap}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          setOpen(false)
          button.current?.focus()
        }
      }}
      onBlur={(e) => {
        // Focus moved out of the menu (Tab past the last control): close it, so it never sits over a control.
        if (open && !(e.relatedTarget instanceof Node && wrap.current?.contains(e.relatedTarget))) setOpen(false)
      }}
    >
      <button
        type="button"
        ref={button}
        className={`button button-secondary ${styles.handsButton}`}
        aria-expanded={open}
        aria-controls={open ? 'play-fingers-panel' : undefined}
        onClick={() => setOpen((now) => !now)}
      >
        Fingers
        <span aria-hidden="true" className={styles.caret}>
          {open ? '▴' : '▾'}
        </span>
      </button>
      {open ? (
        <div id="play-fingers-panel" role="group" aria-label="Fingers" tabIndex={-1} className={styles.handsPanel} style={placement}>
          <p className={styles.panelHint}>Pick a finger for any note. The falling notes and the keyboard show your choice.</p>
          {handHint ? <p className={styles.panelHint}>{handHint}</p> : null}
          <div
            className={styles.loopStepper}
            onKeyDown={(e) => {
              const target = stepperKeyTarget(e.key, shownBar, last)
              if (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End') e.preventDefault()
              if (target !== undefined) setBar(target)
            }}
          >
            <button
              type="button"
              className={`button button-secondary ${styles.loopStep}`}
              aria-label={`Previous bar, bar ${shownBar}`}
              aria-disabled={shownBar <= 1}
              onClick={() => shownBar > 1 && setBar(shownBar - 1)}
            >
              −
            </button>
            <span className={styles.loopValue}>
              Bar {shownBar}
            </span>
            <button
              type="button"
              className={`button button-secondary ${styles.loopStep}`}
              aria-label={`Next bar, bar ${shownBar}`}
              aria-disabled={shownBar >= last}
              onClick={() => shownBar < last && setBar(shownBar + 1)}
            >
              +
            </button>
          </div>
          <ul className={styles.fingersList}>
            {inBar.length === 0 ? <li className={styles.fingersNote}>No notes in this bar.</li> : null}
            {HANDS.map((handName) => {
              const group = inBar.filter((n) => n.hand === handName)
              if (group.length === 0) return null
              const hand = handName === 'right' ? 'Right hand' : 'Left hand'
              return (
                <Fragment key={handName}>
                  <li className={styles.fingersHeading} data-heading>
                    {hand}
                  </li>
                  {group.map((n, index) => {
                    // The notes of each hand are counted from 1, so a row reads "Note 2: A3" under its hand's heading.
                    const pitch = noteName(n.pitch)
                    return (
                      <li key={n.id} className={styles.fingersRow} data-row>
                        <span className={styles.fingersName}>
                          <span data-place>{`Note ${index + 1}: ${pitch}`}</span>
                        </span>
                        <select
                          className={styles.fingersSelect}
                          aria-label={`${hand}, bar ${shownBar}, note ${index + 1}, ${spokenNoteName(n.pitch)}, finger`}
                          value={n.finger ?? ''}
                          onChange={(e) => onChange(n.id, Number(e.target.value) as Finger)}
                        >
                          {n.finger === undefined ? (
                            <option value="" disabled>
                              No finger
                            </option>
                          ) : null}
                          {FINGERS.map((f) => (
                            <option key={f} value={f}>
                              {f} {FINGER_WORDS[f]}
                              {f === n.finger && n.fingerSource === 'printed' ? ' (from the music)' : ''}
                            </option>
                          ))}
                        </select>
                        {twice.has(n.id) ? <span className={styles.fingersWarn}>Same finger twice</span> : null}
                      </li>
                    )
                  })}
                </Fragment>
              )
            })}
          </ul>
          <button
            type="button"
            className={`button button-secondary ${styles.loopWhole}`}
            onClick={() => onResetBar(inBar.map((n) => n.id))}
          >
            {"Reset this bar's fingers"}
          </button>
        </div>
      ) : null}
    </div>
  )
}

export default memo(FingersMenu)
