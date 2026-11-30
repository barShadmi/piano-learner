import { memo, useId } from 'react'
import styles from './Keyboard.module.css'
import type { Finger } from '../../../shared/song'
import { keyboardLayout, noteName, type KeyLayout } from './layout'
import { zoneText, type HandZones } from './zones'

// How a key is lit. 'pressed' is what Bar plays; 'right' and 'left' are for the song's hands (task 9).
export type KeyLit = 'pressed' | 'right' | 'left'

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

const percent = (value: number) => `${(value / WHITE_KEYS) * 100}%`

// One key. Memoised so a new batch of events only redraws keys whose state changed.
const KeyView = memo(function KeyView({ k, lit, feedback, finger }: { k: KeyLayout; lit: KeyLit | undefined; feedback: KeyFeedback | undefined; finger: Finger | undefined }) {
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
      style={{ left: percent(k.x), width: percent(k.width) }}
    >
      {hand ? <span className={styles.bar} data-bar /> : null}
      {hand ? <span className={styles.letter}>{hand === 'right' ? 'R' : 'L'}{finger ?? ''}</span> : null}
      {lit === 'pressed' ? <span className={styles.dot} data-dot /> : null}
    </div>
  )
})

// A band over the top of the keys from the lowest to the highest key a hand plays. The right hand is the top row;
// the left hand is the second row when the right hand has a band too, so overlapping ranges never hide each other.
function ZoneBand({ hand, zones }: { hand: 'right' | 'left'; zones: HandZones }) {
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
      style={{ left: percent(low.x), width: percent(high.x + high.width - low.x) }}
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
  zones
}: {
  lit: ReadonlyMap<number, KeyLit>
  feedback?: ReadonlyMap<number, KeyFeedback>
  /** A number for each press. A new one makes the badge a new element, so its fade starts again. */
  feedbackSeq?: ReadonlyMap<number, number>
  /** The finger of each song-lit key. The key's letter shows it after the hand letter. */
  fingers?: ReadonlyMap<number, Finger>
  /** The range each hand plays in this song: a thin labelled band along the top of the keys. */
  zones?: HandZones
}) {
  // The zones as one sentence for a screen reader. The keyboard is a picture, so it points at this sentence.
  const sentence = zones ? zoneText(zones) : ''
  const sentenceId = useId()
  return (
    <div className={styles.keyboard}>
      <div className={styles.board} role="img" aria-label="Piano keyboard" aria-describedby={sentence ? sentenceId : undefined}>
        {DRAW_ORDER.map((k) => (
          <KeyView key={k.note} k={k} lit={lit.get(k.note)} feedback={feedback?.get(k.note)} finger={fingers?.get(k.note)} />
        ))}
        {zones ? (['right', 'left'] as const).map((hand) => <ZoneBand key={hand} hand={hand} zones={zones} />) : null}
        {feedback ? (
          <div className={styles.feedbackLayer} data-feedback-layer>
            {[...feedback].map(([note, mark]) => {
              const k = BY_NOTE.get(note)
              if (!k) return null
              return (
                <span
                  key={`${note}-${feedbackSeq?.get(note) ?? 0}`}
                  className={`${styles.feedback} ${k.black ? styles.onBlack : styles.onWhite}`}
                  data-mark={mark}
                  data-mark-note={note}
                  aria-hidden="true"
                  style={{ left: percent(k.x + k.width / 2) }}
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
        {C_LABELS.map((k) => (
          <span key={k.note} className={styles.cLabel} style={{ left: percent(k.x + 0.5) }}>
            {noteName(k.note)}
            {k.note === 60 ? <span className={styles.middle}>Middle C</span> : null}
          </span>
        ))}
      </div>
    </div>
  )
}
