import { useEffect, useState } from 'react'
import Clean from './screens/Clean'
import Latency from './screens/Latency'
import Lesson from './screens/Lesson'
import Lessons from './screens/Lessons'
import Library from './screens/Library'
import Lines from './screens/Lines'
import NotFound from './screens/NotFound'
import Play from './screens/Play'
import Progress from './screens/Progress'
import Read from './screens/Read'
import Replay from './screens/Replay'
import Review from './screens/Review'
import Scan from './screens/Scan'
import Sound from './screens/Sound'
import Video from './screens/Video'
import VideoCalibrate from './screens/VideoCalibrate'
import VideoScan from './screens/VideoScan'
import { documentTitle, lessonIdFor, playStartFor, replayIdFor, scanIdFor, screenFor, songIdFor, videoIdFor } from './routes'

export default function App() {
  const [hash, setHash] = useState(window.location.hash)

  useEffect(() => {
    const onHashChange = () => setHash(window.location.hash)
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  const screen = screenFor(hash)

  // On every route change (including the first load): set the window title and move focus
  // to the screen's h1 so a screen reader announces the new screen. If focus is already inside
  // this screen, leave it where it is.
  useEffect(() => {
    document.title = documentTitle(screen)
    const heading = document.querySelector<HTMLHeadingElement>('main h1')
    if (!heading) return
    const active = document.activeElement
    if (active && heading.closest('main')?.contains(active)) return
    heading.tabIndex = -1
    // The h1 is a focus target only, not a control: no outline on it.
    heading.style.outline = 'none'
    heading.focus({ preventScroll: true })
  }, [hash, screen])

  if (screen === 'library') return <Library />
  if (screen === 'sound') return <Sound />
  if (screen === 'latency') return <Latency />
  if (screen === 'play') return <Play key={songIdFor(hash) ?? 'sample'} songId={songIdFor(hash)} start={playStartFor(hash)} />
  if (screen === 'scan') return <Scan key={scanIdFor(hash) ?? 'new'} scanId={scanIdFor(hash)} />
  if (screen === 'clean') return <Clean scanId={scanIdFor(hash) as string} />
  if (screen === 'lines') return <Lines scanId={scanIdFor(hash) as string} />
  if (screen === 'read') return <Read scanId={scanIdFor(hash) as string} />
  if (screen === 'review') return <Review key={scanIdFor(hash)} scanId={scanIdFor(hash) as string} />
  if (screen === 'lessons') return <Lessons />
  if (screen === 'progress') return <Progress />
  if (screen === 'lesson') return <Lesson key={lessonIdFor(hash)} lessonId={lessonIdFor(hash) as string} />
  if (screen === 'video') return <Video />
  if (screen === 'video-calibrate') return <VideoCalibrate key={videoIdFor(hash)} videoId={videoIdFor(hash) as string} />
  if (screen === 'video-scan') return <VideoScan key={videoIdFor(hash)} videoId={videoIdFor(hash) as string} />
  if (screen === 'replay') return <Replay key={hash} runId={replayIdFor(hash)} />
  return <NotFound />
}
