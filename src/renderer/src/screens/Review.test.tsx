// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MidiEvent, MidiStatusReply, SongEvent } from '../../../shared/audio'
import { buildDraft, type Draft } from '../../../shared/review'
import type { LineReading } from '../../../shared/scanResult'
import type {
  ReviewReadReply,
  ReviewSaveReply,
  SaveReviewedReply,
  ScanResultFile,
  ScannerResultReply
} from '../../../shared/scans'
import type { VideoScanFrameReply } from '../../../shared/video'
import Review from './Review'

// A fake OpenSheetMusicDisplay for the staff under the picture: it keeps the music it was given and where
// each of its two cursors stands.
const osmd = vi.hoisted(() => ({
  xmls: [] as string[],
  failLoad: false,
  cursors: [] as Array<{ pos: number; shown: boolean; options: unknown }>,
  disposed: 0,
  instances: 0,
  gate: undefined as Promise<void> | undefined,
  drawings: 0,
  rules: [] as Array<Record<string, unknown>>
}))

vi.mock('opensheetmusicdisplay', () => {
  class FakeCursor {
    pos = 0
    shown = false
    cursorElement = undefined
    constructor(public options: unknown) {
      osmd.cursors.push(this as never)
    }
    show() {
      this.shown = true
    }
    hide() {
      this.shown = false
    }
    next() {
      this.pos++
    }
    reset() {
      this.pos = 0
    }
    Dispose() {
      osmd.disposed++
    }
  }
  class OpenSheetMusicDisplay {
    cursors: FakeCursor[]
    EngravingRules: Record<string, unknown> = {}
    host: HTMLElement
    constructor(host: HTMLElement, options: { cursorsOptions: unknown[] }) {
      this.host = host
      osmd.instances++
      osmd.rules.push(this.EngravingRules)
      this.cursors = options.cursorsOptions.map((o) => new FakeCursor(o))
    }
    get cursor() {
      return this.cursors[0]
    }
    async load(xml: string): Promise<void> {
      osmd.xmls.push(xml)
      await osmd.gate
      if (osmd.failLoad) throw new Error('bad')
    }
    render() {
      const svg = document.createElement('svg')
      svg.setAttribute('data-drawing', String(++osmd.drawings))
      this.host.append(svg)
    }
    clear() {}
  }
  return { OpenSheetMusicDisplay }
})

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const SCAN = '6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6'
const SONG = '11111111-1111-4111-8111-111111111111'

// One bar of four quarter notes for the right hand and a whole note for the left. `unsure` says which
// treble notes Claude was not sure about.
function lineReading(start: number, names: string[], unsure: number[], keyFifths = 0): LineReading {
  const bar = (number: number, items: LineReading['staves'][number]['measures'][number]['voices'][number]['items']) => ({
    number,
    voices: [{ voice: 1, items }]
  })
  return {
    clef: { treble: 'treble', bass: 'bass' },
    keyFifths,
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
let fromVideo: boolean
let saveReply: ReviewSaveReply
let reviewedReply: SaveReviewedReply
let reviewedCalls: Array<{ scanId: string; title: string; composer?: string }>
let lineImages: Array<[string, number, number]>
// The pictures of a video song: what was asked for, and what the fake answers.
let frameCalls: Array<{ scanId: string; beat: number }>
let frameReply: VideoScanFrameReply
let resultReply: ScannerResultReply
let reviewGate: Promise<void> | undefined
let saveHandler: ((draft: Draft) => Promise<ReviewSaveReply>) | undefined
// The fake piano and the fake engine song.
let midiListeners: Array<(events: MidiEvent[]) => void>
let midiSubscribes: number
let midiReply: MidiStatusReply
let songPlays: Array<{ events: SongEvent[]; fromMs: number }>
let songStops: number
let audioPhase: 'starting' | 'on' | 'off' | 'failed'
let songReply: { ok: true } | { ok: false; error: string }

beforeEach(() => {
  osmd.xmls = []
  osmd.failLoad = false
  osmd.cursors = []
  osmd.disposed = 0
  osmd.instances = 0
  osmd.gate = undefined
  osmd.drawings = 0
  osmd.rules = []
  saved = []
  savedDraft = null
  fromVideo = false
  reviewGate = undefined
  saveHandler = undefined
  midiListeners = []
  midiSubscribes = 0
  midiReply = { ok: true, status: { connected: true, portName: 'Yamaha P-121', localControl: 'off' } } as MidiStatusReply
  songPlays = []
  songStops = 0
  audioPhase = 'on'
  songReply = { ok: true }
  saveReply = { ok: true }
  reviewedReply = { ok: true, song: { id: SONG, title: 'x', noteCount: 1, level: 'full', groupId: SONG, kind: 'sheet' } }
  reviewedCalls = []
  lineImages = []
  frameCalls = []
  frameReply = { ok: false, error: 'The video picture is not available for this song.' }
  resultReply = { ok: true, result: resultOf(), running: false }
  window.location.hash = `#/scan/${SCAN}/review`
  URL.createObjectURL = () => `blob:fake-${Math.random()}`
  URL.revokeObjectURL = () => {}
  ;(window as unknown as { pianoLearner: unknown }).pianoLearner = {
    scans: {
      review: async (): Promise<ReviewReadReply> => {
        await reviewGate
        return { ok: true, draft: savedDraft, ...(fromVideo ? { video: true as const } : {}) }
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
    video: {
      details: () => Promise.resolve({ ok: true, details: null }),
      frameForScan: (input: { scanId: string; beat: number }) => {
        frameCalls.push(input)
        return Promise.resolve(frameReply)
      }
    },
    midi: {
      status: () => Promise.resolve(midiReply),
      onEvents: (callback: (events: MidiEvent[]) => void) => {
        midiSubscribes++
        midiListeners.push(callback)
        return () => {
          midiListeners = midiListeners.filter((l) => l !== callback)
        }
      }
    },
    audio: { state: () => Promise.resolve({ phase: audioPhase }) },
    song: {
      play: (events: SongEvent[], fromMs: number) => {
        songPlays.push({ events, fromMs })
        return Promise.resolve(songReply)
      },
      stop: () => {
        songStops++
        return Promise.resolve({ ok: true })
      }
    },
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
// The input inside the label whose visible words are `label`.
const field = (label: string): HTMLInputElement =>
  [...host.querySelectorAll('label')]
    .find((l) => l.querySelector('span')?.textContent === label)!
    .querySelector('input')!
const NAME_FIELD = 'Type a note name, then press Enter'

describe('Review screen', () => {
  it('builds a draft from what Claude read and lists the notes of line 1 bar by bar, right hand first', async () => {
    await show()
    expect(host.querySelector('h1')?.textContent).toBe('Check the notes')
    expect(chips()).toEqual([
      'C4, quarter note, right hand',
      'D4, quarter note, right hand, to check',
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
    expect(text()).toContain('Notes to check: 3')
  })

  it('shows the picture of the current line, and the line strip with a badge for the notes to check', async () => {
    await show()
    expect(lineImages).toEqual([[SCAN, 0, 0]])
    expect(host.querySelector('img')?.getAttribute('alt')).toBe('Line 1 of page 1')
    expect(button('Line 1 · 1 to check')?.getAttribute('aria-current')).toBe('true')
    expect(button('Line 2 · 2 to check')?.getAttribute('aria-current')).toBeNull()
    await click('Line 2 · 2 to check')
    expect(lineImages.at(-1)).toEqual([SCAN, 0, 1])
    expect(chips()[0]).toBe('G4, quarter note, right hand, to check')
    expect(host.querySelector('img')?.getAttribute('alt')).toBe('Line 2 of page 1')
  })

  it('says to read the music first when no line was read', async () => {
    resultReply = { ok: true, result: null, running: false }
    await show()
    expect(text()).toContain('No notes were read yet')
    expect(host.querySelector('ol[aria-label="Steps"]')?.textContent).not.toContain('done')
    const link = [...host.querySelectorAll('a')].find((a) => a.getAttribute('href') === `#/scan/${SCAN}/read`)
    expect(link).toBeDefined()
    expect(button('Save to your songs')).toBeUndefined()
  })

  it('selects a note on click and shows its editor; nothing is selected before', async () => {
    await show()
    expect(button('One key up')).toBeUndefined()
    await clickChip('D4')
    expect(chip('D4')!.getAttribute('aria-pressed')).toBe('true')
    expect(chip('C4')!.getAttribute('aria-pressed')).toBe('false')
    for (const name of ['One key up', 'One key down', 'Octave up (8 white keys)', 'Octave down (8 white keys)', 'Shorter', 'Longer', 'Delete note']) {
      expect(button(name), name).toBeDefined()
    }
    expect(button('Right hand')!.getAttribute('aria-pressed')).toBe('true')
    expect(button('Left hand')!.getAttribute('aria-pressed')).toBe('false')
  })

  it('changes the pitch, which clears the ?, and Undo and Redo bring it back and forth', async () => {
    await show()
    await clickChip('D4')
    await click('One key up')
    expect(chips()[1]).toBe('D♯4, quarter note, right hand')
    expect(text()).toContain('Notes to check: 2')
    expect(disabled('Redo')).toBe(true)
    await click('Undo')
    expect(chips()[1]).toBe('D4, quarter note, right hand, to check')
    expect(text()).toContain('Notes to check: 3')
    expect(disabled('Undo')).toBe(true)
    await click('Redo')
    expect(chips()[1]).toBe('D♯4, quarter note, right hand')
  })

  it('has octave buttons, and Ctrl+Z and Ctrl+Y as undo and redo', async () => {
    await show()
    await clickChip('D4')
    await click('Octave up (8 white keys)')
    expect(chips()[1]).toBe('D5, quarter note, right hand')
    await press('z', { ctrlKey: true })
    expect(chips()[1]).toBe('D4, quarter note, right hand, to check')
    await press('y', { ctrlKey: true })
    expect(chips()[1]).toBe('D5, quarter note, right hand')
    await press('z', { ctrlKey: true })
    await press('z', { ctrlKey: true, shiftKey: true })
    expect(chips()[1]).toBe('D5, quarter note, right hand')
  })

  it('sets the pitch from a typed name, and says so when the name is not a note', async () => {
    await show()
    await clickChip('D4')
    const input = field(NAME_FIELD)
    await act(async () => type(input, 'Bb3'))
    await press('Enter', {}, input)
    expect(chips()[1]).toBe('A♯3, quarter note, right hand')
    await act(async () => type(field(NAME_FIELD), 'H9'))
    await press('Enter', {}, field(NAME_FIELD))
    expect(status()).toContain('is not a note name')
    expect(chips()[1]).toBe('A♯3, quarter note, right hand')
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

  it('Next note to check and Previous note to check jump between unsure notes across lines, and wrap around', async () => {
    await show()
    await click('Next note to check')
    expect(chip('D4')!.getAttribute('aria-pressed')).toBe('true')
    await click('Next note to check')
    expect(host.querySelector('img')?.getAttribute('alt')).toBe('Line 2 of page 1')
    expect(chip('G4')!.getAttribute('aria-pressed')).toBe('true')
    await click('Next note to check')
    expect(chip('B4')!.getAttribute('aria-pressed')).toBe('true')
    await click('Next note to check')
    expect(host.querySelector('img')?.getAttribute('alt')).toBe('Line 1 of page 1')
    expect(chip('D4')!.getAttribute('aria-pressed')).toBe('true')
    await click('Previous note to check')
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
    expect(text()).toContain('Notes to check: 0')
    expect(disabled('Next note to check')).toBe(true)
    expect(disabled('Previous note to check')).toBe(true)
  })

  it('counts down to one note to check', async () => {
    await show()
    await click('Next note to check')
    await click('One key up')
    await click('Next note to check')
    await click('One key up')
    expect(text()).toContain('Notes to check: 1')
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
    await click('One key up')
    await act(async () => {
      vi.advanceTimersByTime(400)
    })
    await click('One key up')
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
    await click('One key up')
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

  it('shows the title and composer as fields, and Save to your songs saves the draft first, then the song, then goes to the library', async () => {
    await show()
    await act(async () => type(field('Title'), 'Canon'))
    await act(async () => type(field('Composer'), 'Pachelbel'))
    await click('Save to your songs')
    expect(saved.at(-1)!.song.title).toBe('Canon')
    expect(reviewedCalls).toEqual([{ scanId: SCAN, title: 'Canon', composer: 'Pachelbel' }])
    expect(window.location.hash).toBe('#/')
  })

  it('has the ink Save to your songs button at the top right too, and both save the same way', async () => {
    await show()
    const saves = [...host.querySelectorAll('button')].filter((b) => nameOf(b) === 'Save to your songs')
    expect(saves).toHaveLength(2)
    // The first is in the toolbar tools (beside the way back), the second ends the form.
    expect(saves[0].closest('main')?.contains(saves[0])).toBe(true)
    expect(saves[0].compareDocumentPosition(saves[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(saves[0].className).toBe('button')
    await act(async () => saves[0].click())
    expect(reviewedCalls).toHaveLength(1)
    expect(window.location.hash).toBe('#/')
  })

  it('has no Save button in the toolbar while there is nothing to save', async () => {
    resultReply = { ok: true, result: null, running: false }
    await show()
    expect(button('Save to your songs')).toBeUndefined()
  })

  it('keeps Bar on the screen and says why when the song could not be saved', async () => {
    reviewedReply = { ok: false, error: 'The song could not be saved.' }
    await show()
    await click('Save to your songs')
    expect(status()).toContain('The song could not be saved.')
    expect(window.location.hash).toBe(`#/scan/${SCAN}/review`)
  })

  it('does not save the song when the draft could not be saved', async () => {
    saveReply = { ok: false, error: 'The review could not be saved.' }
    await show()
    await click('Save to your songs')
    expect(status()).toContain('The review could not be saved.')
    expect(reviewedCalls).toEqual([])
  })

  it('has a way back to reading, and unsure notes do not block saving', async () => {
    await show()
    const back = [...host.querySelectorAll('a')].find((a) => a.textContent === 'Back to reading')
    expect(back?.getAttribute('href')).toBe(`#/scan/${SCAN}/read`)
    expect(disabled('Save to your songs')).toBe(false)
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
    await click('Save to your songs')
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
    await click('One key up')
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
    await click('One key up')
    expect(saved).toHaveLength(1)
    await act(async () => {
      window.dispatchEvent(new Event('pagehide'))
    })
    expect(saved).toHaveLength(2)
    await clickChip('E4')
    await click('One key up')
    await act(async () => {
      window.dispatchEvent(new Event('beforeunload'))
    })
    expect(saved).toHaveLength(3)
  })

  describe('Small fixes after the first review', () => {
    const keyOn = (note: number): MidiEvent => ({ kind: 'on', note, velocity: 80, timeUs: 0 })

    it('names black keys with flats when the song is in a flat key', async () => {
      resultReply = {
        ok: true,
        running: false,
        result: {
          ...resultOf(),
          lines: [{ page: 1, line: 1, status: 'ok', reading: lineReading(1, ['Bb4', 'D4'], [], -1), attempts: 1 }]
        }
      }
      await show()
      expect(chips()[0]).toBe('Bb4, quarter note, right hand')
      await clickChip('D4')
      await click('One key up')
      expect(chips()[1]).toBe('Eb4, quarter note, right hand')
      expect(field(NAME_FIELD).value).toBe('Eb4')
    })

    it('keeps sharps in a key without flats', async () => {
      await show()
      await clickChip('D4')
      await click('One key up')
      expect(chips()[1]).toBe('D♯4, quarter note, right hand')
    })

    it('shows the length of the selected note with its beats', async () => {
      await show()
      await clickChip('C4')
      expect(text()).toContain('Selected note: C4, quarter (1 beat), right hand')
    })

    it('labels the line tabs with words and explains the ? mark', async () => {
      await show()
      expect(button('Line 1 · 1 to check')).toBeDefined()
      expect(button('Line 2 · 2 to check')).toBeDefined()
      expect(text()).toContain('? = Claude Code was not sure about this note.')
    })

    it('groups the editor in rows Pitch, Length, Hand and Delete, with Delete alone', async () => {
      await show()
      await clickChip('C4')
      const rows = [...host.querySelectorAll('[aria-label="Edit the selected note"] [role="group"]')].map((g) =>
        g.getAttribute('aria-label')
      )
      expect(rows).toEqual(['Pitch', 'Length', 'Hand', 'Delete'])
      const deleteRow = host.querySelector('[role="group"][aria-label="Delete"]')!
      expect([...deleteRow.querySelectorAll('button')].map(nameOf)).toEqual(['Delete note'])
      expect(button('Octave down (8 white keys)')).toBeDefined()
      expect(button('One key down')).toBeDefined()
    })

    it('says Redid the change when Redo is used', async () => {
      await show()
      await clickChip('D4')
      await click('One key up')
      await click('Undo')
      await click('Redo')
      expect(status()).toBe('Redid the change.')
    })

    it('lets the note name field be named by its visible label only', async () => {
      await show()
      await clickChip('D4')
      expect(field(NAME_FIELD).getAttribute('aria-label')).toBeNull()
    })

    it('says which note Next note to check selected, in the status line', async () => {
      await show()
      await click('Next note to check')
      expect(status()).toBe('Line 1, bar 1: D4, quarter note, right hand, to check.')
      await click('Next note to check')
      expect(status()).toBe('Line 2, bar 2: G4, quarter note, right hand, to check.')
      await click('Previous note to check')
      expect(status()).toBe('Line 1, bar 1: D4, quarter note, right hand, to check.')
    })

    it('moves focus to the next note after Delete, so keyboard users are not lost', async () => {
      await show()
      await clickChip('E4')
      await click('Delete note')
      expect(document.activeElement).toBe(chip('F4'))
    })

    it('moves focus to the previous note after deleting the last one in the line', async () => {
      await show()
      await clickChip('C3')
      await press('Delete')
      expect(document.activeElement).toBe(chip('F4'))
    })

    it('moves focus to Add a note after the last note of the line is deleted', async () => {
      await show()
      await clickChip('C4')
      for (let i = 0; i < 5; i++) await press('Delete')
      expect(chips()).toHaveLength(0)
      expect(document.activeElement).toBe(button('Add a note, bar 1'))
    })

    it('subscribes to the piano once while waiting, however often the screen is drawn again', async () => {
      await show()
      await clickChip('D4')
      await click('Play the correct key')
      expect(midiSubscribes).toBe(1)
      await act(async () => {
        for (const listener of [...midiListeners]) listener([keyOn(10)])
      })
      await act(async () => {
        for (const listener of [...midiListeners]) listener([keyOn(10)])
      })
      expect(status()).toBeDefined()
      expect(midiSubscribes).toBe(1)
    })

    it('listens to the keyboard once, however often the screen is drawn again', async () => {
      const add = vi.spyOn(window, 'addEventListener')
      await show()
      await clickChip('D4')
      await click('One key up')
      await click('One key up')
      expect(add.mock.calls.filter(([type]) => type === 'keydown')).toHaveLength(1)
    })

    it('disables Play the correct key with a visible reason when there is no piano', async () => {
      midiReply = { ok: true, status: { connected: false } } as MidiStatusReply
      await show()
      await clickChip('D4')
      const play = button('Play the correct key')!
      expect(play.getAttribute('aria-disabled')).toBe('true')
      const reason = host.querySelector('[data-piano-note]')!
      expect(reason.textContent).toContain('Connect your piano and turn it on to use this.')
      expect(play.getAttribute('aria-describedby')).toBe(reason.id)
      await click('Play the correct key')
      expect(host.querySelector('[data-waiting]')?.textContent).toBe('')
      expect(midiListeners).toHaveLength(0)
    })

    it('leaves Play the correct key enabled with a piano', async () => {
      await show()
      await clickChip('D4')
      expect(button('Play the correct key')!.getAttribute('aria-disabled')).not.toBe('true')
    })

    it('cancels waiting with Esc even inside the note name field', async () => {
      await show()
      await clickChip('D4')
      await click('Play the correct key')
      expect(host.querySelector('[data-waiting]')?.textContent).toContain('Waiting for your key')
      await press('Escape', {}, field(NAME_FIELD))
      expect(host.querySelector('[data-waiting]')?.textContent).toBe('')
      expect(status()).toBe('Cancelled. The note was not changed.')
    })

    it('shows an empty title box asking for a name when the title is still the default', async () => {
      await show()
      expect(field('Title').value).toBe('')
      expect(field('Title').getAttribute('placeholder')).toBe('Name this song')
    })

    it('does not save again just because the default title shows as empty', async () => {
      vi.useFakeTimers()
      savedDraft = buildDraft(
        READINGS.map((r) => ({ page: r.page, line: r.line, reading: r.reading })),
        { id: crypto.randomUUID(), title: 'Scanned sheet', fileName: 'Scanned sheet' }
      )
      await show()
      await act(async () => {
        vi.advanceTimersByTime(2000)
      })
      expect(saved).toHaveLength(0)
    })
  })

  describe('a song read from a video', () => {
    const readHref = `#/scan/${SCAN}/read`
    const links = (): string[] => [...host.querySelectorAll('a')].map((a) => a.getAttribute('href') ?? '')

    beforeEach(() => {
      fromVideo = true
      savedDraft = buildDraft(READINGS, { id: SONG, title: 'My video tune', fileName: 'clip.mp4' })
      resultReply = { ok: true, result: null, running: false }
    })

    it('says in plain words that there is no video picture here, and does not ask for a sheet picture', async () => {
      await show()
      expect(text()).toContain('There is no picture here. The app keeps only the pictures you looked at before, not the whole video.')
      expect(text()).not.toContain('picture of the sheet')
      expect(host.querySelector('img')).toBeNull()
      expect(lineImages).toEqual([])
    })

    it('says "Opening the picture…" while the video picture loads', async () => {
      let answer: (reply: VideoScanFrameReply) => void = () => {}
      ;(window as unknown as { pianoLearner: { video: { frameForScan: () => Promise<VideoScanFrameReply> } } }).pianoLearner.video.frameForScan =
        () => new Promise((resolve) => (answer = resolve))
      await show()
      expect(text()).toContain('Opening the picture…')
      expect(text()).not.toContain('is not kept')
      await act(async () => {
        answer({ ok: false, error: 'gone' })
      })
      expect(text()).not.toContain('Opening the picture…')
      expect(text()).toContain('There is no picture here. The app keeps only the pictures you looked at before, not the whole video.')
    })

    it('still lets Bar edit the notes and save the song', async () => {
      await show()
      expect(chips()).toHaveLength(5)
      await clickChip('D4')
      expect(button('One key up')).toBeDefined()
      expect(disabled('Save to your songs')).toBe(false)
      await click('Save to your songs')
      expect(reviewedCalls).toEqual([{ scanId: SCAN, title: 'My video tune', composer: '' }])
    })

    it('says the notes came from the video, not from Claude Code', async () => {
      await show()
      expect(text()).toContain('The notes the app read from the video')
      expect(text()).not.toContain('What the video showed')
      expect(text()).toContain(
        '? = the app was not sure about this note. Its start or its length may be a little off, so check it against the video.'
      )
      expect(text()).not.toContain('Claude Code')
    })

    describe('the video picture of each line', () => {
      const FRAME: VideoScanFrameReply = { ok: true, data: new Uint8Array([255, 216, 255]), width: 640, height: 360, scale: 0.5, timeS: 72.4 }

      it('shows the video at the start of the line, with words for the picture, and says what to compare', async () => {
        frameReply = FRAME
        await show()
        expect(frameCalls).toEqual([{ scanId: SCAN, beat: savedDraft!.lines[0].startBeat }])
        const img = host.querySelector('img')
        expect(img?.getAttribute('alt')).toBe('The video at 1:12')
        expect(img?.getAttribute('loading')).toBe('lazy')
        expect(text()).toContain('This is the video at the start of this line. Compare it with the notes marked ?.')
        expect(lineImages).toEqual([])
      })

      it('asks for the picture of the line Bar moves to, once per line', async () => {
        frameReply = { ...FRAME, timeS: 5 }
        await show()
        await click('Line 2 · 2 to check')
        expect(frameCalls.map((c) => c.beat)).toEqual([savedDraft!.lines[0].startBeat, savedDraft!.lines[1].startBeat])
        expect(host.querySelector('img')?.getAttribute('alt')).toBe('The video at 0:05')
        await click('Line 1 · 1 to check')
        expect(frameCalls).toHaveLength(2)
        expect(host.querySelector('img')?.getAttribute('alt')).toBe('The video at 0:05')
      })

      it('shows the existing words and no picture or error when the video is not there any more', async () => {
        await show()
        expect(frameCalls).toHaveLength(1)
        expect(host.querySelector('img')).toBeNull()
        expect(text()).toContain('There is no picture here. The app keeps only the pictures you looked at before, not the whole video.')
        expect(text()).not.toContain('not available')
        expect(status()).toBe('')
      })

      it('shows no picture and no error when the picture cannot be asked for', async () => {
        ;(window as unknown as { pianoLearner: { video: { frameForScan: () => Promise<never> } } }).pianoLearner.video.frameForScan = () =>
          Promise.reject(new Error('gone'))
        vi.spyOn(console, 'error').mockImplementation(() => {})
        await show()
        expect(host.querySelector('img')).toBeNull()
        expect(chips()).toHaveLength(5)
      })

      it('does not ask for video pictures when the scan is not from a video', async () => {
        fromVideo = false
        frameReply = FRAME
        await show()
        expect(frameCalls).toEqual([])
      })
    })

    it('has no empty "Your song" heading', async () => {
      await show()
      expect([...host.querySelectorAll('h2')].map((h) => h.textContent)).not.toContain('Your song')
    })

    it('never links to reading the music again, and goes back to your songs instead', async () => {
      await show()
      expect(links()).not.toContain(readHref)
      expect(text()).not.toContain('Back to reading')
      const back = [...host.querySelectorAll('a')].find((a) => a.textContent === 'Back to your songs')
      expect(back?.getAttribute('href')).toBe('#/')
    })

    it('goes back to your songs, not to reading, when the notes could not be opened', async () => {
      savedDraft = null
      await show()
      expect(links()).not.toContain(readHref)
      expect([...host.querySelectorAll('a')].some((a) => a.textContent === 'Back to your songs')).toBe(true)
      expect(text()).not.toContain('Read the music first')
    })

    it('keeps the sheet picture and the reading links for a scan that is not from a video', async () => {
      fromVideo = false
      await show()
      expect(lineImages).toHaveLength(1)
      expect(links()).toContain(readHref)
      expect(text()).not.toContain('read from a video')
      expect(text()).toContain('What Claude Code read')
      expect(text()).toContain('? = Claude Code was not sure about this note.')
    })
  })

  describe('Play the correct key', () => {
    const keyOn = (note: number, kind: MidiEvent['kind'] = 'on'): MidiEvent => ({ kind, note, velocity: 80, timeUs: 0 })
    const emit = (events: MidiEvent[]) =>
      act(async () => {
        for (const listener of [...midiListeners]) listener(events)
      })
    const waitingText = (): string => host.querySelector('[data-waiting]')?.textContent ?? ''

    it('turns on a marked state "Waiting for your key", announced politely, and not by colour alone', async () => {
      await show()
      await clickChip('D4')
      expect(waitingText()).toBe('')
      expect(button('Play the correct key')!.getAttribute('aria-pressed')).toBe('false')
      await click('Play the correct key')
      expect(button('Play the correct key')!.getAttribute('aria-pressed')).toBe('true')
      expect(waitingText()).toContain('Waiting for your key')
      expect(host.querySelector('[data-waiting]')!.getAttribute('aria-live')).toBe('polite')
      expect(host.querySelector('[data-waiting]')!.getAttribute('role')).toBe('status')
      expect(midiListeners).toHaveLength(1)
    })

    it('replaces the pitch with the next key, leaves the mode and selects the next unsure note', async () => {
      await show()
      await clickChip('D4')
      await click('Play the correct key')
      await emit([keyOn(70)])
      await click('Line 1')
      expect(chips()[1]).toBe('A♯4, quarter note, right hand')
      expect(waitingText()).toBe('')
      expect(midiListeners).toHaveLength(0)
    })

    it('selects the next unsure note, even on the next line', async () => {
      await show()
      await clickChip('D4')
      await click('Play the correct key')
      await emit([keyOn(70)])
      expect(host.querySelector('img')?.getAttribute('alt')).toBe('Line 2 of page 1')
      expect(chip('G4')!.getAttribute('aria-pressed')).toBe('true')
      expect(button('Play the correct key')!.getAttribute('aria-pressed')).toBe('false')
    })

    it('can be undone like any other change', async () => {
      await show()
      await clickChip('D4')
      await click('Play the correct key')
      await emit([keyOn(70)])
      await click('Undo')
      await click('Line 1 · 1 to check')
      expect(chips()[1]).toBe('D4, quarter note, right hand, to check')
    })

    it('ignores key releases and the pedal and keeps waiting', async () => {
      await show()
      await clickChip('D4')
      await click('Play the correct key')
      await emit([keyOn(70, 'off'), { kind: 'sustain', note: 64, velocity: 127, down: true, timeUs: 0 }])
      expect(waitingText()).toContain('Waiting for your key')
      expect(chips()[1]).toBe('D4, quarter note, right hand, to check')
    })

    it('keeps waiting when the key is outside the notes a song can have', async () => {
      await show()
      await clickChip('D4')
      await click('Play the correct key')
      await emit([keyOn(10)])
      expect(waitingText()).toContain('Waiting for your key')
      expect(chips()[1]).toBe('D4, quarter note, right hand, to check')
    })

    it('takes only one key even when two arrive together', async () => {
      await show()
      await clickChip('D4')
      await click('Play the correct key')
      await emit([keyOn(70), keyOn(72)])
      await click('Line 1')
      expect(chips()[1]).toBe('A♯4, quarter note, right hand')
    })

    it('is cancelled by Esc, and by the button again', async () => {
      await show()
      await clickChip('D4')
      await click('Play the correct key')
      await press('Escape')
      expect(waitingText()).toBe('')
      expect(midiListeners).toHaveLength(0)
      expect(chips()[1]).toBe('D4, quarter note, right hand, to check')
      await click('Play the correct key')
      expect(waitingText()).toContain('Waiting for your key')
      await click('Play the correct key')
      expect(waitingText()).toBe('')
      expect(midiListeners).toHaveLength(0)
    })

    it('is cancelled by choosing another note', async () => {
      await show()
      await clickChip('D4')
      await click('Play the correct key')
      await clickChip('E4')
      expect(waitingText()).toBe('')
      expect(midiListeners).toHaveLength(0)
    })

    it('stops listening to the piano when the screen is left', async () => {
      await show()
      await clickChip('D4')
      await click('Play the correct key')
      expect(midiListeners).toHaveLength(1)
      act(() => root.unmount())
      expect(midiListeners).toHaveLength(0)
      root = createRoot(host)
    })

    it('says in plain words that no piano is connected, next to the button', async () => {
      midiReply = { ok: true, status: { connected: false } } as MidiStatusReply
      await show()
      await clickChip('D4')
      expect(host.querySelector('[data-piano-note]')?.textContent).toContain('Connect your piano and turn it on to use this')
    })

    it('says nothing about the piano when it is connected', async () => {
      await show()
      await clickChip('D4')
      expect(host.querySelector('[data-piano-note]')).toBeNull()
    })
  })

  describe('Listening', () => {
    const times = (events: SongEvent[]): number[] => events.filter((e) => e.on).map((e) => e.timeMs)

    it('plays the notes of this line from the start of the line', async () => {
      await show()
      await click('Listen to this line')
      expect(songPlays).toHaveLength(1)
      expect(songPlays[0].fromMs).toBe(0)
      expect(songPlays[0].events.filter((e) => e.on).map((e) => e.note)).toEqual([48, 60, 62, 64, 65])
      expect(times(songPlays[0].events)).toEqual([0, 0, 600, 1200, 1800])
      expect(button('Stop')).toBeDefined()
    })

    it('plays line 2 starting at its own start, not after line 1', async () => {
      await show()
      await click('Line 2 · 2 to check')
      await click('Listen to this line')
      expect(times(songPlays[0].events)).toEqual([0, 0, 600, 1200, 1800])
      expect(songPlays[0].events.filter((e) => e.on).map((e) => e.note)).toEqual([48, 67, 69, 71, 72])
    })

    it('plays the whole song with the changes made so far', async () => {
      await show()
      await clickChip('D4')
      await click('One key up')
      await click('Listen to the whole song')
      const ons = songPlays[0].events.filter((e) => e.on)
      expect(ons).toHaveLength(10)
      expect(ons.map((e) => e.note)).toContain(63)
      expect(ons.map((e) => e.note)).not.toContain(62)
      expect(Math.max(...times(songPlays[0].events))).toBe(4200)
    })

    it('stops with Stop, and stops when the screen is left', async () => {
      await show()
      await click('Listen to the whole song')
      const before = songStops
      await click('Stop')
      expect(songStops).toBe(before + 1)
      await click('Listen to this line')
      const mid = songStops
      act(() => root.unmount())
      expect(songStops).toBeGreaterThan(mid)
      root = createRoot(host)
    })

    it('has a Listen to this bar button in every bar box that plays only that bar, from its start', async () => {
      await show()
      expect(button('Listen to this bar, bar 1')).toBeDefined()
      await click('Line 2 · 2 to check')
      await click('Listen to this bar, bar 2')
      expect(songPlays).toHaveLength(1)
      expect(songPlays[0].fromMs).toBe(0)
      expect(songPlays[0].events.filter((e) => e.on).map((e) => e.note)).toEqual([48, 67, 69, 71, 72])
      expect(status()).toBe('Playing bar 2.')
      expect(button('Listen to this bar, bar 2')!.getAttribute('aria-pressed')).toBe('true')
    })
  })

  describe('Play-along marks', () => {
    const marked = (): string[] =>
      [...host.querySelectorAll('button[data-chip][data-sounding]')].map((b) => b.getAttribute('data-note-id') ?? '')
    const barBox = (n: number): Element => host.querySelector(`section[aria-label="Bar ${n}"]`)!
    const advance = (ms: number) =>
      act(async () => {
        await vi.advanceTimersByTimeAsync(ms)
      })

    // Starts a listen with fake timers: the clock starts when the engine answers.
    async function listen(name: string) {
      vi.useFakeTimers()
      await show()
      await click(name)
      await advance(0)
    }

    it('marks the chip that sounds and its bar box with a symbol as well as an outline, and moves on', async () => {
      await listen('Listen to this line')
      await advance(700)
      const names = marked().map((id) => nameOf(host.querySelector(`[data-note-id="${id}"]`)!))
      // Beat 1.17: D4 (second quarter) and the held whole note C3 sound. C4 has ended.
      expect(names.sort()).toEqual(['C3, whole note, left hand', 'D4, quarter note, right hand, to check'])
      const d4 = chip('D4')!
      expect(d4.querySelector('[data-sounding-mark]')?.textContent).toBe('▶')
      expect(d4.querySelector('[data-sounding-mark]')?.getAttribute('aria-hidden')).toBe('true')
      expect(chip('C4')!.hasAttribute('data-sounding')).toBe(false)
      expect(barBox(1).hasAttribute('data-sounding')).toBe(true)
      await advance(600)
      expect(chip('E4')!.hasAttribute('data-sounding')).toBe(true)
      expect(chip('D4')!.hasAttribute('data-sounding')).toBe(false)
    })

    it('does not announce the notes: the status line stays the same and the chip names do not change', async () => {
      await listen('Listen to this line')
      const before = status()
      const label = nameOf(chip('D4')!)
      await advance(700)
      expect(status()).toBe(before)
      expect(nameOf(chip('D4')!)).toBe(label)
      expect(host.querySelectorAll('[aria-live] [data-sounding]')).toHaveLength(0)
    })

    it('is not the selected look: selecting stays separate from sounding', async () => {
      await listen('Listen to this line')
      await clickChip('C4')
      await advance(700)
      expect(chip('C4')!.getAttribute('aria-pressed')).toBe('true')
      expect(chip('C4')!.hasAttribute('data-sounding')).toBe(false)
      expect(chip('D4')!.getAttribute('aria-pressed')).toBe('false')
      expect(chip('D4')!.hasAttribute('data-sounding')).toBe(true)
    })

    it('clears the marks when it stops, and when the song ends', async () => {
      await listen('Listen to this line')
      await advance(700)
      await click('Stop')
      expect(marked()).toEqual([])
      expect(barBox(1).hasAttribute('data-sounding')).toBe(false)
      await click('Listen to this line')
      await advance(0)
      await advance(700)
      expect(marked().length).toBeGreaterThan(0)
      await advance(4000)
      expect(marked()).toEqual([])
    })

    it('follows the whole song to the next line', async () => {
      await listen('Listen to the whole song')
      await advance(2500)
      expect(button('Line 2 · 2 to check')?.getAttribute('aria-current')).toBe('true')
      expect(chip('G4')!.hasAttribute('data-sounding')).toBe(true)
      expect(barBox(2).hasAttribute('data-sounding')).toBe(true)
    })

    it('scrolls the sounding bar into view, smoothly unless the user wants less motion', async () => {
      const scroll = vi.fn()
      Element.prototype.scrollIntoView = scroll
      window.matchMedia = ((query: string) => ({ matches: false, media: query })) as typeof window.matchMedia
      await listen('Listen to this line')
      await advance(700)
      expect(scroll).toHaveBeenCalled()
      expect(scroll.mock.calls[0][0]).toMatchObject({ behavior: 'smooth' })
      await click('Stop')
      scroll.mockClear()
      window.matchMedia = ((query: string) => ({ matches: true, media: query })) as typeof window.matchMedia
      await click('Listen to this line')
      await advance(0)
      await advance(700)
      expect(scroll.mock.calls[0][0]).toMatchObject({ behavior: 'auto' })
    })
  })

  describe('Staff of the line', () => {
    const staff = (): HTMLElement | null => host.querySelector('[data-line-staff]')
    const settle = () =>
      act(async () => {
        await vi.advanceTimersByTimeAsync(400)
      })

    it('draws only the notes of the current line, under the picture, with a name and a text pointer to the chips', async () => {
      vi.useFakeTimers()
      await show()
      await settle()
      expect(staff()?.getAttribute('role')).toBe('img')
      expect(staff()?.getAttribute('aria-label')).toContain('Line 1')
      expect(osmd.xmls).toHaveLength(1)
      expect(osmd.xmls[0]).toContain('<step>C</step>')
      expect(osmd.xmls[0]).not.toContain('<step>G</step>')
      await click('Line 2 · 2 to check')
      await settle()
      expect(osmd.xmls.at(-1)).toContain('<step>G</step>')
      expect(staff()?.getAttribute('aria-label')).toContain('Line 2')
    })

    it('numbers the bars of the staff like the Bar boxes, and leaves the tempo mark out', async () => {
      vi.useFakeTimers()
      await show()
      await settle()
      expect(osmd.xmls[0]).toContain('<measure number="1"')
      expect(osmd.xmls[0]).not.toContain('<sound tempo')
      await click('Line 2 · 2 to check')
      await settle()
      expect(osmd.xmls.at(-1)).toContain('<measure number="2"')
      expect(osmd.xmls.at(-1)).not.toContain('<measure number="1"')
      expect(osmd.xmls.at(-1)).not.toContain('<sound tempo')
      expect(host.querySelector('section[data-bar="1"]')?.getAttribute('aria-label')).toBe('Bar 2')
    })

    it('writes the number of every bar, not only every second one', async () => {
      vi.useFakeTimers()
      await show()
      await settle()
      expect(osmd.rules.at(-1)?.MeasureNumberLabelOffset).toBe(1)
    })

    it('takes the old drawing away when the new one cannot be drawn', async () => {
      vi.useFakeTimers()
      await show()
      await settle()
      expect(host.querySelectorAll('[data-line-staff] svg')).toHaveLength(1)
      osmd.failLoad = true
      await clickChip('D4')
      await click('One key up')
      await settle()
      expect(host.querySelectorAll('[data-line-staff] svg')).toHaveLength(0)
      expect(text()).toContain('The notes could not be drawn as a staff.')
    })

    it('does not put marks on the old line while the new line is still being drawn', async () => {
      vi.useFakeTimers()
      await show()
      await settle()
      const old = osmd.cursors.slice(-2)
      let open!: () => void
      osmd.gate = new Promise<void>((resolve) => (open = resolve))
      // Jumps to the first note to check on line 2 and selects it, while line 1 is still the drawing on screen.
      await click('Next note to check')
      await click('Next note to check')
      await settle()
      expect(button('Line 2 · 2 to check')?.getAttribute('aria-current')).toBe('true')
      expect(old[0].shown).toBe(false)
      expect(old[1].shown).toBe(false)
      open()
      await settle()
      const now = osmd.cursors.slice(-2)
      expect(now[0].shown).toBe(true)
    })

    it('draws again, after a short wait, when a note changes', async () => {
      vi.useFakeTimers()
      await show()
      await settle()
      const before = osmd.xmls.length
      await clickChip('D4')
      await click('One key up')
      expect(osmd.xmls).toHaveLength(before)
      await settle()
      expect(osmd.xmls).toHaveLength(before + 1)
      expect(osmd.xmls.at(-1)).toContain('<alter>1</alter>')
    })

    it('marks the selected note on the staff with a cursor on its step', async () => {
      vi.useFakeTimers()
      await show()
      await settle()
      const [selectedCursor] = osmd.cursors.slice(-2)
      expect(selectedCursor.shown).toBe(false)
      await clickChip('E4')
      await settle()
      const now = osmd.cursors.slice(-2)[0]
      expect(now.shown).toBe(true)
      expect(now.pos).toBe(2)
    })

    it('marks the sounding note on its own cursor while the line plays', async () => {
      vi.useFakeTimers()
      await show()
      await settle()
      await click('Listen to this line')
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1300)
      })
      const sounding = osmd.cursors.slice(-2)[1]
      expect(sounding.shown).toBe(true)
      expect(sounding.pos).toBe(2)
      await click('Stop')
      expect(osmd.cursors.slice(-2)[1].shown).toBe(false)
    })

    it('says so, and keeps the rest of the screen, when the staff cannot be drawn', async () => {
      vi.useFakeTimers()
      osmd.failLoad = true
      await show()
      await settle()
      expect(text()).toContain('The notes could not be drawn as a staff.')
      expect(chips()).toHaveLength(5)
    })

    it('keeps the old drawing in place until the new one is ready, so nothing jumps', async () => {
      vi.useFakeTimers()
      await show()
      await settle()
      const drawings = (): string[] => [...host.querySelectorAll('[data-line-staff] svg')].map((e) => e.getAttribute('data-drawing')!)
      expect(drawings()).toEqual(['1'])
      let open!: () => void
      osmd.gate = new Promise<void>((resolve) => (open = resolve))
      await clickChip('D4')
      await click('One key up')
      await settle()
      // The new music is being made; the old picture is still there, and no "Drawing" words push it down.
      expect(drawings()).toEqual(['1'])
      expect(text()).not.toContain('Drawing the notes')
      open()
      await settle()
      expect(drawings()).toEqual(['2'])
    })

    it('says there is nothing to draw, instead of drawing forever, when the line has no bars', async () => {
      vi.useFakeTimers()
      const base = buildDraft(READINGS, { id: SONG, title: 'x', fileName: 'x' })
      savedDraft = { ...base, lines: [{ ...base.lines[0], firstMeasure: 5, lastMeasure: 5 }, base.lines[1]] }
      await show()
      await settle()
      expect(text()).toContain('No notes to draw on this line.')
      expect(text()).not.toContain('Drawing the notes')
    })

    it('removes its cursors when it leaves', async () => {
      vi.useFakeTimers()
      await show()
      await settle()
      act(() => root.unmount())
      expect(osmd.disposed).toBeGreaterThan(0)
      root = createRoot(host)
    })
  })

  describe('The sticky editor', () => {
    let resizeCallback: (() => void) | undefined
    let editorHeight = 300
    let wide = true
    const pad = (): string => document.documentElement.style.getPropertyValue('--review-editor-height')

    beforeEach(() => {
      resizeCallback = undefined
      editorHeight = 300
      wide = true
      ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
        constructor(callback: () => void) {
          resizeCallback = callback
        }
        observe() {}
        disconnect() {}
      }
      window.matchMedia = ((query: string) => ({ matches: wide && query.includes('min-width'), media: query })) as typeof window.matchMedia
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        const height = this.hasAttribute('data-editor-slot') ? editorHeight : 0
        return { height, width: 100, top: 0, left: 0, right: 100, bottom: height, x: 0, y: 0, toJSON: () => ({}) }
      })
    })
    afterEach(() => {
      delete (globalThis as { ResizeObserver?: unknown }).ResizeObserver
      document.documentElement.style.removeProperty('--review-editor-height')
    })

    it('keeps room at the top of the page the height of the editor, so a chip is never scrolled under it', async () => {
      await show()
      expect(pad()).toBe('300px')
      expect(document.documentElement.hasAttribute('data-review-editor')).toBe(true)
      await clickChip('E4')
      editorHeight = 515
      act(() => resizeCallback?.())
      expect(pad()).toBe('515px')
    })

    it('keeps no room when the editor is not stuck to the top (narrow screens), and gives it back on leaving', async () => {
      wide = false
      await show()
      expect(pad()).toBe('0px')
      wide = true
      act(() => resizeCallback?.())
      expect(pad()).toBe('300px')
      act(() => root.unmount())
      expect(pad()).toBe('')
      expect(document.documentElement.hasAttribute('data-review-editor')).toBe(false)
      root = createRoot(host)
    })
  })

  describe('Listening, errors', () => {

    it('says why when the sound is off, and plays nothing', async () => {
      audioPhase = 'off'
      await show()
      await click('Listen to this line')
      expect(songPlays).toHaveLength(0)
      expect(status()).toContain('Sound is off')
    })

    it('says why when the engine could not play the song', async () => {
      songReply = { ok: false, error: 'The engine is busy.' }
      await show()
      await click('Listen to this line')
      expect(status()).toContain('The engine is busy.')
    })
  })
})
