// The two buttons that start picking a hand colour, and what was picked for each hand.
import type { RefObject } from 'react'
import type { Rgb } from '../../../shared/video'
import styles from './VideoCalibrate.module.css'

export type Hand = 'right' | 'left'

const rgbText = (rgb: Rgb): string => `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`
const HAND_WORD: Record<Hand, string> = { right: 'Right', left: 'Left' }
// The colour each hand has in the app (the hand tokens), said in words as well.
const APP_COLOUR: Record<Hand, string> = { right: 'blue', left: 'orange' }

interface Props {
  hands: { right?: Rgb; left?: Rgb }
  picking: Hand | null
  onStart: (hand: Hand) => void
  buttons: Record<Hand, RefObject<HTMLButtonElement | null>>
}

export default function HandColourPicker({ hands, picking, onStart, buttons }: Props) {
  return (
    <>
      <p className={styles.hint}>
        Press a button, then click a falling note of that hand. The hands need two different colours.
      </p>
      {(['right', 'left'] as const).map((hand) => {
        const colour = hands[hand]
        const word = HAND_WORD[hand]
        return (
          <div key={hand} className={styles.handRow}>
            <button
              type="button"
              ref={buttons[hand]}
              className={`button button-secondary ${styles.handButton} ${picking === hand ? styles.pressed : ''}`}
              aria-pressed={picking === hand}
              onClick={() => onStart(hand)}
            >
              Pick the {hand} hand colour
            </button>
            <div className={styles.swatch} data-hand={hand}>
              {colour ? (
                <>
                  <span className={styles.chip} style={{ background: rgbText(colour) }} />
                  <span>
                    {word} hand. In the app: {APP_COLOUR[hand]}
                  </span>
                </>
              ) : (
                <span>
                  {word} hand: not picked yet. In the app: {APP_COLOUR[hand]}
                </span>
              )}
            </div>
          </div>
        )
      })}
    </>
  )
}
