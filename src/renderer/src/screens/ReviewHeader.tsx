import { ScreenTitle, ScreenTools } from '../ShellSlots'
import BackLink from './BackLink'
import FlowSteps from './FlowSteps'

// The title of the screen (in the shell toolbar) with the way back, and the step chips. Every state of the screen
// (loading, empty, ready) shows the same ones.
interface Props {
  back: { to: string; label: string }
  isVideo: boolean
  empty?: boolean
  /** Given, the ink "Save to your songs" button is also at the top right, beside the way back. */
  onSave?: () => void
  saving?: boolean
}

export default function ReviewHeader({ back, isVideo, empty, onSave, saving }: Props) {
  return (
    <>
      <ScreenTitle id="review-title">Check the notes</ScreenTitle>
      <ScreenTools>
        <BackLink to={back.to}>{back.label}</BackLink>
        {onSave ? (
          <button type="button" className="button" aria-disabled={saving} onClick={onSave}>
            Save to your songs
          </button>
        ) : null}
      </ScreenTools>
      {isVideo ? <FlowSteps flow="video" current="review" empty={empty} /> : <FlowSteps flow="scan" current="review" empty={empty} />}
    </>
  )
}
