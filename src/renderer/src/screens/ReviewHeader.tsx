import { ScreenTitle, ScreenTools } from '../ShellSlots'
import BackLink from './BackLink'
import FlowSteps from './FlowSteps'

// The title of the screen (in the shell toolbar) with the way back, and the step chips. Every state of the screen
// (loading, empty, ready) shows the same ones.
export default function ReviewHeader({ back, isVideo }: { back: { to: string; label: string }; isVideo: boolean }) {
  return (
    <>
      <ScreenTitle id="review-title">Check the notes</ScreenTitle>
      <ScreenTools>
        <BackLink to={back.to}>{back.label}</BackLink>
      </ScreenTools>
      <FlowSteps flow={isVideo ? 'video' : 'scan'} current="review" />
    </>
  )
}
