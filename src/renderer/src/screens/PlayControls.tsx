import { memo, useEffect, useMemo, useRef, type ReactNode, type RefObject } from 'react'
import type { HandsSetting } from '../../../shared/hands'
import type { LoopSetting } from '../../../shared/loop'
import { faster, slower, TEMPO_STEPS } from '../../../shared/tempo'
import type { Finger, Measure, Note } from '../../../shared/song'
import { Icon } from '../icons'
import FingersMenu from './FingersMenu'
import HandsMenu from './HandsMenu'
import LoopMenu from './LoopMenu'
import { isStepperKey, speedKeyTarget } from './stepperKeys'
import styles from './Play.module.css'

const AT_TOP = 'Speed is already at the top'
const AT_BOTTOM = 'Speed is already at the bottom'

const SETTINGS_ID = 'play-settings-panel'
const MENUS_ID = 'play-settings-menus'
const STEP_UP_CAPTION_ID = 'play-step-up-caption'
// The panels of the three menus inside Settings: while one is open, Escape closes it first.
const MENU_PANELS = '#play-hands-panel, #play-loop-panel, #play-fingers-panel'

// The right end of the toolbar: the speed stepper, the layout choice and the Settings button. Settings opens a panel
// with the speed step-up box, Show hands (the children) and the Hands, Loop and Fingers menus. The panel stays in the page
// while closed (hidden), so the menus keep their state.
function PlayControls({
  tempo,
  onTempo,
  onKeepTempo,
  hands,
  onHands,
  loop,
  barCount,
  onLoop,
  fingeredNotes,
  measures,
  onFinger,
  onResetBar,
  handHints,
  settingsOpen,
  onSettingsOpen,
  layoutSwitch,
  children,
  loopButtonRef,
  handsButtonRef,
  speedButtonRef
}: {
  tempo: { percent: number; auto: boolean }
  onTempo: (percent: number) => void
  onKeepTempo: (next: { percent: number; auto: boolean }) => void
  hands: HandsSetting
  onHands: (next: HandsSetting) => void
  loop: LoopSetting
  barCount: number
  onLoop: (next: LoopSetting) => void
  fingeredNotes: readonly Note[]
  measures: readonly Measure[]
  onFinger: (noteId: string, finger: Finger) => void
  onResetBar: (noteIds: string[]) => void
  /** One line per hand, left first; empty or missing: none. */
  handHints?: readonly string[]
  /** Whether the Settings panel is open, and how to open or close it (Play opens it to move focus to a control inside). */
  settingsOpen: boolean
  onSettingsOpen: (open: boolean) => void
  /** The layout choice (Show), drawn between the speed and Settings. */
  layoutSwitch?: ReactNode
  /** More controls for the Settings panel (the Show hands switch), after the step-up box. */
  children?: ReactNode
  loopButtonRef?: RefObject<HTMLButtonElement | null>
  /** The Hands button and the Speed minus button, so the screen can move focus to the one a next-step button changed. */
  handsButtonRef?: RefObject<HTMLButtonElement | null>
  speedButtonRef?: RefObject<HTMLButtonElement | null>
}) {
  const atBottom = tempo.percent <= TEMPO_STEPS[0]
  // Worked out when the notes change, not on every render: the Hands menu gets the same list while nothing changed.
  const noNotesFor = useMemo(() => (['left', 'right'] as const).filter((hand) => !fingeredNotes.some((n) => n.hand === hand)), [fingeredNotes])
  const atTop = tempo.percent >= TEMPO_STEPS[TEMPO_STEPS.length - 1]
  const wrap = useRef<HTMLDivElement>(null)
  const settingsButton = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)

  // A press outside the Settings button and its panel closes the panel.
  useEffect(() => {
    if (!settingsOpen) return
    const outside = (e: PointerEvent): void => {
      if (!(e.target instanceof Element) || e.target.closest('[data-settings-opener]')) return
      if (wrap.current && !wrap.current.contains(e.target)) onSettingsOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [settingsOpen, onSettingsOpen])

  return (
    <div className={styles.tools}>
      <div
        role="group"
        aria-label="Speed"
        className={styles.tempo}
        onKeyDown={(e) => {
          // The arrow keys, Home and End step the speed from its buttons.
          if (!(e.target instanceof HTMLButtonElement) || !isStepperKey(e.key)) return
          e.preventDefault()
          const target = speedKeyTarget(e.key, tempo.percent)
          if (target !== undefined) onTempo(target)
        }}
      >
        {/* The group is named Speed for a reader; the word is also drawn, so the stepper says what it changes. */}
        <span aria-hidden="true" className={styles.tempoLabel}>
          Speed
        </span>
        <button
          type="button"
          ref={speedButtonRef}
          className={styles.tempoStep}
          aria-label={`Slower, speed now ${tempo.percent}%`}
          aria-disabled={atBottom}
          title={atBottom ? AT_BOTTOM : 'Slower'}
          aria-description={atBottom ? AT_BOTTOM : undefined}
          onClick={() => onTempo(slower(tempo.percent))}
        >
          <Icon name="minus" size={18} />
        </button>
        <span className={styles.tempoValue} data-speed-value="">
          {tempo.percent}%
        </span>
        <button
          type="button"
          className={styles.tempoStep}
          aria-label={`Faster, speed now ${tempo.percent}%`}
          aria-disabled={atTop}
          title={atTop ? AT_TOP : 'Faster'}
          aria-description={atTop ? AT_TOP : undefined}
          onClick={() => onTempo(faster(tempo.percent))}
        >
          <Icon name="plus" size={18} />
        </button>
      </div>
      {layoutSwitch}
      <div
        className={styles.settings}
        ref={wrap}
        onKeyDown={(e) => {
          // Tab on the last control of the panel leaves it: close it (the focus may have no next stop to report in onBlur).
          if (e.key === 'Tab' && !e.shiftKey && settingsOpen) {
            const stops = [...(panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), a[href]') ?? [])]
            if (stops.length > 0 && e.target === stops[stops.length - 1]) onSettingsOpen(false)
            return
          }
          if (e.key !== 'Escape' || !settingsOpen) return
          // An open menu panel takes the first Escape; the next one closes Settings.
          if (wrap.current?.querySelector(MENU_PANELS)) return
          onSettingsOpen(false)
          settingsButton.current?.focus()
        }}
        onBlur={(e) => {
          // Tab moved the focus out of Settings: close it, so it never sits over a control.
          if (settingsOpen && e.relatedTarget instanceof Node && !wrap.current?.contains(e.relatedTarget)) onSettingsOpen(false)
        }}
      >
        <button
          type="button"
          ref={settingsButton}
          className={settingsOpen ? `${styles.settingsButton} ${styles.iconButtonOn}` : styles.settingsButton}
          data-settings-opener=""
          aria-expanded={settingsOpen}
          aria-controls={SETTINGS_ID}
          onClick={() => onSettingsOpen(!settingsOpen)}
        >
          <Icon name="settings" size={20} />
          Settings
        </button>
        <div id={SETTINGS_ID} ref={panel} role="group" aria-label="Settings" hidden={!settingsOpen} className={styles.settingsPanel}>
          <div className={styles.settingRow}>
            <label className={styles.stepUp}>
              <input
                type="checkbox"
                checked={tempo.auto}
                aria-describedby={STEP_UP_CAPTION_ID}
                onChange={(e) => onKeepTempo({ percent: tempo.percent, auto: e.target.checked })}
              />
              Speed up after 2 clean runs
            </label>
            {/* The same rule as the score: roundWasClean in shared/tempo (90% of notes right, no wrong keys, and for Play along 70% on time). */}
            <p className={styles.settingCaption} id={STEP_UP_CAPTION_ID}>
              Clean run: 90% of notes right and no wrong keys (Play along: 70% on time too).
            </p>
          </div>
          {children}
          <div id={MENUS_ID} className={styles.settingsMenus}>
            <HandsMenu buttonRef={handsButtonRef} hands={hands} onChange={onHands} noNotesFor={noNotesFor} handHints={handHints} />
            <LoopMenu buttonRef={loopButtonRef} loop={loop} barCount={barCount} onChange={onLoop} />
            <FingersMenu notes={fingeredNotes} measures={measures} onChange={onFinger} onResetBar={onResetBar} handHints={handHints} />
          </div>
        </div>
      </div>
    </div>
  )
}

export default memo(PlayControls)
