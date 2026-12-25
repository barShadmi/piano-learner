import { isScanId } from '../../shared/scans'
import { isLessonId } from '../../shared/lessons'
import { isSongId } from '../../shared/songs'
import { isVideoId } from '../../shared/video'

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
  | 'sight-reading'
  | 'progress'
  | 'lesson'
  | 'video'
  | 'video-calibrate'
  | 'video-scan'
  | 'replay'
  | 'not-found'

// An empty hash, a lone '#' or '#/' is the start page (the library).
// '#/play' is the Play screen with the sample song; '#/play/<song id>' plays a song from the library.
export function screenFor(fullHash: string): Screen {
  const hash = withoutQuery(fullHash)
  if (hash === '' || hash === '#' || hash === '#/') return 'library'
  if (LIBRARY_FILTER_HASHES.includes(hash)) return 'library'
  if (hash === '#/sound') return 'sound'
  if (hash === '#/latency') return 'latency'
  if (hash === '#/play') return 'play'
  if (hash === '#/scan') return 'scan'
  if (hash === '#/lessons') return 'lessons'
  if (hash === '#/sight-reading') return 'sight-reading'
  if (hash === '#/progress') return 'progress'
  if (hash === '#/video') return 'video'
  if (hash === '#/replay' || /^#\/replay\/[^/]*$/.test(hash)) return 'replay'
  if (videoIdFor(hash) !== undefined) return hash.endsWith('/scan') ? 'video-scan' : 'video-calibrate'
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

/** Which songs the Library lists: all, or only those scanned, imported as MIDI or MusicXML, or read from a video. */
export type LibraryFilter = 'all' | 'scanned' | 'midi' | 'video'

const LIBRARY_FILTER_HASHES = ['#/library/scanned', '#/library/midi', '#/library/video']

// '#/library/scanned' gives 'scanned' and so on; the start page and anything else gives 'all'.
export function libraryFilterFor(hash: string): LibraryFilter {
  const match = /^#\/library\/(scanned|midi|video)$/.exec(hash)
  return match === null ? 'all' : (match[1] as LibraryFilter)
}

/** A sidebar row. */
export type ShellNav = 'all' | 'scanned' | 'midi' | 'video' | 'lessons' | 'sight-reading' | 'progress' | 'sound'

// The screens that sit in the shell (sidebar and toolbar), and the sidebar row each marks as current (null: none).
// Undefined means the screen has no sidebar: Play, Lesson and Replay keep the full width, and the Library draws its own shell.
// The scan and video steps and the not-found page sit in the shell without a row of their own.
export function shellNavFor(screen: Screen): ShellNav | null | undefined {
  switch (screen) {
    case 'lessons':
    case 'sight-reading':
    case 'progress':
    case 'sound':
      return screen
    case 'latency':
      return 'sound'
    case 'video':
    case 'scan':
    case 'clean':
    case 'lines':
    case 'read':
    case 'review':
    case 'video-calibrate':
    case 'video-scan':
    case 'not-found':
      return null
    default:
      return undefined
  }
}

// The name shown in the window title for each screen.
const SCREEN_NAMES: Record<Screen, string> = {
  library: 'Your Songs',
  sound: 'Sound & Delay',
  latency: 'Delay test',
  play: 'Play',
  scan: 'Scan sheet music',
  clean: 'Clean up pages',
  lines: 'Find the lines',
  read: 'Read the music',
  review: 'Check the notes',
  lessons: 'Beginner lessons',
  'sight-reading': 'Sight-reading',
  progress: 'Your progress',
  lesson: 'Lesson',
  video: 'Import video',
  'video-calibrate': 'Mark the keys',
  'video-scan': 'Read the video',
  replay: 'Replay',
  'not-found': 'Screen not found'
}

// The text for document.title, e.g. "Sound · PianoLearner".
export function documentTitle(screen: Screen): string {
  return `${SCREEN_NAMES[screen]} · PianoLearner`
}

// The hash without a '?query' part. Only the Play route uses a query (see playStartFor); every other hash is unchanged.
function withoutQuery(hash: string): string {
  const at = hash.indexOf('?')
  return at !== -1 && (hash.startsWith('#/play?') || hash.startsWith('#/play/') || hash.startsWith('#/replay/')) ? hash.slice(0, at) : hash
}

/** What a link to the Play screen asks for in its query: the hands to practise and the mode to start. Read once by Play. */
export interface PlayStart {
  hands?: 'right' | 'left' | 'both'
  mode?: 'learn'
}

// '#/play?hands=right&mode=learn' gives { hands: 'right', mode: 'learn' }. Unknown values are ignored; nothing valid gives undefined.
export function playStartFor(hash: string): PlayStart | undefined {
  if (withoutQuery(hash) === hash) return undefined
  const params = new URLSearchParams(hash.slice(hash.indexOf('?') + 1))
  const hands = params.get('hands')
  const start: PlayStart = {}
  if (hands === 'right' || hands === 'left' || hands === 'both') start.hands = hands
  if (params.get('mode') === 'learn') start.mode = 'learn'
  return start.hands === undefined && start.mode === undefined ? undefined : start
}

// The song id in '#/play/<song id>', or undefined for '#/play' and anything else.
export function songIdFor(fullHash: string): string | undefined {
  const hash = withoutQuery(fullHash)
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

// The video id in '#/video/<video id>' or '#/video/<video id>/scan', or undefined for '#/video' and anything else.
export function videoIdFor(hash: string): string | undefined {
  const match = /^#\/video\/([^/]+)(\/scan)?$/.exec(hash)
  return match !== null && isVideoId(match[1]) ? match[1] : undefined
}

// The run id in '#/replay/<run id>' (a whole number from 1), or undefined for anything else. The Replay screen says so in words.
export function replayIdFor(hash: string): number | undefined {
  const match = /^#\/replay\/([1-9][0-9]*)$/.exec(withoutQuery(hash))
  const id = match === null ? undefined : Number(match[1])
  return id !== undefined && Number.isSafeInteger(id) ? id : undefined
}

/** The screens a replay link may say it came from, so the Replay screen can go back there. Anything else is ignored. */
export type ReplayFrom = 'progress'

/** 'progress' for '#/replay/<run id>?from=progress'; undefined for any other (or no) `from`. */
export function replayFromFor(hash: string): ReplayFrom | undefined {
  if (!hash.startsWith('#/replay/') || withoutQuery(hash) === hash) return undefined
  return new URLSearchParams(hash.slice(hash.indexOf('?') + 1)).get('from') === 'progress' ? 'progress' : undefined
}
