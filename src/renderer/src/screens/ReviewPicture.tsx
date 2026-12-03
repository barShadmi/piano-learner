// The left column of the review: the picture of the line (the sheet, or the video) and the staff of what was read.
import { useRef } from 'react'
import type { Draft, LineSpan } from '../../../shared/review'
import type { Calibration } from '../../../shared/video'
import LineStaff from './LineStaff'
import styles from './Review.module.css'
import { NO_PICTURE } from './reviewHelpers'
import type { VideoPicture } from './useReviewPictures'
import { cLabels } from './videoCalibration'

interface Props {
  draft: Draft
  lineIndex: number
  span: LineSpan | undefined
  isVideo: boolean
  picture: string | null | undefined
  videoPicture: VideoPicture | null | undefined
  /** Where the keyboard is in the video, to name the keys on the picture. */
  calibration: Calibration | undefined
  /** How many beats the picture is moved from the start of the line (a video song). */
  shift: number
  onShift: (change: -1 | 0 | 1) => void
  /** What the buttons said about the move (shown right under them). */
  said: string
  selectedId: string | undefined
  soundingStart: number | undefined
  /** Pitches to write as flats on the staff, as in the list of notes. */
  flatPitches?: readonly number[]
}

const beatsWords = (n: number): string => `${n} ${n === 1 ? 'beat' : 'beats'}`

// The letter and number of every C key, placed on the picture in percents of its width and height.
function keyLabels(picture: VideoPicture, calibration: Calibration): Array<{ text: string; left: number; top: number }> {
  const { keyboard, firstPitch, lastPitch } = calibration
  const { scale, width, height } = picture
  const box = { left: keyboard.left * scale, right: keyboard.right * scale, top: keyboard.top * scale, bottom: keyboard.bottom * scale }
  const top = ((box.top + (box.bottom - box.top) * 0.75) / height) * 100
  return cLabels(box, firstPitch, lastPitch).map((label) => ({ text: label.text, left: (label.x / width) * 100, top }))
}

export default function ReviewPicture({
  draft,
  lineIndex,
  span,
  isVideo,
  picture,
  videoPicture,
  calibration,
  shift,
  onShift,
  said,
  selectedId,
  soundingStart,
  flatPitches
}: Props) {
  const earlier = useRef<HTMLButtonElement>(null)
  const labels = videoPicture && calibration ? keyLabels(videoPicture, calibration) : []
  const where = shift === 0 ? 'at the start of this line' : `${beatsWords(Math.abs(shift))} ${shift < 0 ? 'earlier' : 'later'} than the start of this line`
  return (
    <>
      {isVideo ? null : (
        <h2 className={styles.heading}>{span ? `Your sheet: page ${span.page}, line ${span.line}` : 'Your sheet'}</h2>
      )}
      {isVideo && videoPicture ? (
        <>
          <div className={styles.pictureFrame}>
            <img className={styles.picture} src={videoPicture.url} alt={videoPicture.words} loading="lazy" />
            {labels.map((label) => (
              <span
                key={label.text}
                className={styles.keyLabel}
                data-key-label=""
                aria-hidden="true"
                style={{ left: `${label.left}%`, top: `${label.top}%` }}
              >
                {label.text}
              </span>
            ))}
          </div>
          <p className={styles.note}>
            This is the video {where}. Compare it with the notes marked ?.
            {labels.length > 0 ? ' The letters on the picture name the C keys.' : ''}
          </p>
        </>
      ) : isVideo ? (
        <p className={styles.note}>
          {videoPicture === null
            ? 'There is no picture here. The app keeps only the pictures you looked at before, not the whole video.'
            : 'Opening the picture…'}
        </p>
      ) : picture ? (
        <img className={styles.picture} src={picture} alt={span ? `Line ${span.line} of page ${span.page}` : 'Line'} />
      ) : (
        <p className={styles.note}>{picture === null ? NO_PICTURE : 'Opening the picture…'}</p>
      )}
      {isVideo ? (
        <div className={styles.controls} role="group" aria-label="Move the picture in time">
          <button type="button" className="button button-secondary" ref={earlier} onClick={() => onShift(-1)}>
            Picture a bit earlier
          </button>
          <button type="button" className="button button-secondary" onClick={() => onShift(1)}>
            Picture a bit later
          </button>
          {shift !== 0 ? (
            <button
              type="button"
              className="button button-secondary"
              onClick={() => {
                onShift(0)
                // This button goes away, so focus moves to the one next to it.
                earlier.current?.focus()
              }}
            >
              Back to the start of the line
            </button>
          ) : null}
        </div>
      ) : null}
      {isVideo ? (
        <p className={styles.pictureSaid} role="status">
          {said}
        </p>
      ) : null}
      <h2 className={styles.heading}>{isVideo ? 'The notes the app read from the video' : 'What Claude Code read'}</h2>
      <LineStaff draft={draft} lineIndex={lineIndex} selectedId={selectedId} soundingStart={soundingStart} flatPitches={flatPitches} />
    </>
  )
}
