import { describe, expect, it } from 'vitest'
import { documentTitle, scanIdFor, screenFor, songIdFor } from './routes'

describe('documentTitle', () => {
  it('names the screen and the app for each screen', () => {
    expect(documentTitle('library')).toBe('Your songs · PianoLearner')
    expect(documentTitle('sound')).toBe('Sound · PianoLearner')
    expect(documentTitle('latency')).toBe('Delay test · PianoLearner')
    expect(documentTitle('play')).toBe('Play · PianoLearner')
    expect(documentTitle('scan')).toBe('Scan sheet music · PianoLearner')
    expect(documentTitle('clean')).toBe('Clean up pages · PianoLearner')
    expect(documentTitle('lines')).toBe('Split into lines · PianoLearner')
    expect(documentTitle('read')).toBe('Read the music · PianoLearner')
    expect(documentTitle('review')).toBe('Check the notes · PianoLearner')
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
