// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildDraft, type Draft } from '../../../shared/review'
import type { LineReading } from '../../../shared/scanResult'
import type {
  ReviewReadReply,
  ReviewSaveReply,
  SaveReviewedReply,
  ScanResultFile,
  ScannerResultReply
} from '../../../shared/scans'
import Review from './Review'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const SCAN = '6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6'
const SONG = '11111111-1111-4111-8111-111111111111'

// One bar of four quarter notes for the right hand and a whole note for the left. `unsure` says which
// treble notes Claude was not sure about.
function lineReading(start: number, names: string[], unsure: number[]): LineReading {
  const bar = (number: number, items: LineReading['staves'][number]['measures'][number]['voices'][number]['items']) => ({
    number,
    voices: [{ voice: 1, items }]
  })
  return {
    clef: { treble: 'treble', bass: 'bass' },
    keyFifths: 0,
    timeSignature: { beats: 4, beatUnit: 4 },
    startMeasure: start,
    measureCount: 1,
    staves: [
      {
        staff: 'treble',
        measures: [
          bar(
            start,
            names.map((name, i) => ({
              kind: 'note' as const,
              pitches: [name],
              start: i,
              duration: 1,
              ...(unsure.includes(i) ? { unsure: 'smudged' } : {})
            }))
          )
        ]
      },
      { staff: 'bass', measures: [bar(start, [{ kind: 'note' as const, pitches: ['C3'], start: 0, duration: 4 }])] }
    ]
  }
}

const READINGS = [
  { page: 1, line: 1, reading: lineReading(1, ['C4', 'D4', 'E4', 'F4'], [1]) },
  { page: 1, line: 2, reading: lineReading(2, ['G4', 'A4', 'B4', 'C5'], [0, 2]) }
]

function resultOf(): ScanResultFile {
  return {
    version: 1,
    model: 'opus',
    startedAt: '2026-11-28T10:00:00.000Z',
    lines: READINGS.map((r) => ({ page: r.page, line: r.line, status: 'ok' as const, reading: r.reading, attempts: 1 }))
  }
}

let root: Root
let host: HTMLElement
let saved: Draft[]
let savedDraft: Draft | null
let saveReply: ReviewSaveReply
let reviewedReply: SaveReviewedReply
let reviewedCalls: Array<{ scanId: string; title: string; composer?: string }>
let lineImages: Array<[string, number, number]>
let resultReply: ScannerResultReply
let reviewGate: Promise<void> | undefined
let saveHandler: ((draft: Draft) => Promise<ReviewSaveReply>) | undefined

beforeEach(() => {
  saved = []
  savedDraft = null
  reviewGate = undefined
  saveHandler = undefined
  saveReply = { ok: true }
  reviewedReply = { ok: true, song: { id: SONG, title: 'x', noteCount: 1 } }
  reviewedCalls = []
  lineImages = []
  resultReply = { ok: true, result: resultOf(), running: false }
  window.location.hash = `#/scan/${SCAN}/review`
  URL.createObjectURL = () => `blob:fake-${Math.random()}`
  URL.revokeObjectURL = () => {}
  ;(window as unknown as { pianoLearner: unknown }).pianoLearner = {
    scans: {
      review: async (): Promise<ReviewReadReply> => {
        await reviewGate
        return { ok: true, draft: savedDraft }
      },
      saveReview: (_id: string, draft: Draft) => {
        saved.push(draft)
        return saveHandler ? saveHandler(draft) : Promise.resolve(saveReply)
      },
      lineImage: (id: string, page: number, line: number) => {
        lineImages.push([id, page, line])
        return Promise.resolve({ ok: true, data: new Uint8Array([137, 80, 78, 71]) })
      }
    },
    scanner: { result: () => Promise.resolve(resultReply) },
    songs: {
      saveReviewed: (scanId: string, title: string, composer?: string) => {
        reviewedCalls.push({ scanId, title, composer })
        return Promise.resolve(reviewedReply)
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
  vi.useRealTimers()
  vi.restoreAllMocks()
})

async function show() {
  await act(async () => {
    root.render(<Review scanId={SCAN} />)
  })
}

const text = (): string => host.textContent ?? ''
const nameOf = (el: Element): string => el.getAttribute('aria-label') ?? el.textContent ?? ''
const button = (name: string): HTMLButtonElement | undefined =>
  [...host.querySelectorAll('button')].find((b) => nameOf(b) === name)
const chip = (start: string): HTMLButtonElement | undefined =>
  [...host.querySelectorAll<HTMLButtonElement>('button[data-chip]')].find((b) => nameOf(b).startsWith(start))
const chips = (): string[] => [...host.querySelectorAll('button[data-chip]')].map(nameOf)
const click = (name: string) =>
  act(async () => {
    button(name)?.click()
  })
const clickChip = (start: string) =>
  act(async () => {
    chip(start)?.click()
  })
const status = (): string => host.querySelector('[role="status"]')?.textContent ?? ''
const disabled = (name: string): boolean => button(name)?.getAttribute('aria-disabled') === 'true'
const press = (key: string, options: KeyboardEventInit = {}, target: Element = document.body) =>
  act(async () => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options }))
  })
function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  setter.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}
const field = (label: string): HTMLInputElement =>
  host.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!

describe('Review screen', () => {
  it('builds a draft from what Claude read and lists the notes of line 1 bar by bar, right hand first', async () => {
    await show()
    expect(host.querySelector('h1')?.textContent).toBe('Check the notes')
    expect(chips()).toEqual([
      'C4, quarter note, right hand',
      'D4, quarter note, right hand, not sure',
      'E4, quarter note, right hand',
      'F4, quarter note, right hand',
      'C3, whole note, left hand'
    ])
    const rows = [...host.querySelectorAll('h4')].map((h) => h.textContent)
    expect(rows).toEqual(['Right hand', 'Left hand'])
    expect(text()).toContain('Bar 1')
  })

  it('marks an unsure note with a ? label as well as its outline, and says how many notes need checking', async () => {
    await show()
    expect(chip('D4')!.textContent).toContain('?')
    expect(chip('C4')!.textContent).not.toContain('?')
    expect(text()).toContain('3 notes to check')
  })

  it('shows the picture of the current line, and the line strip with a badge for the notes to check', async () => {
    await show()
    expect(lineImages).toEqual([[SCAN, 0, 0]])
    expect(host.querySelector('img')?.getAttribute('alt')).toBe('Line 1 of page 1')
    expect(button('Line 1, 1 note to check')?.getAttribute('aria-current')).toBe('true')
    expect(button('Line 2, 2 notes to check')?.getAttribute('aria-current')).toBeNull()
    await click('Line 2, 2 notes to check')
    expect(lineImages.at(-1)).toEqual([SCAN, 0, 1])
    expect(chips()[0]).toBe('G4, quarter note, right hand, not sure')
    expect(host.querySelector('img')?.getAttribute('alt')).toBe('Line 2 of page 1')
  })

  it('says to read the music first when no line was read', async () => {
    resultReply = { ok: true, result: null, running: false }
    await show()
    expect(text()).toContain('No notes were read yet')
    const link = [...host.querySelectorAll('a')].find((a) => a.getAttribute('href') === `#/scan/${SCAN}/read`)
    expect(link).toBeDefined()
    expect(button('Save to my songs')).toBeUndefined()
  })

  it('selects a note on click and shows its editor; nothing is selected before', async () => {
    await show()
    expect(button('Semitone up')).toBeUndefined()
    await clickChip('D4')
    expect(chip('D4')!.getAttribute('aria-pressed')).toBe('true')
    expect(chip('C4')!.getAttribute('aria-pressed')).toBe('false')
    for (const name of ['Semitone up', 'Semitone down', 'Octave up', 'Octave down', 'Shorter', 'Longer', 'Delete note']) {
      expect(button(name), name).toBeDefined()
    }
    expect(button('Right hand')!.getAttribute('aria-pressed')).toBe('true')
    expect(button('Left hand')!.getAttribute('aria-pressed')).toBe('false')
  })

  it('changes the pitch, which clears the ?, and Undo and Redo bring it back and forth', async () => {
    await show()
    await clickChip('D4')
    await click('Semitone up')
    expect(chips()[1]).toBe('D#4, quarter note, right hand')
    expect(text()).toContain('2 notes to check')
    expect(disabled('Redo')).toBe(true)
    await click('Undo')
    expect(chips()[1]).toBe('D4, quarter note, right hand, not sure')
    expect(text()).toContain('3 notes to check')
    expect(disabled('Undo')).toBe(true)
    await click('Redo')
    expect(chips()[1]).toBe('D#4, quarter note, right hand')
  })

  it('has octave buttons, and Ctrl+Z and Ctrl+Y as undo and redo', async () => {
    await show()
    await clickChip('D4')
    await click('Octave up')
    expect(chips()[1]).toBe('D5, quarter note, right hand')
    await press('z', { ctrlKey: true })
    expect(chips()[1]).toBe('D4, quarter note, right hand, not sure')
    await press('y', { ctrlKey: true })
    expect(chips()[1]).toBe('D5, quarter note, right hand')
    await press('z', { ctrlKey: true })
    await press('z', { ctrlKey: true, shiftKey: true })
    expect(chips()[1]).toBe('D5, quarter note, right hand')
  })

  it('sets the pitch from a typed name, and says so when the name is not a note', async () => {
    await show()
    await clickChip('D4')
    const input = field('Note name')
    await act(async () => type(input, 'Bb3'))
    await press('Enter', {}, input)
    expect(chips()[1]).toBe('A#3, quarter note, right hand')
    await act(async () => type(field('Note name'), 'H9'))
    await press('Enter', {}, field('Note name'))
    expect(status()).toContain('is not a note name')
    expect(chips()[1]).toBe('A#3, quarter note, right hand')
  })

  it('makes the note shorter or longer by note values, and switches its hand', async () => {
    await show()
    await clickChip('E4')
    await click('Longer')
    expect(chip('E4')!.getAttribute('aria-label')).toBe('E4, dotted quarter note, right hand')
    await click('Shorter')
    await click('Shorter')
    await click('Shorter')
    expect(chip('E4')!.getAttribute('aria-label')).toBe('E4, eighth note, right hand')
    await click('Left hand')
    expect(chip('E4')!.getAttribute('aria-label')).toBe('E4, eighth note, left hand')
    expect(chips().slice(-2)).toEqual(['C3, whole note, left hand', 'E4, eighth note, left hand'])
  })

  it('deletes the selected note with the button or the Delete key, selects a neighbour, and Undo brings it back', async () => {
    await show()
    await clickChip('E4')
    await click('Delete note')
    expect(chip('E4')).toBeUndefined()
    expect(chips()).toHaveLength(4)
    expect(host.querySelector('button[data-chip][aria-pressed="true"]')).not.toBeNull()
    await click('Undo')
    expect(chip('E4')).toBeDefined()
    await clickChip('E4')
    await press('Delete')
    expect(chip('E4')).toBeUndefined()
  })

  it('moves the selection with the arrow keys inside the list', async () => {
    await show()
    await clickChip('C4')
    await press('ArrowRight', {}, chip('C4')!)
    expect(chip('D4')!.getAttribute('aria-pressed')).toBe('true')
    await press('ArrowDown', {}, chip('D4')!)
    expect(chip('E4')!.getAttribute('aria-pressed')).toBe('true')
    await press('ArrowLeft', {}, chip('E4')!)
    await press('ArrowUp', {}, chip('D4')!)
    expect(chip('C4')!.getAttribute('aria-pressed')).toBe('true')
    await press('ArrowLeft', {}, chip('C4')!)
    expect(chip('C4')!.getAttribute('aria-pressed')).toBe('true')
  })

  it('does not take Delete or Ctrl+Z away from the title field', async () => {
    await show()
    await clickChip('E4')
    const title = field('Title')
    await press('Delete', {}, title)
    await press('z', { ctrlKey: true }, title)
    expect(chip('E4')).toBeDefined()
  })

  it('Next problem and Previous problem jump between unsure notes across lines, and wrap around', async () => {
    await show()
    await click('Next problem')
    expect(chip('D4')!.getAttribute('aria-pressed')).toBe('true')
    await click('Next problem')
    expect(host.querySelector('img')?.getAttribute('alt')).toBe('Line 2 of page 1')
    expect(chip('G4')!.getAttribute('aria-pressed')).toBe('true')
    await click('Next problem')
    expect(chip('B4')!.getAttribute('aria-pressed')).toBe('true')
    await click('Next problem')
    expect(host.querySelector('img')?.getAttribute('alt')).toBe('Line 1 of page 1')
    expect(chip('D4')!.getAttribute('aria-pressed')).toBe('true')
    await click('Previous problem')
    expect(host.querySelector('img')?.getAttribute('alt')).toBe('Line 2 of page 1')
    expect(chip('B4')!.getAttribute('aria-pressed')).toBe('true')
  })

  it('says all is checked and keeps the problem buttons off when no note is unsure', async () => {
    resultReply = {
      ok: true,
      running: false,
      result: {
        ...resultOf(),
        lines: [{ page: 1, line: 1, status: 'ok', reading: lineReading(1, ['C4', 'D4'], []), attempts: 1 }]
      }
    }
    await show()
    expect(text()).toContain('No notes to check')
    expect(disabled('Next problem')).toBe(true)
    expect(disabled('Previous problem')).toBe(true)
  })

  it('says 1 note to check in the singular', async () => {
    await show()
    await click('Next problem')
    await click('Semitone up')
    await click('Next problem')
    await click('Semitone up')
    expect(text()).toContain('1 note to check')
  })

  it('adds a note after the selected one, and selects it', async () => {
    await show()
    await clickChip('C4')
    await click('Add a note, bar 1')
    expect(chips().filter((c) => c.startsWith('C4'))).toHaveLength(2)
    expect(chips()).toHaveLength(6)
    const selected = host.querySelector('button[data-chip][aria-pressed="true"]')!
    expect(nameOf(selected)).toBe('C4, quarter note, right hand')
    await click('Undo')
    expect(chips()).toHaveLength(5)
  })

  it('adds a note to an empty selection at the end of the right hand in that bar', async () => {
    await show()
    await click('Add a note, bar 1')
    expect(chips()).toHaveLength(6)
    expect(nameOf(host.querySelector('button[data-chip][aria-pressed="true"]')!)).toBe('C4, quarter note, right hand')
  })

  it('saves the draft 500 ms after the last change, once', async () => {
    vi.useFakeTimers()
    await show()
    // The draft was built here, so it is saved as it is.
    await act(async () => {
      vi.advanceTimersByTime(499)
    })
    expect(saved).toHaveLength(0)
    await act(async () => {
      vi.advanceTimersByTime(1)
    })
    expect(saved).toHaveLength(1)

    await clickChip('D4')
    await click('Semitone up')
    await act(async () => {
      vi.advanceTimersByTime(400)
    })
    await click('Semitone up')
    await act(async () => {
      vi.advanceTimersByTime(499)
    })
    expect(saved).toHaveLength(1)
    await act(async () => {
      vi.advanceTimersByTime(1)
    })
    expect(saved).toHaveLength(2)
    // D4 went up two semitones, so there are now two E4 notes (64).
    expect(saved[1].song.notes.filter((n) => n.pitch === 64)).toHaveLength(2)
  })

  it('saves a change that is waiting when the screen closes', async () => {
    vi.useFakeTimers()
    await show()
    await act(async () => {
      vi.advanceTimersByTime(500)
    })
    await clickChip('D4')
    await click('Semitone up')
    expect(saved).toHaveLength(1)
    act(() => root.unmount())
    expect(saved).toHaveLength(2)
    root = createRoot(host)
  })

  it('opens the saved draft rather than building one again, and saves nothing until something changes', async () => {
    vi.useFakeTimers()
    const draft = buildDraft(READINGS, { id: SONG, title: 'My piece', fileName: 'My piece' })
    savedDraft = draft
    resultReply = { ok: true, result: null, running: false }
    await show()
    expect(chips()).toHaveLength(5)
    expect(field('Title').value).toBe('My piece')
    await act(async () => {
      vi.advanceTimersByTime(1000)
    })
    expect(saved).toHaveLength(0)
  })

  it('shows the title and composer as fields, and Save to my songs saves the draft first, then the song, then goes to the library', async () => {
    await show()
    await act(async () => type(field('Title'), 'Canon'))
    await act(async () => type(field('Composer'), 'Pachelbel'))
    await click('Save to my songs')
    expect(saved.at(-1)!.song.title).toBe('Canon')
    expect(reviewedCalls).toEqual([{ scanId: SCAN, title: 'Canon', composer: 'Pachelbel' }])
    expect(window.location.hash).toBe('#/')
  })

  it('keeps Bar on the screen and says why when the song could not be saved', async () => {
    reviewedReply = { ok: false, error: 'The song could not be saved.' }
    await show()
    await click('Save to my songs')
    expect(status()).toContain('The song could not be saved.')
    expect(window.location.hash).toBe(`#/scan/${SCAN}/review`)
  })

  it('does not save the song when the draft could not be saved', async () => {
    saveReply = { ok: false, error: 'The review could not be saved.' }
    await show()
    await click('Save to my songs')
    expect(status()).toContain('The review could not be saved.')
    expect(reviewedCalls).toEqual([])
  })

  it('has a way back to reading, and unsure notes do not block saving', async () => {
    await show()
    const back = [...host.querySelectorAll('a')].find((a) => a.textContent === 'Back to reading')
    expect(back?.getAttribute('href')).toBe(`#/scan/${SCAN}/read`)
    expect(disabled('Save to my songs')).toBe(false)
  })

  it('keeps saving when the title is cleared or only spaces: the draft gets the default title, the field keeps what Bar typed', async () => {
    vi.useFakeTimers()
    await show()
    await act(async () => {
      vi.advanceTimersByTime(500)
    })
    await act(async () => type(field('Title'), '   '))
    expect(field('Title').value).toBe('   ')
    await act(async () => {
      vi.advanceTimersByTime(500)
    })
    expect(saved).toHaveLength(2)
    expect(saved[1].song.title).toBe('Scanned sheet')
    await act(async () => type(field('Title'), ''))
    await click('Save to my songs')
    expect(reviewedCalls).toHaveLength(1)
    expect(window.location.hash).toBe('#/')
  })

  it('keeps the same page heading from loading to ready, so focus is not lost', async () => {
    let open!: () => void
    reviewGate = new Promise<void>((resolve) => (open = resolve))
    await show()
    const heading = host.querySelector('h1')!
    const main = host.querySelector('main')
    heading.tabIndex = -1
    heading.focus()
    expect(document.activeElement).toBe(heading)
    await act(async () => open())
    expect(host.querySelectorAll('main')).toHaveLength(1)
    expect(host.querySelectorAll('h1')).toHaveLength(1)
    expect(host.querySelector('main')).toBe(main)
    expect(host.querySelector('h1')).toBe(heading)
    expect(document.activeElement).toBe(heading)
  })

  it('keeps the same heading when nothing was read', async () => {
    resultReply = { ok: true, result: null, running: false }
    let open!: () => void
    reviewGate = new Promise<void>((resolve) => (open = resolve))
    await show()
    const heading = host.querySelector('h1')
    await act(async () => open())
    expect(host.querySelector('h1')).toBe(heading)
  })

  it('sends saves one after another, so an older failed save cannot overwrite a newer draft', async () => {
    vi.useFakeTimers()
    const gates: Array<(reply: ReviewSaveReply) => void> = []
    saveHandler = () => new Promise<ReviewSaveReply>((resolve) => gates.push(resolve))
    await show()
    await act(async () => {
      vi.advanceTimersByTime(500)
    })
    expect(gates).toHaveLength(1)
    await clickChip('D4')
    await click('Semitone up')
    await act(async () => {
      vi.advanceTimersByTime(500)
    })
    // The first save has not answered, so the second is not sent yet.
    expect(gates).toHaveLength(1)
    await act(async () => gates[0]({ ok: false, error: 'The review could not be saved.' }))
    expect(gates).toHaveLength(2)
    await act(async () => gates[1]({ ok: true }))
    // Nothing is left waiting: no third save, and the last one sent is the newest draft.
    await act(async () => {
      vi.advanceTimersByTime(2000)
    })
    expect(saved).toHaveLength(2)
    expect(saved[1].song.notes.filter((n) => n.pitch === 63)).toHaveLength(1)
  })

  it('saves a waiting change when the window is closing', async () => {
    vi.useFakeTimers()
    await show()
    await act(async () => {
      vi.advanceTimersByTime(500)
    })
    await clickChip('D4')
    await click('Semitone up')
    expect(saved).toHaveLength(1)
    await act(async () => {
      window.dispatchEvent(new Event('pagehide'))
    })
    expect(saved).toHaveLength(2)
    await clickChip('E4')
    await click('Semitone up')
    await act(async () => {
      window.dispatchEvent(new Event('beforeunload'))
    })
    expect(saved).toHaveLength(3)
  })
})
