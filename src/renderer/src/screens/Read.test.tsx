// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LineReading } from '../../../shared/scanResult'
import type {
  LinesListReply,
  ScanProgress,
  ScanResultFile,
  ScannerCheckReply,
  ScannerResultReply,
  ScannerStartReply
} from '../../../shared/scans'
import Read from './Read'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const SCAN = '6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6'
const box = { x: 0, y: 0, width: 10, height: 10 }
const READY: ScannerCheckReply = { status: 'ready', text: 'Claude Code is ready.', path: '/usr/bin/claude' }

function reading(unsure: number): LineReading {
  return {
    clef: { treble: 'treble', bass: 'bass' },
    keyFifths: 0,
    startMeasure: 1,
    measureCount: 1,
    staves: [
      {
        staff: 'treble',
        measures: [
          {
            number: 1,
            voices: [
              {
                voice: 1,
                items: Array.from({ length: unsure }, (_, i) => ({
                  kind: 'note' as const,
                  pitches: ['C4'],
                  start: i,
                  duration: 1,
                  unsure: 'smudge'
                }))
              }
            ]
          }
        ]
      }
    ]
  }
}

function file(lines: ScanResultFile['lines']): ScanResultFile {
  return { version: 1, model: 'opus', startedAt: '2026-11-28T10:00:00.000Z', lines }
}

let root: Root
let host: HTMLElement
let listener: ((event: ScanProgress) => void) | undefined
let unsubscribed: number
let starts: Array<{ scanId: string; redo: boolean | undefined }>
let stops: number
let checkReply: ScannerCheckReply
let pages: LinesListReply
let resultReply: ScannerResultReply
let startReply: ScannerStartReply

beforeEach(() => {
  listener = undefined
  unsubscribed = 0
  starts = []
  stops = 0
  checkReply = READY
  pages = { ok: true, pages: [[box, box]] }
  resultReply = { ok: true, result: null, running: false }
  startReply = { ok: true, total: 2, toRead: 2 }
  ;(window as unknown as { pianoLearner: unknown }).pianoLearner = {
    scans: { lines: () => Promise.resolve(pages) },
    scanner: {
      check: () => Promise.resolve(checkReply),
      start: (scanId: string, redo?: boolean) => {
        starts.push({ scanId, redo })
        return Promise.resolve(startReply)
      },
      stop: () => {
        stops++
        return Promise.resolve({ ok: true })
      },
      result: () => Promise.resolve(resultReply),
      onProgress: (callback: (event: ScanProgress) => void) => {
        listener = callback
        return () => {
          unsubscribed++
        }
      }
    }
  }
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
})

async function show() {
  await act(async () => {
    root.render(<Read scanId={SCAN} />)
  })
}

const send = (event: ScanProgress) =>
  act(async () => {
    listener?.(event)
  })

const text = (): string => host.textContent ?? ''
const button = (name: string): HTMLButtonElement | undefined =>
  [...host.querySelectorAll('button')].find((b) => b.textContent === name)
const click = (name: string) =>
  act(async () => {
    button(name)?.click()
  })
// The lines of the scan, not the step chips above them.
const items = (): string[] => [...host.querySelectorAll('ol:not([aria-label="Steps"]) > li')].map((li) => li.textContent ?? '')
const nextLink = (): HTMLAnchorElement | undefined =>
  [...host.querySelectorAll('a')].find((a) => a.textContent === 'Next: check the notes')
const disabled = (name: string): boolean => button(name)?.getAttribute('aria-disabled') === 'true'

describe('Read screen', () => {
  it('checks Claude first and then says it is ready, with where it was found', async () => {
    let finish!: (reply: ScannerCheckReply) => void
    ;(window as unknown as { pianoLearner: { scanner: { check: () => Promise<ScannerCheckReply> } } }).pianoLearner.scanner.check =
      () => new Promise((resolve) => (finish = resolve))
    await show()
    expect(host.querySelector('[role="status"]')?.textContent).toBe('Checking Claude Code…')
    await act(async () => finish(READY))
    expect(host.querySelector('[role="status"]')?.textContent).toBe('Claude Code is ready.')
    // When all is well the path is not shown at all.
    expect(text()).not.toContain('/usr/bin/claude')
    expect(host.querySelector('h1')?.textContent).toBe('Read the music')
  })

  it('ticks no earlier step when the scan is missing or has no lines', async () => {
    pages = { ok: false, error: 'gone' } as unknown as LinesListReply
    await show()
    expect(host.querySelector('ol[aria-label="Steps"]')?.textContent).not.toContain('done')
    pages = { ok: true, pages: [] }
    await act(async () => root.unmount())
    root = createRoot(host)
    await show()
    expect(host.querySelector('ol[aria-label="Steps"]')?.textContent).not.toContain('done')
  })

  it('ticks the earlier steps when there are lines to read', async () => {
    await show()
    expect(host.querySelector('ol[aria-label="Steps"]')?.textContent).toContain('done')
  })

  it('says the plan note and the number of lines', async () => {
    await show()
    expect(text()).toContain('Reading uses your Claude plan. Each line takes about a minute. A 6-page song takes about 20 minutes. You can leave this screen open.')
    expect(text()).toContain('This scan has 2 lines.')
    expect(items()).toEqual(['Page 1, line 1Waiting', 'Page 1, line 2Waiting'])
  })

  it('shows the path only in Details when Claude is not ready', async () => {
    checkReply = { status: 'not-installed', text: 'Claude Code was not found. Install it, open it once and sign in.', path: '/usr/bin/claude' }
    await show()
    expect(host.querySelector('details')?.textContent).toContain('/usr/bin/claude')
  })

  it('says the plain problem and keeps Start reading off when Claude is not ready', async () => {
    checkReply = { status: 'not-installed', text: 'Claude Code was not found. Install it, open it once and sign in.' }
    await show()
    expect(host.querySelector('[role="status"]')?.textContent).toContain('Claude Code was not found')
    expect(disabled('Start reading')).toBe(true)
    await click('Start reading')
    expect(starts).toEqual([])
    expect(button('Try again')).toBeDefined()
  })

  it('starts reading, then shows the line being read, a progress bar, and each line in words', async () => {
    await show()
    expect(disabled('Start reading')).toBe(false)
    await click('Start reading')
    expect(starts).toEqual([{ scanId: SCAN, redo: undefined }])
    expect(disabled('Start reading')).toBe(true)
    expect(button('Stop')).toBeDefined()

    await send({ type: 'line', scanId: SCAN, page: 1, line: 1, position: 1, total: 2 })
    expect(text()).toContain('Reading line 1 of 2')
    expect(items()[0]).toBe('Page 1, line 1Reading')
    const bar = host.querySelector('[role="progressbar"]')!
    expect(bar.getAttribute('aria-valuemin')).toBe('0')
    expect(bar.getAttribute('aria-valuemax')).toBe('2')
    expect(bar.getAttribute('aria-valuenow')).toBe('0')

    await send({ type: 'result', scanId: SCAN, page: 1, line: 1, status: 'ok', unsure: 2, problems: 0, unusual: 0, swapped: false })
    expect(items()[0]).toBe('Page 1, line 1Done. Notes to check: 2')
    expect(bar.getAttribute('aria-valuenow')).toBe('1')
    await send({ type: 'line', scanId: SCAN, page: 1, line: 2, position: 2, total: 2 })
    expect(text()).toContain('Reading line 2 of 2')
    await send({ type: 'result', scanId: SCAN, page: 1, line: 2, status: 'ok', unsure: 0, problems: 0, unusual: 0, swapped: false })
    await send({ type: 'end', scanId: SCAN, reason: 'done', message: 'All the lines are read.' })

    expect(items()).toEqual(['Page 1, line 1Done. Notes to check: 2', 'Page 1, line 2Done'])
    await send({ type: 'result', scanId: SCAN, page: 1, line: 2, status: 'ok', unsure: 1, problems: 2, unusual: 0, swapped: false })
    expect(items()[1]).toBe('Page 1, line 2Done. Notes to check: 1. 2 bars may not add up')
    await send({ type: 'result', scanId: SCAN, page: 1, line: 2, status: 'ok', unsure: 0, problems: 0, unusual: 0, swapped: false })
    expect(host.querySelector('[role="status"]')?.textContent).toBe('All the lines are read.')
    expect(button('Stop')).toBeUndefined()
    expect(button('Try failed lines again')).toBeUndefined()
    // Two lines are read, so the way on to checking the notes is there.
    expect(nextLink()?.getAttribute('href')).toBe(`#/scan/${SCAN}/review`)
  })

  it('shows Next: check the notes only once a line has been read, and not for a failed line alone', async () => {
    await show()
    expect(nextLink()).toBeUndefined()
    await send({ type: 'result', scanId: SCAN, page: 1, line: 1, status: 'failed', unsure: 0, problems: 0, unusual: 0, swapped: false, error: 'x' })
    expect(nextLink()).toBeUndefined()
    await send({ type: 'result', scanId: SCAN, page: 1, line: 2, status: 'ok', unsure: 0, problems: 0, unusual: 0, swapped: false })
    expect(nextLink()?.getAttribute('href')).toBe(`#/scan/${SCAN}/review`)
  })

  it('shows Next: check the notes for lines read in an earlier run', async () => {
    resultReply = {
      ok: true,
      running: false,
      result: file([{ page: 1, line: 1, status: 'ok', reading: reading(1), attempts: 1, picture: 'a' }])
    }
    await show()
    expect(nextLink()).toBeDefined()
  })

  it('shows a failed line with its reason, and Try failed lines again starts with redo', async () => {
    await show()
    await click('Start reading')
    await send({ type: 'result', scanId: SCAN, page: 1, line: 1, status: 'failed', unsure: 0, problems: 0, unusual: 0, swapped: false, error: 'Claude Code did not answer in time.' })
    await send({ type: 'end', scanId: SCAN, reason: 'done', message: 'Finished. 1 line could not be read. You can try them again.' })
    expect(items()[0]).toBe('Page 1, line 1Failed: Claude Code did not answer in time.')
    expect(button('Try failed lines again')).toBeDefined()
    // One line read, one failed, none waiting for a first try: only the retry button, and a bar that is not full.
    await send({ type: 'result', scanId: SCAN, page: 1, line: 2, status: 'ok', unsure: 0, problems: 0, unusual: 0, swapped: false })
    expect(text()).toContain('1 of 2 lines read, 1 could not be read')
    expect(host.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('1')
    expect(button('Start reading')).toBeUndefined()

    await click('Try failed lines again')
    expect(starts.at(-1)).toEqual({ scanId: SCAN, redo: true })
  })

  it('stops the reading when Bar presses Stop', async () => {
    await show()
    await click('Start reading')
    await click('Stop')
    expect(stops).toBe(1)
    await send({ type: 'end', scanId: SCAN, reason: 'stopped', message: 'Reading was stopped. What was read is saved.' })
    expect(host.querySelector('[role="status"]')?.textContent).toBe('Reading was stopped. What was read is saved.')
    expect(disabled('Start reading')).toBe(false)
  })

  it('says why a start was refused, and lets Bar try again', async () => {
    startReply = { ok: false, error: 'Reading is already going on. Stop it first, or wait until it is done.' }
    await show()
    await click('Start reading')
    expect(host.querySelector('[role="status"]')?.textContent).toContain('already going on')
    expect(disabled('Start reading')).toBe(false)
    expect(button('Stop')).toBeUndefined()
  })

  it('shows what an earlier run read, and hides Start reading when no line is waiting', async () => {
    resultReply = {
      ok: true,
      running: false,
      result: file([
        { page: 1, line: 1, status: 'ok', reading: reading(1), attempts: 1, picture: 'a' },
        { page: 1, line: 2, status: 'ok', reading: reading(0), attempts: 1, picture: 'b' }
      ])
    }
    await show()
    expect(items()).toEqual(['Page 1, line 1Done. Notes to check: 1', 'Page 1, line 2Done'])
    expect(host.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('2')
    expect(button('Start reading')).toBeUndefined()
    expect(nextLink()).toBeDefined()
  })

  it('shows a run that is still going when the screen is opened again', async () => {
    resultReply = {
      ok: true,
      result: null,
      running: true,
      current: { page: 1, line: 2, position: 2, total: 2 }
    }
    await show()
    expect(button('Stop')).toBeDefined()
    expect(disabled('Start reading')).toBe(true)
    expect(items()).toEqual(['Page 1, line 1Waiting', 'Page 1, line 2Reading'])
    expect(text()).toContain('Reading line 2 of 2')
  })

  it('keeps Start reading for lines never read, next to the retry button', async () => {
    resultReply = {
      ok: true,
      running: false,
      result: file([{ page: 1, line: 1, status: 'failed', error: 'x', attempts: 2, picture: 'a' }])
    }
    await show()
    expect(disabled('Start reading')).toBe(false)
    expect(button('Try failed lines again')).toBeDefined()
    expect(text()).toContain('0 of 2 lines read, 1 could not be read')
  })

  it('ignores progress for another scan', async () => {
    await show()
    await send({ type: 'result', scanId: '11111111-1111-4111-8111-111111111111', page: 1, line: 1, status: 'ok', unsure: 0, problems: 0, unusual: 0, swapped: false })
    expect(items()[0]).toBe('Page 1, line 1Waiting')
  })

  it('says to split the pages first when there are no lines', async () => {
    pages = { ok: true, pages: [[]] }
    await show()
    expect(text()).toContain('There are no lines to read yet. Find the lines on the pages first.')
    expect(button('Start reading')).toBeUndefined()
  })

  it('has a way back to the lines, and stops listening when the screen closes', async () => {
    await show()
    const back = [...host.querySelectorAll('a')].find((a) => a.textContent === 'Back to lines')
    expect(back?.getAttribute('href')).toBe(`#/scan/${SCAN}/lines`)
    act(() => root.unmount())
    expect(unsubscribed).toBe(1)
    root = createRoot(host)
  })
})
