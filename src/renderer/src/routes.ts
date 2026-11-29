import { isScanId } from '../../shared/scans'
import { isLessonId } from '../../shared/lessons'
import { isSongId } from '../../shared/songs'

// The screens the app knows about. Anything else is 'not-found'.
export type Screen =
  | 'library'
  | 'sound'
  | 'latency'
  | 'play'
  | 'scan'
  | 'clean'
  | 'lines'
  | 'read'
  | 'review'
  | 'lessons'
  | 'lesson'
  | 'not-found'

// An empty hash, a lone '#' or '#/' is the start page (the library).
// '#/play' is the Play screen with the sample song; '#/play/<song id>' plays a song from the library.
export function screenFor(hash: string): Screen {
  if (hash === '' || hash === '#' || hash === '#/') return 'library'
  if (hash === '#/sound') return 'sound'
  if (hash === '#/latency') return 'latency'
  if (hash === '#/play') return 'play'
  if (hash === '#/scan') return 'scan'
  if (hash === '#/lessons') return 'lessons'
  if (lessonIdFor(hash) !== undefined) return 'lesson'
  if (songIdFor(hash) !== undefined) return 'play'
  if (scanIdFor(hash) !== undefined) {
    if (hash.endsWith('/clean')) return 'clean'
    if (hash.endsWith('/lines')) return 'lines'
    if (hash.endsWith('/read')) return 'read'
    return hash.endsWith('/review') ? 'review' : 'scan'
  }
  return 'not-found'
}

// The name shown in the window title for each screen.
const SCREEN_NAMES: Record<Screen, string> = {
  library: 'Your songs',
  sound: 'Sound',
  latency: 'Delay test',
  play: 'Play',
  scan: 'Scan sheet music',
  clean: 'Clean up pages',
  lines: 'Find the lines',
  read: 'Read the music',
  review: 'Check the notes',
  lessons: 'Beginner lessons',
  lesson: 'Lesson',
  'not-found': 'Screen not found'
}

// The text for document.title, e.g. "Sound · PianoLearner".
export function documentTitle(screen: Screen): string {
  return `${SCREEN_NAMES[screen]} · PianoLearner`
}

// The song id in '#/play/<song id>', or undefined for '#/play' and anything else.
export function songIdFor(hash: string): string | undefined {
  const prefix = '#/play/'
  if (!hash.startsWith(prefix)) return undefined
  const id = hash.slice(prefix.length)
  return isSongId(id) ? id : undefined
}

// The scan id in '#/scan/<scan id>', '/clean', '/lines', '/read' or '/review', or undefined for '#/scan' and anything else.
export function scanIdFor(hash: string): string | undefined {
  const match = /^#\/scan\/([^/]+)(\/clean|\/lines|\/read|\/review)?$/.exec(hash)
  return match !== null && isScanId(match[1]) ? match[1] : undefined
}

// The lesson id in '#/lessons/<lesson id>', or undefined for '#/lessons' and for an unknown id.
export function lessonIdFor(hash: string): string | undefined {
  const prefix = '#/lessons/'
  if (!hash.startsWith(prefix)) return undefined
  const id = hash.slice(prefix.length)
  return isLessonId(id) ? id : undefined
}
