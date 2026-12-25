import { describe, expect, it } from 'vitest'
import { documentTitle, libraryFilterFor, shellNavFor, lessonIdFor, playStartFor, replayFromFor, replayIdFor, scanIdFor, screenFor, songIdFor, videoIdFor } from './routes'

describe('documentTitle', () => {
  it('names the screen and the app for each screen', () => {
    expect(documentTitle('library')).toBe('Your Songs · PianoLearner')
    expect(documentTitle('sound')).toBe('Sound & Delay · PianoLearner')
    expect(documentTitle('latency')).toBe('Delay test · PianoLearner')
    expect(documentTitle('play')).toBe('Play · PianoLearner')
    expect(documentTitle('scan')).toBe('Scan sheet music · PianoLearner')
    expect(documentTitle('clean')).toBe('Clean up pages · PianoLearner')
    expect(documentTitle('lines')).toBe('Find the lines · PianoLearner')
    expect(documentTitle('read')).toBe('Read the music · PianoLearner')
    expect(documentTitle('review')).toBe('Check the notes · PianoLearner')
    expect(documentTitle('lessons')).toBe('Beginner lessons · PianoLearner')
    expect(documentTitle('progress')).toBe('Your progress · PianoLearner')
    expect(documentTitle('sight-reading')).toBe('Sight-reading · PianoLearner')
    expect(documentTitle('lesson')).toBe('Lesson · PianoLearner')
    expect(documentTitle('video')).toBe('Import video · PianoLearner')
    expect(documentTitle('video-calibrate')).toBe('Mark the keys · PianoLearner')
    expect(documentTitle('video-scan')).toBe('Read the video · PianoLearner')
    expect(documentTitle('replay')).toBe('Replay · PianoLearner')
    expect(documentTitle('not-found')).toBe('Screen not found · PianoLearner')
  })
})

describe('screenFor', () => {
  it('shows the library for an empty hash, a lone # and #/', () => {
    expect(screenFor('')).toBe('library')
    expect(screenFor('#')).toBe('library')
    expect(screenFor('#/')).toBe('library')
  })

  it('shows not-found for any other hash', () => {
    expect(screenFor('#/nope')).toBe('not-found')
  })
})

describe('screenFor sound', () => {
  it('shows the sound screen for #/sound', () => {
    expect(screenFor('#/sound')).toBe('sound')
  })

  it('does not match look-alikes', () => {
    expect(screenFor('#/sounds')).toBe('not-found')
    expect(screenFor('#/sound/x')).toBe('not-found')
  })
})

describe('screenFor latency', () => {
  it('shows the delay test for #/latency', () => {
    expect(screenFor('#/latency')).toBe('latency')
  })

  it('does not match look-alikes', () => {
    expect(screenFor('#/latency/x')).toBe('not-found')
    expect(screenFor('#/latencies')).toBe('not-found')
  })
})

describe('screenFor play', () => {
  it('shows the play screen for #/play', () => {
    expect(screenFor('#/play')).toBe('play')
  })

  it('does not match look-alikes', () => {
    expect(screenFor('#/plays')).toBe('not-found')
    expect(screenFor('#/play/x')).toBe('not-found')
  })
})

describe('screenFor play with a song', () => {
  const id = '6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6'

  it('shows the play screen for #/play/<song id>', () => {
    expect(screenFor(`#/play/${id}`)).toBe('play')
  })

  it('gives the song id from the route, and none for plain #/play', () => {
    expect(songIdFor(`#/play/${id}`)).toBe(id)
    expect(songIdFor('#/play')).toBeUndefined()
    expect(songIdFor('#/sound')).toBeUndefined()
  })

  it('does not take an id that is not a UUID', () => {
    expect(screenFor('#/play/x')).toBe('not-found')
    expect(screenFor('#/play/../secret')).toBe('not-found')
    expect(songIdFor('#/play/x')).toBeUndefined()
  })
})

describe('screenFor scan', () => {
  it('shows the scan screen for #/scan', () => {
    expect(screenFor('#/scan')).toBe('scan')
  })

  it('does not match look-alikes', () => {
    expect(screenFor('#/scans')).toBe('not-found')
    expect(screenFor('#/scan/x')).toBe('not-found')
  })
})

describe('screenFor scan with an id', () => {
  const id = '6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6'

  it('shows the scan screen for #/scan/<scan id>', () => {
    expect(screenFor(`#/scan/${id}`)).toBe('scan')
  })

  it('shows the clean-up screen for #/scan/<scan id>/clean', () => {
    expect(screenFor(`#/scan/${id}/clean`)).toBe('clean')
  })

  it('shows the lines screen for #/scan/<scan id>/lines', () => {
    expect(screenFor(`#/scan/${id}/lines`)).toBe('lines')
    expect(screenFor(`#/scan/${id}/linesx`)).toBe('not-found')
    expect(screenFor(`#/scan/${id}/lines/x`)).toBe('not-found')
    expect(screenFor('#/scan/x/lines')).toBe('not-found')
  })

  it('shows the read screen for #/scan/<scan id>/read', () => {
    expect(screenFor(`#/scan/${id}/read`)).toBe('read')
    expect(screenFor(`#/scan/${id}/readx`)).toBe('not-found')
    expect(screenFor(`#/scan/${id}/read/x`)).toBe('not-found')
    expect(screenFor('#/scan/x/read')).toBe('not-found')
    expect(screenFor('#/scan/../read')).toBe('not-found')
  })

  it('shows the review screen for #/scan/<scan id>/review', () => {
    expect(screenFor(`#/scan/${id}/review`)).toBe('review')
    expect(screenFor(`#/scan/${id}/reviewx`)).toBe('not-found')
    expect(screenFor(`#/scan/${id}/review/x`)).toBe('not-found')
    expect(screenFor('#/scan/x/review')).toBe('not-found')
    expect(scanIdFor(`#/scan/${id}/review`)).toBe(id)
  })

  it('gives the scan id from each route, and none otherwise', () => {
    expect(scanIdFor(`#/scan/${id}`)).toBe(id)
    expect(scanIdFor(`#/scan/${id}/clean`)).toBe(id)
    expect(scanIdFor(`#/scan/${id}/lines`)).toBe(id)
    expect(scanIdFor(`#/scan/${id}/read`)).toBe(id)
    expect(scanIdFor('#/scan')).toBeUndefined()
    expect(scanIdFor('#/play')).toBeUndefined()
  })

  it('does not take an id that is not a UUID, or look-alikes', () => {
    expect(screenFor('#/scan/x/clean')).toBe('not-found')
    expect(screenFor('#/scan/../clean')).toBe('not-found')
    expect(screenFor(`#/scan/${id}/cleanx`)).toBe('not-found')
    expect(screenFor(`#/scan/${id}/clean/x`)).toBe('not-found')
    expect(screenFor('#/scan/clean')).toBe('not-found')
    expect(scanIdFor('#/scan/x')).toBeUndefined()
  })
})

describe('screenFor lessons', () => {
  it('shows the lesson list for #/lessons', () => {
    expect(screenFor('#/lessons')).toBe('lessons')
  })

  it('does not match look-alikes', () => {
    expect(screenFor('#/lessonsx')).toBe('not-found')
    expect(screenFor('#/lessons/')).toBe('not-found')
    expect(screenFor('#/lesson')).toBe('not-found')
  })
})

describe('screenFor progress', () => {
  it('shows the progress screen for #/progress', () => {
    expect(screenFor('#/progress')).toBe('progress')
  })

  it('does not match look-alikes', () => {
    expect(screenFor('#/progress/x')).toBe('not-found')
    expect(screenFor('#/progresses')).toBe('not-found')
  })
})

describe('screenFor one lesson', () => {
  it('shows the lesson screen for a known lesson id', () => {
    expect(screenFor('#/lessons/middle-c')).toBe('lesson')
    expect(screenFor('#/lessons/finger-numbers')).toBe('lesson')
    expect(screenFor('#/lessons/five-finger-position')).toBe('lesson')
    expect(screenFor('#/lessons/two-staffs')).toBe('lesson')
  })

  it('gives the lesson id from the route, and none otherwise', () => {
    expect(lessonIdFor('#/lessons/middle-c')).toBe('middle-c')
    expect(lessonIdFor('#/lessons')).toBeUndefined()
    expect(lessonIdFor('#/play/x')).toBeUndefined()
  })

  it('shows not-found for an unknown lesson id, and does not take it', () => {
    expect(screenFor('#/lessons/nope')).toBe('not-found')
    expect(screenFor('#/lessons/../middle-c')).toBe('not-found')
    expect(screenFor('#/lessons/middle-c/x')).toBe('not-found')
    expect(lessonIdFor('#/lessons/nope')).toBeUndefined()
  })
})

describe('the Play route with a start flag', () => {
  it('shows the Play screen for #/play with a query, and names no song for it', () => {
    expect(screenFor('#/play?hands=right&mode=learn')).toBe('play')
    expect(songIdFor('#/play?hands=right&mode=learn')).toBeUndefined()
  })

  it('reads the hands and the mode from the query, and ignores anything else', () => {
    expect(playStartFor('#/play?hands=right&mode=learn')).toEqual({ hands: 'right', mode: 'learn' })
    expect(playStartFor('#/play?hands=left')).toEqual({ hands: 'left' })
    expect(playStartFor('#/play?hands=both&mode=nope&x=1')).toEqual({ hands: 'both' })
    expect(playStartFor('#/play')).toBeUndefined()
    expect(playStartFor('#/play?mode=nope')).toBeUndefined()
    expect(playStartFor('#/sound?hands=right')).toBeUndefined()
  })
})

describe('screenFor video', () => {
  const videoId = '0a1b2c3d-0000-4000-8000-0123456789ab'

  it('shows the start screen for #/video', () => {
    expect(screenFor('#/video')).toBe('video')
    expect(screenFor('#/videos')).toBe('not-found')
    expect(videoIdFor('#/video')).toBeUndefined()
  })

  it('shows the marking screen for #/video/<video id> and the reading screen for /scan', () => {
    expect(screenFor(`#/video/${videoId}`)).toBe('video-calibrate')
    expect(screenFor(`#/video/${videoId}/scan`)).toBe('video-scan')
    expect(videoIdFor(`#/video/${videoId}`)).toBe(videoId)
    expect(videoIdFor(`#/video/${videoId}/scan`)).toBe(videoId)
  })

  it('does not take an id that is not a UUID, or look-alikes', () => {
    expect(screenFor('#/video/x')).toBe('not-found')
    expect(screenFor('#/video/../scan')).toBe('not-found')
    expect(screenFor(`#/video/${videoId}/scanx`)).toBe('not-found')
    expect(screenFor(`#/video/${videoId}/scan/x`)).toBe('not-found')
    expect(screenFor(`#/video/${videoId}/`)).toBe('not-found')
    expect(videoIdFor('#/video/x')).toBeUndefined()
  })
})

describe('the replay route', () => {
  it('is #/replay/<run id> for a whole positive number', () => {
    expect(screenFor('#/replay/12')).toBe('replay')
    expect(replayIdFor('#/replay/12')).toBe(12)
  })
  it('is not a replay for a bad id, a missing id or extra parts', () => {
    for (const hash of ['#/replay', '#/replay/', '#/replay/0', '#/replay/-3', '#/replay/1.5', '#/replay/abc', '#/replay/12/x', '#/replay/012', '#/replay/99999999999999999999']) {
      expect(replayIdFor(hash), hash).toBeUndefined()
    }
  })
  it('reads the run id from a link that says where it came from', () => {
    expect(screenFor('#/replay/12?from=progress')).toBe('replay')
    expect(replayIdFor('#/replay/12?from=progress')).toBe(12)
  })
  it('knows only the screens on its list as the place to go back to', () => {
    expect(replayFromFor('#/replay/12?from=progress')).toBe('progress')
    for (const hash of ['#/replay/12', '#/replay/12?from=sound', '#/replay/12?from=', '#/replay/12?from=https://x', '#/replay/12?other=progress']) {
      expect(replayFromFor(hash), hash).toBeUndefined()
    }
  })
  it('keeps a bad id on the Replay screen so it can say so in words', () => {
    expect(screenFor('#/replay/abc')).toBe('replay')
    expect(screenFor('#/replay')).toBe('replay')
  })
})

describe('library filters', () => {
  it('shows the library for each filter route', () => {
    for (const hash of ['#/library/scanned', '#/library/midi', '#/library/video']) expect(screenFor(hash)).toBe('library')
  })
  it('reads the filter from the hash, all for the start page and anything unknown', () => {
    expect(libraryFilterFor('')).toBe('all')
    expect(libraryFilterFor('#/')).toBe('all')
    expect(libraryFilterFor('#/library/scanned')).toBe('scanned')
    expect(libraryFilterFor('#/library/midi')).toBe('midi')
    expect(libraryFilterFor('#/library/video')).toBe('video')
    expect(libraryFilterFor('#/library/nope')).toBe('all')
    expect(screenFor('#/library/nope')).toBe('not-found')
  })
})

describe('screenFor sight-reading', () => {
  it('shows the sight-reading screen for #/sight-reading only', () => {
    expect(screenFor('#/sight-reading')).toBe('sight-reading')
    expect(screenFor('#/sight-reading/')).toBe('not-found')
    expect(screenFor('#/sight-readingx')).toBe('not-found')
  })
})

describe('shellNavFor', () => {
  it('gives the browsing screens a sidebar, with the row to mark as current', () => {
    expect(shellNavFor('lessons')).toBe('lessons')
    expect(shellNavFor('progress')).toBe('progress')
    expect(shellNavFor('sight-reading')).toBe('sight-reading')
    expect(shellNavFor('sound')).toBe('sound')
    expect(shellNavFor('latency')).toBe('sound')
    expect(shellNavFor('video')).toBeNull()
    for (const screen of ['scan', 'clean', 'lines', 'read', 'review', 'video-calibrate', 'video-scan', 'not-found'] as const) {
      expect(shellNavFor(screen), screen).toBeNull()
    }
  })

  it('gives no sidebar to Play, Lesson and Replay, which keep the full width', () => {
    for (const screen of ['play', 'lesson', 'replay'] as const) expect(shellNavFor(screen), screen).toBeUndefined()
  })

  it('leaves the library to draw its own shell', () => {
    expect(shellNavFor('library')).toBeUndefined()
  })
})
