import type { RefObject } from 'react'
import type { HandsSetting } from '../../../shared/hands'
import type { LoopSetting } from '../../../shared/loop'
import { faster, slower, TEMPO_STEPS } from '../../../shared/tempo'
import type { Finger, Measure, Note } from '../../../shared/song'
import FingersMenu from './FingersMenu'
import HandsMenu from './HandsMenu'
import LoopMenu from './LoopMenu'
import { isStepperKey, speedKeyTarget } from './stepperKeys'
import styles from './Play.module.css'

const AT_TOP = 'Speed is already at the top'
const AT_BOTTOM = 'Speed is already at the bottom'

// The Practice group: the speed with its step-up box, then the Hands, Loop and Fingers menus, side by side.
export default function PlayControls({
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
  loopButtonRef?: RefObject<HTMLButtonElement | null>
  /** The Hands button and the Speed minus button, so the screen can move focus to the one a next-step button changed. */
  handsButtonRef?: RefObject<HTMLButtonElement | null>
  speedButtonRef?: RefObject<HTMLButtonElement | null>
}) {
  const atBottom = tempo.percent <= TEMPO_STEPS[0]
  const noNotesFor = (['left', 'right'] as const).filter((hand) => !fingeredNotes.some((n) => n.hand === hand))
  const atTop = tempo.percent >= TEMPO_STEPS[TEMPO_STEPS.length - 1]
  return (
    <div role="group" aria-label="Practice" className={styles.practice}>
      <span className={styles.practiceLabel} data-practice-label aria-hidden="true">
        Practice
      </span>
      <div
        role="group"
        aria-label="Speed"
        className={styles.tempo}
        onKeyDown={(e) => {
          // The arrow keys, Home and End step the speed from its buttons (the box beside them keeps its own keys).
          if (!(e.target instanceof HTMLButtonElement) || !isStepperKey(e.key)) return
          e.preventDefault()
          const target = speedKeyTarget(e.key, tempo.percent)
          if (target !== undefined) onTempo(target)
        }}
      >
        <button
          type="button"
          ref={speedButtonRef}
          className={`button button-secondary ${styles.tempoStep}`}
          aria-label={`Slower, speed now ${tempo.percent}%`}
          aria-disabled={atBottom}
          title={atBottom ? AT_BOTTOM : undefined}
          aria-description={atBottom ? AT_BOTTOM : undefined}
          onClick={() => onTempo(slower(tempo.percent))}
        >
          −
        </button>
        <span className={styles.tempoValue}>
          Speed {tempo.percent}%
        </span>
        <button
          type="button"
          className={`button button-secondary ${styles.tempoStep}`}
          aria-label={`Faster, speed now ${tempo.percent}%`}
          aria-disabled={atTop}
          title={atTop ? AT_TOP : undefined}
          aria-description={atTop ? AT_TOP : undefined}
          onClick={() => onTempo(faster(tempo.percent))}
        >
          +
        </button>
        <label className={styles.stepUp} title="Clean run: 9 in 10 notes right and no wrong keys (in Play along, 7 in 10 on time too).">
          <input
            type="checkbox"
            checked={tempo.auto}
            onChange={(e) => onKeepTempo({ percent: tempo.percent, auto: e.target.checked })}
          />
          Speed up after 2 clean runs
        </label>
      </div>
      <HandsMenu buttonRef={handsButtonRef} hands={hands} onChange={onHands} belowId="play-legend" noNotesFor={noNotesFor} handHints={handHints} />
      <LoopMenu buttonRef={loopButtonRef} loop={loop} barCount={barCount} onChange={onLoop} belowId="play-legend" />
      <FingersMenu notes={fingeredNotes} measures={measures} onChange={onFinger} onResetBar={onResetBar} belowId="play-legend" handHints={handHints} />
    </div>
  )
}
