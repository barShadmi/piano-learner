import { describe, expect, it } from 'vitest'
import {
  VIDEO_BAD_CALIBRATION,
  VIDEO_BAD_ID,
  VIDEO_BAD_TIME,
  VIDEO_BAD_URL,
  VIDEO_BUSY,
  VIDEO_STOPPED,
  checkCalibration,
  isVideoId,
  isYoutubeUrl,
  type Calibration
} from './video'

function good(): Calibration {
  return {
    keyboard: { left: 10, right: 1270, top: 500, bottom: 700 },
    firstPitch: 21,
    lastPitch: 108,
    hands: { right: [255, 128, 0], left: [0, 128, 255] }
  }
}

describe('checkCalibration', () => {
  it('accepts a good calibration and returns a clean copy', () => {
    const input = { ...good(), extra: 'ignored' }
    const out = checkCalibration(input)
    expect(out).toEqual(good())
    expect(out).not.toHaveProperty('extra')
  })

  it.each([
    ['not an object', 5],
    ['null', null],
    ['an array', []],
    ['missing keyboard', { ...good(), keyboard: undefined }],
    ['NaN pixel', { ...good(), keyboard: { ...good().keyboard, left: NaN } }],
    ['Infinity pixel', { ...good(), keyboard: { ...good().keyboard, right: Infinity } }],
    ['string pixel', { ...good(), keyboard: { ...good().keyboard, top: '5' } }],
    ['negative pixel', { ...good(), keyboard: { ...good().keyboard, left: -1 } }],
    ['pixel over 8192', { ...good(), keyboard: { ...good().keyboard, right: 8193 } }],
    ['left not before right', { ...good(), keyboard: { ...good().keyboard, left: 600, right: 600 } }],
    ['top not before bottom', { ...good(), keyboard: { ...good().keyboard, top: 700, bottom: 500 } }],
    ['first pitch below 21', { ...good(), firstPitch: 20 }],
    ['last pitch above 108', { ...good(), lastPitch: 109 }],
    ['first not before last', { ...good(), firstPitch: 60, lastPitch: 60 }],
    ['fractional pitch', { ...good(), firstPitch: 21.5 }],
    ['colour above 255', { ...good(), hands: { ...good().hands, right: [256, 0, 0] } }],
    ['colour below 0', { ...good(), hands: { ...good().hands, left: [0, -1, 0] } }],
    ['fractional colour', { ...good(), hands: { ...good().hands, left: [0, 0.5, 0] } }],
    ['colour of two numbers', { ...good(), hands: { ...good().hands, left: [0, 0] } }],
    ['missing hands', { ...good(), hands: undefined }]
  ])('refuses %s', (_name, input) => {
    expect(checkCalibration(input)).toBeUndefined()
  })

  it('accepts the edge values', () => {
    const edge = {
      keyboard: { left: 0, right: 8192, top: 0, bottom: 8192 },
      firstPitch: 21,
      lastPitch: 108,
      hands: { right: [0, 0, 0], left: [255, 255, 255] }
    }
    expect(checkCalibration(edge)).toEqual(edge)
  })
})

describe('isYoutubeUrl', () => {
  it.each([
    'https://www.youtube.com/watch?v=abc123',
    'https://youtube.com/watch?v=abc123',
    'https://m.youtube.com/watch?v=abc123',
    'https://youtu.be/abc123'
  ])('accepts %s', (url) => {
    expect(isYoutubeUrl(url)).toBe(true)
  })

  it.each([
    'http://www.youtube.com/watch?v=abc',
    'https://evil.com/watch?v=abc',
    'https://youtube.com.evil.com/watch',
    'https://www.youtube.com@evil.com/',
    'https://user:pw@www.youtube.com/watch?v=a',
    'https://www.youtube.com:8443/watch?v=a',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'not a url',
    '',
    'https://www.youtube.com/' + 'a'.repeat(3000)
  ])('refuses %s', (url) => {
    expect(isYoutubeUrl(url)).toBe(false)
  })

  it('refuses things that are not strings', () => {
    expect(isYoutubeUrl(undefined)).toBe(false)
    expect(isYoutubeUrl(42)).toBe(false)
  })
})

describe('isVideoId', () => {
  it('accepts a uuid and refuses paths', () => {
    expect(isVideoId('9d8c7b6a-1111-4222-8333-444455556666')).toBe(true)
    expect(isVideoId('/etc/passwd')).toBe(false)
    expect(isVideoId('../x')).toBe(false)
    expect(isVideoId(5)).toBe(false)
  })
})

describe('error sentences', () => {
  it('are plain words that say what to do, with no program words', () => {
    for (const text of [VIDEO_BUSY, VIDEO_BAD_ID, VIDEO_BAD_URL, VIDEO_BAD_TIME, VIDEO_BAD_CALIBRATION]) {
      expect(text).toMatch(/\.$/)
      expect(text).not.toMatch(/helper|job|json|invalid/i)
    }
    expect(VIDEO_BAD_TIME).toContain('slider')
    expect(VIDEO_BUSY).toContain('Stop')
  })
})

describe('stop sentence', () => {
  it('is the one sentence Bar sees when a read is stopped', () => {
    expect(VIDEO_STOPPED).toBe('Reading stopped. Press Try again to start over.')
  })
})
