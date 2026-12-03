// @vitest-environment jsdom
import { StrictMode, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Calibration, VideoNote, VideoProgress, VideoSaveDraftReply, VideoScanReply } from '../../../shared/video'
import { songFromVideoNotes } from '../../../shared/videoSong'
import VideoScan from './VideoScan'
import { forgetVideos, rememberCalibration, rememberVideo } from './videoSession'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const ID = '0a1b2c3d-0000-4000-8000-0123456789ab'
const SCAN = '99999999-9999-4999-8999-999999999999'
const CALIBRATION: Calibration = {
  keyboard: { left: 0, right: 2000, top: 800, bottom: 1000 },
  firstPitch: 21,
  lastPitch: 108,
  hands: { right: [200, 30, 30], left: [30, 30, 200] }
}

// Notes on a steady 100 bpm beat (0.6 s a beat), so the tempo is found with confidence.
const STEADY: VideoNote[] = Array.from({ length: 16 }, (_, i) => ({
  pitch: 60 + (i % 5),
  startS: 1 + i * 0.3,
  endS: 1 + i * 0.3 + 0.25,
  hand: 'right' as const
}))
// Starts that fit no beat.
const MESSY: VideoNote[] = [0, 0.137, 0.291, 0.6137, 0.8301, 1.0913, 1.4177, 1.5031, 1.9993, 2.2217, 2.7311, 3.0579].map(
  (startS, i) => ({ pitch: 60 + (i % 7), startS, endS: startS + 0.09, hand: 'right' as const })
)

let root: Root
let host: HTMLElement
let scans: Array<{ id: string; calibration: Calibration }>
let cancels: number
let saved: Array<{ videoId: string; title: string; draft: unknown; startS?: number; notes?: VideoNote[]; calibration?: Calibration }>
let unmounted: boolean
let scanReply: VideoScanReply
let saveReply: VideoSaveDraftReply
let finishScan: (() => void) | undefined
let progressListener: ((event: VideoProgress) => void) | undefined

beforeEach(() => {
  scans = []
  cancels = 0
  saved = []
  unmounted = false
  scanReply = { ok: true, notes: STEADY }
  saveReply = { ok: true, scanId: SCAN }
  finishScan = undefined
  progressListener = undefined
  forgetVideos()
  rememberVideo(ID, { title: 'Canon in D', source: { url: 'https://youtu.be/abc' } })
  rememberCalibration(ID, CALIBRATION)
  window.location.hash = `#/video/${ID}/scan`
  ;(window as unknown as { pianoLearner: unknown }).pianoLearner = {
    video: {
      scan: (id: string, calibration: Calibration) => {
        scans.push({ id, calibration })
        return new Promise<VideoScanReply>((resolve) => {
          finishScan = () => resolve(scanReply)
        })
      },
      cancel: () => {
        cancels++
        return Promise.resolve({ ok: true })
      },
      saveDraft: (input: { videoId: string; title: string; draft: unknown; startS?: number; notes?: VideoNote[]; calibration?: Calibration }) => {
        saved.push(input)
        return Promise.resolve(saveReply)
      },
      onProgress: (callback: (event: VideoProgress) => void) => {
        progressListener = callback
        return () => {
          progressListener = undefined
        }
      }
    }
  }
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(async () => {
  if (!unmounted) act(() => root.unmount())
  await new Promise((resolve) => setTimeout(resolve, 0))
  host.remove()
})

async function show(): Promise<void> {
  await act(async () => {
    root.render(<VideoScan videoId={ID} />)
  })
}

const text = (): string => host.textContent ?? ''
const status = (): string => host.querySelector('[role="status"]')?.textContent ?? ''
const button = (name: string): HTMLButtonElement | undefined =>
  [...host.querySelectorAll('button')].find((b) => (b.textContent ?? '') === name)
const link = (name: string): HTMLAnchorElement | undefined =>
  [...host.querySelectorAll('a')].find((a) => (a.textContent ?? '') === name)

describe('Video scan screen', () => {
  it('has the same two kinds of notes as the test data (steady is sure, messy is not)', () => {
    const options = { title: 'x', source: { kind: 'video' as const } }
    expect(songFromVideoNotes(STEADY, options).quality).toBeGreaterThanOrEqual(0.5)
    expect(songFromVideoNotes(MESSY, options).quality).toBeLessThan(0.5)
  })

  it('starts reading with the saved marks, names the screen and the song, and gives a time hint', async () => {
    await show()
    expect(scans).toEqual([{ id: ID, calibration: CALIBRATION }])
    expect(host.querySelector('h1')?.textContent).toBe('Reading the notes')
    expect(text()).toContain('Canon in D')
    expect(text()).toContain('This can take a few minutes for a long video. You can leave this screen open and wait.')
    expect(button('Stop reading')).toBeDefined()
    expect(button('Stop')).toBeUndefined()
  })

  it('says only that reading started, and keeps the changing percentage outside the spoken words', async () => {
    await show()
    expect(status()).toBe('Reading the notes…')
    await act(async () => progressListener?.({ progress: 0.4, note: 'Reading the notes' }))
    expect(status()).toBe('Reading the notes…')
    expect(host.querySelector('[data-progress-text]')?.textContent).toBe('40%')
    expect(host.querySelector('[data-progress-text]')?.closest('[role="status"]')).toBeNull()
    expect(host.querySelector('progress')?.getAttribute('value')).toBe('40')
  })

  it('keeps the status words for screen readers only while reading, and shows them after', async () => {
    await show()
    expect(host.querySelector('[role="status"]')?.className).toContain('srOnly')
    // The percentage shares a row with the bar.
    expect(host.querySelector('[data-progress-text]')?.parentElement).toBe(host.querySelector('progress')?.parentElement)
    await act(async () => finishScan?.())
    expect(host.querySelector('[role="status"]')?.className).not.toContain('srOnly')
  })

  it('reads the notes only once even when React starts the screen twice', async () => {
    await act(async () => {
      root.render(
        <StrictMode>
          <VideoScan videoId={ID} />
        </StrictMode>
      )
    })
    expect(scans).toHaveLength(1)
  })

  it('makes the draft from the notes, saves it with the video title and goes to the review screen', async () => {
    await show()
    await act(async () => finishScan?.())
    expect(saved).toHaveLength(1)
    expect(saved[0].title).toBe('Canon in D')
    expect(saved[0].videoId).toBe(ID)
    expect(Object.keys(saved[0]).sort()).toEqual(['calibration', 'draft', 'notes', 'startS', 'title', 'videoId'])
    // The notes the scan found and the keyboard marks are kept with the draft, so the review can change the song settings.
    expect(saved[0].notes).toEqual(STEADY)
    expect(saved[0].calibration).toEqual(CALIBRATION)
    // The video time of beat 0, so the review screen can ask for the picture of each line.
    expect(saved[0].startS).toBeCloseTo(1, 1)
    expect((saved[0].draft as { lines: unknown[] }).lines.length).toBeGreaterThan(0)
    expect(window.location.hash).toBe(`#/scan/${SCAN}/review`)
  })

  it('stays and says it is not sure about the tempo, with the guess and a way on', async () => {
    scanReply = { ok: true, notes: MESSY }
    await show()
    await act(async () => finishScan?.())
    expect(status()).toBe(
      "The note lengths may be twice or half what they should be. The song still plays at the video's speed. Check a few notes on the next screen."
    )
    expect(status()).not.toMatch(/\bI\b/)
    expect(window.location.hash).toBe(`#/video/${ID}/scan`)
    expect(link('Check the notes')?.getAttribute('href')).toBe(`#/scan/${SCAN}/review`)
  })

  it('stops the reading when Stop is pressed and offers to try again', async () => {
    await show()
    await act(async () => button('Stop reading')!.click())
    expect(cancels).toBe(1)
    scanReply = { ok: false, error: 'Reading stopped. Press Try again to start over.' }
    await act(async () => finishScan?.())
    expect(status()).toBe('Reading stopped. Press Try again to start over.')
    expect(saved).toEqual([])
    expect(button('Try again')).toBeDefined()
    // The Stop button is gone, so focus goes to the first new action, not to the page start.
    expect(document.activeElement).toBe(button('Try again'))
    expect(link('Back to the keyboard marks')?.getAttribute('href')).toBe(`#/video/${ID}`)
    await act(async () => button('Try again')!.click())
    expect(scans).toHaveLength(2)
  })

  it('says in plain words when no notes were found', async () => {
    scanReply = { ok: true, notes: [] }
    await show()
    await act(async () => finishScan?.())
    expect(status()).toContain('No notes were found')
    expect(saved).toEqual([])
    expect(link('Back to the keyboard marks')).toBeDefined()
  })

  it('says why saving failed and keeps a way back', async () => {
    saveReply = { ok: false, error: 'The song could not be saved.' }
    await show()
    await act(async () => finishScan?.())
    expect(status()).toBe('The song could not be saved.')
    expect(window.location.hash).toBe(`#/video/${ID}/scan`)
    expect(link('Back to your songs')?.getAttribute('href')).toBe('#/')
  })

  it('stops the reading when the screen is left, and does not move on afterwards', async () => {
    await show()
    unmounted = true
    await act(async () => root.unmount())
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
    expect(cancels).toBe(1)
    await act(async () => finishScan?.())
    expect(saved).toEqual([])
    expect(window.location.hash).toBe(`#/video/${ID}/scan`)
  })

  it('does not stop anything when it is left after the reading finished', async () => {
    await show()
    await act(async () => finishScan?.())
    unmounted = true
    await act(async () => root.unmount())
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
    expect(cancels).toBe(0)
  })

  it('does not stop the reading that React starts twice in development', async () => {
    await act(async () => {
      root.render(
        <StrictMode>
          <VideoScan videoId={ID} />
        </StrictMode>
      )
    })
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
    expect(cancels).toBe(0)
  })

  it('asks for the marks again when they are gone (the app was reloaded)', async () => {
    forgetVideos()
    await show()
    expect(scans).toEqual([])
    expect(status()).toContain('The keyboard marks were lost')
    expect(link('Back to the keyboard marks')?.getAttribute('href')).toBe(`#/video/${ID}`)
  })
})
