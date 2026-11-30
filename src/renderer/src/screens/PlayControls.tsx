import type { HandsSetting } from '../../../shared/hands'
import type { LoopSetting } from '../../../shared/loop'
import { faster, slower, TEMPO_STEPS } from '../../../shared/tempo'
import type { Finger, Measure, Note } from '../../../shared/song'
import FingersMenu from './FingersMenu'
import HandsMenu from './HandsMenu'
import LoopMenu from './LoopMenu'
import styles from './Play.module.css'

// The song's own controls in the header row: the tempo with its step-up box, then the Hands, Loop and Fingers menus.
// The tempo sits here because this row is already 44 px high: it costs the falling notes nothing.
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
  onResetBar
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
}) {
  return (
    <>
      <div role="group" aria-label="Tempo" className={styles.tempo}>
        <button
          type="button"
          className={`button button-secondary ${styles.tempoStep}`}
          aria-label="Slower"
          aria-disabled={tempo.percent <= TEMPO_STEPS[0]}
          onClick={() => onTempo(slower(tempo.percent))}
        >
          −
        </button>
        <span className={styles.tempoValue} role="status">
          Tempo {tempo.percent}%
        </span>
        <button
          type="button"
          className={`button button-secondary ${styles.tempoStep}`}
          aria-label="Faster"
          aria-disabled={tempo.percent >= TEMPO_STEPS[TEMPO_STEPS.length - 1]}
          onClick={() => onTempo(faster(tempo.percent))}
        >
          +
        </button>
        <label className={styles.stepUp}>
          <input
            type="checkbox"
            checked={tempo.auto}
            onChange={(e) => onKeepTempo({ percent: tempo.percent, auto: e.target.checked })}
          />
          Step up when it goes well
        </label>
      </div>
      <HandsMenu hands={hands} onChange={onHands} belowId="play-legend" />
      <LoopMenu loop={loop} barCount={barCount} onChange={onLoop} belowId="play-legend" />
      <FingersMenu notes={fingeredNotes} measures={measures} onChange={onFinger} onResetBar={onResetBar} belowId="play-legend" />
    </>
  )
}
