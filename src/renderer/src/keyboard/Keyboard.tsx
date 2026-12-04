import { memo, useId, type CSSProperties, type ReactNode } from 'react'
import styles from './Keyboard.module.css'
import type { Finger } from '../../../shared/song'
import { keyboardLayout, noteName, type KeyLayout } from './layout'
import { PITCH_CLASS_NAMES } from '../../../shared/noteName'
import { snapToWhite } from './range'
import { zoneText, type HandZones } from './zones'

// How a key is lit. 'pressed' is what Bar plays; 'right' and 'left' are for the song's hands (task 9).
// 'look' is a key a lesson only points at (nothing to play, no finger): a neutral double outline, no hand letter or colour.
export type KeyLit = 'pressed' | 'right' | 'left' | 'look'

// A short mark on a key after Bar plays it against the song: a check (right note) or a cross (wrong key).
export type KeyFeedback = 'hit' | 'wrong'

const WHITE_KEYS = 52

// The layout never changes, so it is worked out once.
const LAYOUT = keyboardLayout()
// White keys first, then black keys, so the black keys sit on top in the page order too.
const DRAW_ORDER = [...LAYOUT.filter((k) => !k.black), ...LAYOUT.filter((k) => k.black)]
// Every C gets a label. Middle C (MIDI 60) also gets a small word.
const BY_NOTE = new Map(LAYOUT.map((k) => [k.note, k] as const))
const C_LABELS = LAYOUT.filter((k) => !k.black && k.note % 12 === 0)

// What a drawn range needs: its keys, where its first white key starts, and how many white keys it has.
function viewOf(range: readonly [number, number] | undefined): { keys: KeyLayout[]; x0: number; whites: number } {
  if (!range) return { keys: DRAW_ORDER, x0: 0, whites: WHITE_KEYS }
  const [low, high] = snapToWhite(range[0], range[1])
  const keys = DRAW_ORDER.filter((k) => k.note >= low && k.note <= high)
  return { keys, x0: BY_NOTE.get(low)!.x, whites: keys.filter((k) => !k.black).length }
}

// Turns a position in white-key units into a percentage of the drawn board.
type Place = { left: (x: number) => string; width: (w: number) => string }

// One key. Memoised so a new batch of events only redraws keys whose state changed.
const KeyView = memo(function KeyView({ k, lit, feedback, finger, at }: { k: KeyLayout; lit: KeyLit | undefined; feedback: KeyFeedback | undefined; finger: Finger | undefined; at: Place }) {
  const state = lit ?? 'idle'
  const hand = lit === 'right' || lit === 'left' ? lit : undefined
  const classes = [styles.key, k.black ? styles.black : styles.white]
  return (
    <div
      className={classes.join(' ')}
      data-note={k.note}
      data-black={k.black}
      data-state={state}
      data-feedback={feedback}
      style={{ left: at.left(k.x), width: at.width(k.width) }}
    >
      {hand ? <span className={styles.bar} data-bar /> : null}
      {hand ? <span className={styles.letter}>{hand === 'right' ? 'R' : 'L'}{finger ?? ''}</span> : null}
      {lit === 'pressed' ? <span className={styles.dot} data-dot /> : null}
      {lit === 'look' && !k.black ? <span className={styles.lookName}>{PITCH_CLASS_NAMES[k.note % 12]}</span> : null}
      {lit === 'look' ? <span className={styles.lookDot} data-look-dot /> : null}
    </div>
  )
})

// A band over the top of the keys from the lowest to the highest key a hand plays. The right hand is the top row;
// the left hand is the second row when the right hand has a band too, so overlapping ranges never hide each other.
function ZoneBand({ hand, zones, at }: { hand: 'right' | 'left'; zones: HandZones; at: Place }) {
  const zone = zones[hand]
  const low = zone ? BY_NOTE.get(zone.low) : undefined
  const high = zone ? BY_NOTE.get(zone.high) : undefined
  if (!low || !high) return null
  const row = hand === 'left' && zones.right ? 1 : 0
  return (
    <div
      className={`${styles.zone} ${hand === 'right' ? styles.zoneRight : styles.zoneLeft} ${row === 1 ? styles.rowTwo : ''}`}
      data-zone={hand}
      data-row={row}
      aria-hidden="true"
      style={{ left: at.left(low.x), width: at.width(high.x + high.width - low.x) }}
    >
      <span className={styles.zoneLabel}>{hand === 'right' ? 'R' : 'L'}</span>
    </div>
  )
}

export default function Keyboard({
  lit,
  feedback,
  feedbackSeq,
  fingers,
  zones,
  range,
  align = 'center',
  overlay
}: {
  lit: ReadonlyMap<number, KeyLit>
  feedback?: ReadonlyMap<number, KeyFeedback>
  /** A number for each press. A new one makes the badge a new element, so its fade starts again. */
  feedbackSeq?: ReadonlyMap<number, number>
  /** The finger of each song-lit key. The key's letter shows it after the hand letter. */
  fingers?: ReadonlyMap<number, Finger>
  /** The range each hand plays in this song: a thin labelled band along the top of the keys. */
  zones?: HandZones
  /** Draw only the keys from the first to the last note (MIDI numbers, widened to white keys), at the full
   *  keyboard's key size. Without it all 88 keys are drawn. */
  range?: readonly [number, number]
  /** 'center' (default) centres the keyboard in its column. 'start' puts its left edge at the column's left edge,
   *  so it lines up with a staff above it. */
  align?: 'center' | 'start'
  /** Drawn over the keys, filling the board (the hands). It must ignore the pointer. */
  overlay?: ReactNode
}) {
  const { keys, x0, whites } = viewOf(range)
  const at: Place = {
    left: (x) => `${((x - x0) / whites) * 100}%`,
    width: (w) => `${(w / whites) * 100}%`
  }
  const inRange = (note: number): boolean => keys.some((k) => k.note === note)
  // The zones as one sentence for a screen reader. The keyboard is a picture, so it points at this sentence.
  const sentence = zones ? zoneText(zones) : ''
  const sentenceId = useId()
  return (
    <div className={align === 'start' ? `${styles.keyboard} ${styles.alignStart}` : styles.keyboard} style={range ? ({ '--white-keys': whites } as CSSProperties) : undefined}>
      <div className={styles.board} role="img" aria-label="Piano keyboard" aria-describedby={sentence ? sentenceId : undefined}>
        {keys.map((k) => (
          <KeyView key={k.note} k={k} at={at} lit={lit.get(k.note)} feedback={feedback?.get(k.note)} finger={fingers?.get(k.note)} />
        ))}
        {overlay}
        {zones ? (['right', 'left'] as const).map((hand) => <ZoneBand key={hand} hand={hand} zones={zones} at={at} />) : null}
        {feedback ? (
          <div className={styles.feedbackLayer} data-feedback-layer>
            {[...feedback].map(([note, mark]) => {
              const k = BY_NOTE.get(note)
              if (!k || !inRange(note)) return null
              return (
                <span
                  key={`${note}-${feedbackSeq?.get(note) ?? 0}`}
                  className={`${styles.feedback} ${k.black ? styles.onBlack : styles.onWhite}`}
                  data-mark={mark}
                  data-mark-note={note}
                  aria-hidden="true"
                  style={{ left: at.left(k.x + k.width / 2) }}
                >
                  {mark === 'hit' ? '✓' : '✗'}
                </span>
              )
            })}
          </div>
        ) : null}
      </div>
      {sentence ? (
        <p id={sentenceId} className={styles.visuallyHidden}>
          {sentence}
        </p>
      ) : null}
      <div className={styles.labels}>
        {C_LABELS.filter((k) => inRange(k.note)).map((k) => (
          <span key={k.note} className={styles.cLabel} style={{ left: at.left(k.x + 0.5) }}>
            {noteName(k.note)}
            {k.note === 60 ? <span className={styles.middle}>Middle C</span> : null}
          </span>
        ))}
      </div>
    </div>
  )
}
