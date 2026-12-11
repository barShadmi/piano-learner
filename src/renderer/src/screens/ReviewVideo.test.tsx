// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Draft } from '../../../shared/review'
import type { ReviewReadReply, ReviewSaveReply } from '../../../shared/scans'
import type { VideoDetails, VideoDetailsReply, VideoScanFrameReply, VideoSettingsInput } from '../../../shared/video'
import { runVideoDraft } from '../../../shared/videoDraft'
import { messyNotes, scanNotes } from '../../../shared/videoFixtures'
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

// The review of a song read from a video, with the notes the scan found kept beside the draft: the song settings,
// the spelling of black keys, and the picture of the video with its key names and nudges.
const SCAN = '6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6'
const SONG = '11111111-1111-4111-8111-111111111111'
const BASE = { id: SONG, title: 'My video tune', source: { kind: 'video' as const, fileName: 'clip.mp4' } }
const CALIBRATION = {
  keyboard: { left: 20, right: 1260, top: 300, bottom: 360 },
  firstPitch: 36,
  lastPitch: 96,
  hands: { right: [255, 128, 0] as [number, number, number], left: [0, 128, 255] as [number, number, number] }
}
const FRAME: VideoScanFrameReply = { ok: true, data: new Uint8Array([255, 216, 255]), width: 640, height: 180, scale: 0.5, timeS: 72.4 }

let root: Root
let host: HTMLElement
let notes = scanNotes()
let details: VideoDetails | null
let savedDraft: Draft
let sentDrafts: Draft[]
let settingsSaved: VideoSettingsInput[]
let frameCalls: Array<{ scanId: string; beat: number }>
let frameReply: VideoScanFrameReply
let settingsGate: Promise<void> | undefined

function startWith(songNotes = scanNotes(), settings = {}): void {
  notes = songNotes
  const run = runVideoDraft(notes, BASE, settings)
  savedDraft = run.draft
  details = { notes, startS: run.result.startS, bpm: run.bpm, calibration: CALIBRATION, settings }
}

beforeEach(() => {
  osmd.xmls = []
  osmd.failLoad = false
  osmd.cursors = []
  osmd.disposed = 0
  osmd.instances = 0
  osmd.gate = undefined
  osmd.drawings = 0
  osmd.rules = []
  settingsSaved = []
  sentDrafts = []
  frameCalls = []
  frameReply = FRAME
  settingsGate = undefined
  startWith()
  window.location.hash = `#/scan/${SCAN}/review`
  URL.createObjectURL = () => `blob:fake-${Math.random()}`
  URL.revokeObjectURL = () => {}
  ;(window as unknown as { pianoLearner: unknown }).pianoLearner = {
    scans: {
      review: async (): Promise<ReviewReadReply> => ({ ok: true, draft: savedDraft, video: true }),
      saveReview: (_scanId: string, draft: Draft): Promise<ReviewSaveReply> => {
        sentDrafts.push(draft)
        return Promise.resolve({ ok: true })
      },
      lineImage: () => Promise.resolve({ ok: false, error: 'no' })
    },
    scanner: { result: () => Promise.resolve({ ok: true, result: null, running: false }) },
    video: {
      details: (): Promise<VideoDetailsReply> => Promise.resolve({ ok: true, details }),
      saveSettings: async (input: VideoSettingsInput) => {
        await settingsGate
        settingsSaved.push(input)
        return { ok: true }
      },
      frameForScan: (input: { scanId: string; beat: number }) => {
        frameCalls.push(input)
        return Promise.resolve(frameReply)
      }
    },
    midi: { status: () => Promise.resolve({ ok: true, status: { connected: true, portName: 'P-121', localControl: 'off' } }), onEvents: () => () => {} },
    audio: { state: () => Promise.resolve({ phase: 'on' }) },
    song: { play: () => Promise.resolve({ ok: true }), stop: () => Promise.resolve({ ok: true }) },
    songs: { saveReviewed: () => Promise.resolve({ ok: true }) }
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
    root.render(<Review scanId={SCAN} />)
  })
}

const text = (): string => host.textContent ?? ''
// The tick on a pressed button is hidden from screen readers, so it is not part of the name.
const nameOf = (el: Element): string => el.getAttribute('aria-label') ?? (el.textContent ?? '').replace(/^✓/, '')
const button = (name: string): HTMLButtonElement | undefined => [...host.querySelectorAll('button')].find((b) => nameOf(b) === name)
const click = (name: string) =>
  act(async () => {
    button(name)?.click()
  })
const chips = (): string[] => [...host.querySelectorAll('button[data-chip]')].map(nameOf)
const chip = (start: string): HTMLButtonElement | undefined =>
  [...host.querySelectorAll<HTMLButtonElement>('button[data-chip]')].find((b) => nameOf(b).startsWith(start))
// What the picture buttons said, in the status line right under them.
const pictureSaid = (): string =>
  host.querySelector('[aria-label="Move the picture in time"] + p[role="status"]')?.textContent ?? ''
const status = (): string => host.querySelector('p[role="status"]')?.textContent ?? ''
const select = (label: string): HTMLSelectElement =>
  [...host.querySelectorAll('label')].find((l) => l.querySelector('span')?.textContent === label)!.querySelector('select')!
const choose = (el: HTMLSelectElement, value: string) =>
  act(async () => {
    el.value = value
    el.dispatchEvent(new Event('change', { bubbles: true }))
  })
const lineButton = (n: number): HTMLButtonElement | undefined =>
  [...host.querySelectorAll<HTMLButtonElement>('nav[aria-label="Lines"] button')].find((b) => (b.textContent ?? '').startsWith(`Line ${n}`))
const lastSettings = (): VideoSettingsInput | undefined => settingsSaved.at(-1)
const settingsBox = (): Element | null => host.querySelector('[aria-labelledby="song-settings-title"]')
// "100 beats a minute", with "(not sure)" when the box says so.
const speedText = (): string => {
  const words = settingsBox()?.querySelector('[aria-label="Note lengths"] p')?.textContent ?? ''
  const found = /(\d+) beats a minute(, not sure)?/.exec(words)
  return found ? `${found[1]} beats a minute${found[2] ? ' (not sure)' : ''}` : words
}
// What the settings box said after the last change.
const said = (): string => settingsBox()?.querySelector('[role="status"]')?.textContent ?? ''

describe('Song settings in the review of a video song', () => {
  it('shows the settings the app found, with labelled controls', async () => {
    await show()
    expect(settingsBox()).not.toBeNull()
    expect(host.querySelector('#song-settings-title')?.textContent).toBe('Song settings: quarter note 0.6 s, 4 beats a bar, no pickup, F major or D minor, 1 flat')
    expect(speedText()).toBe('100 beats a minute')
    expect(button('4 beats (4/4)')?.getAttribute('aria-pressed')).toBe('true')
    expect(select('Notes before bar 1 (pickup)').value).toBe('0')
    // The app heard a B flat in the tune, so it guessed F major (one flat).
    expect(select('Key').value).toBe('-1')
    expect(button("Use the app's guess")?.getAttribute('aria-disabled')).toBe('true')
  })

  it('is not shown for a song with no kept notes, or when the details cannot be read', async () => {
    details = null
    await show()
    expect(settingsBox()).toBeNull()
    expect(chips().length).toBeGreaterThan(0)
  })

  it('is not shown when the details are an empty list of notes (an old scan)', async () => {
    details = { ...details!, notes: [] }
    await show()
    expect(settingsBox()).toBeNull()
  })

  it('is not shown when asking for the details fails, and the notes can still be edited', async () => {
    ;(window as unknown as { pianoLearner: { video: { details: () => Promise<never> } } }).pianoLearner.video.details = () => Promise.reject(new Error('gone'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await show()
    expect(settingsBox()).toBeNull()
    expect(chips().length).toBeGreaterThan(0)
  })

  describe('undo and redo with fewer lines', () => {
    it('keep a line on the screen when the line that was shown is gone', async () => {
      await show()
      await click('Make notes twice as long')
      const lines = host.querySelectorAll('nav[aria-label="Lines"] button').length
      await act(async () => lineButton(lines)?.click())
      await click('Undo')
      const now = host.querySelectorAll('nav[aria-label="Lines"] button').length
      expect(now).toBeLessThan(lines)
      expect(host.querySelectorAll('button[data-chip]').length).toBeGreaterThan(0)
      expect(lineButton(now)?.getAttribute('aria-current')).toBe('true')
      expect(host.querySelector('img')).not.toBeNull()
      await act(async () => lineButton(now)?.click())
      await click('Redo')
      expect(host.querySelectorAll('button[data-chip]').length).toBeGreaterThan(0)
    })
  })

  describe('speed', () => {
    it('Make notes twice as long makes the notes again at twice the speed number, keeps it, and says so', async () => {
      await show()
      const before = chips()
      await click('Make notes twice as long')
      expect(speedText()).toBe('200 beats a minute')
      expect(lastSettings()).toMatchObject({ scanId: SCAN, settings: { bpm: 200 }, bpm: 200 })
      expect(lastSettings()?.startS).toBeCloseTo(runVideoDraft(notes, BASE, { bpm: 200 }).result.startS, 9)
      expect(said()).toBe('Notes are now twice as long.')
      expect(status()).toBe('')
      expect(chips()).not.toEqual(before)
      expect(button("Use the app's guess")?.getAttribute('aria-disabled')).not.toBe('true')
    })

    it('Make notes half as long halves it', async () => {
      await show()
      await click('Make notes half as long')
      expect(speedText()).toBe('50 beats a minute')
      expect(said()).toBe('Notes are now half as long.')
      expect(lastSettings()?.settings).toEqual({ bpm: 50 })
    })

    it('Undo brings back the speed together with the notes, and the old settings are kept again', async () => {
      await show()
      const before = chips()
      await click('Make notes twice as long')
      await click('Undo')
      expect(said()).toBe('')
      expect(speedText()).toBe('100 beats a minute')
      expect(chips()).toEqual(before)
      expect(lastSettings()).toMatchObject({ settings: {}, bpm: 100 })
      await click('Redo')
      expect(speedText()).toBe('200 beats a minute')
      expect(lastSettings()?.settings).toEqual({ bpm: 200 })
    })
  })

  describe('bar length, pickup and key', () => {
    it('3/4 makes bars of three beats and keeps the choice', async () => {
      await show()
      const lines = host.querySelectorAll('nav[aria-label="Lines"] button').length
      await click('3 beats (3/4)')
      expect(button('3 beats (3/4)')?.getAttribute('aria-pressed')).toBe('true')
      expect(button('4 beats (4/4)')?.getAttribute('aria-pressed')).toBe('false')
      expect(lastSettings()?.settings).toEqual({ beatsPerBar: 3 })
      expect(said()).toBe('Bars now have 3 beats.')
      // Eight bars of 4/4 are 32 beats: in 3/4 that needs more bars, so more lines.
      expect(host.querySelectorAll('nav[aria-label="Lines"] button').length).toBeGreaterThan(lines)
    })

    it('a pickup moves the notes in the bars, says it in words and keeps the choice', async () => {
      await show()
      await choose(select('Notes before bar 1 (pickup)'), '8')
      expect(select('Notes before bar 1 (pickup)').value).toBe('8')
      expect(lastSettings()?.settings).toEqual({ pickup: 8 })
      expect(said()).toBe('Pickup is now 2 beats.')
    })

    it('a key names it in words and keeps the choice, and keeps the notes Bar changed', async () => {
      await show()
      await act(async () => chip('C5')?.click())
      await click('One key up')
      const edited = chips()
      expect(edited.some((c) => c.startsWith('C♯5') || c.startsWith('Db5'))).toBe(true)
      await choose(select('Key'), '-2')
      expect(lastSettings()?.settings).toEqual({ keyFifths: -2 })
      expect(said()).toBe('Key is now B♭ major or G minor, 2 flats.')
      expect(host.querySelector('[role="alert"]')).toBeNull()
      // The edit is still there; only the black key's name follows the key.
      expect(chips().some((c) => c.startsWith('Db5'))).toBe(true)
    })

    it('says a choice that changes nothing, with no new run', async () => {
      await show()
      await choose(select('Notes before bar 1 (pickup)'), '0')
      expect(settingsSaved).toEqual([])
    })
  })

  describe('use the app\'s guess', () => {
    it('puts every choice back, and Undo brings the choices back', async () => {
      await show()
      await click('Make notes twice as long')
      await click('3 beats (3/4)')
      await click("Use the app's guess")
      expect(speedText()).toBe('100 beats a minute')
      expect(button('4 beats (4/4)')?.getAttribute('aria-pressed')).toBe('true')
      expect(lastSettings()?.settings).toEqual({})
      expect(said()).toBe("Using the app's guess again.")
      expect(button("Use the app's guess")?.getAttribute('aria-disabled')).toBe('true')
      await click('Undo')
      expect(speedText()).toBe('200 beats a minute')
      expect(lastSettings()?.settings).toEqual({ bpm: 200, beatsPerBar: 3 })
    })
  })

  describe('notes Bar changed by hand', () => {
    const edit = async (): Promise<void> => {
      await act(async () => chip('C5')?.click())
      await click('One key up')
    }

    it('asks before dropping them, and Keep my changes leaves everything as it was', async () => {
      await show()
      await edit()
      const edited = chips()
      await click('Make notes twice as long')
      expect(host.querySelector('[role="alert"]')?.textContent).toContain('You changed some notes by hand.')
      expect(settingsSaved).toEqual([])
      expect(chips()).toEqual(edited)
      await click('Keep my changes')
      expect(host.querySelector('[role="alert"]')).toBeNull()
      expect(chips()).toEqual(edited)
      expect(speedText()).toBe('100 beats a minute')
    })

    it('Keep my changes puts focus back on the control that started the change', async () => {
      await show()
      await edit()
      const starter = button('Make notes twice as long')!
      await act(async () => starter.focus())
      await click('Make notes twice as long')
      expect(document.activeElement).toBe(button('Keep my changes'))
      await click('Keep my changes')
      expect(document.activeElement).toBe(starter)
    })

    it('Change and drop my changes puts focus back on the control that started the change', async () => {
      await show()
      await edit()
      const starter = button('Make notes twice as long')!
      await act(async () => starter.focus())
      await click('Make notes twice as long')
      await click('Change and drop my changes')
      expect(document.activeElement).toBe(starter)
    })

    it('Change and drop my changes makes the notes again, and Undo brings the edits back', async () => {
      await show()
      await edit()
      const edited = chips()
      await click('Make notes twice as long')
      await click('Change and drop my changes')
      expect(host.querySelector('[role="alert"]')).toBeNull()
      expect(speedText()).toBe('200 beats a minute')
      expect(lastSettings()?.settings).toEqual({ bpm: 200 })
      expect(chips()).not.toEqual(edited)
      await click('Undo')
      expect(chips()).toEqual(edited)
      expect(speedText()).toBe('100 beats a minute')
    })

    it('does not ask when nothing was changed by hand', async () => {
      await show()
      await click('Make notes twice as long')
      expect(host.querySelector('[role="alert"]')).toBeNull()
    })

    it('does not ask again after the edits were undone', async () => {
      await show()
      await edit()
      await click('Undo')
      await click('Make notes twice as long')
      expect(host.querySelector('[role="alert"]')).toBeNull()
    })

    it('asks after a restart too, when the saved draft already holds edits', async () => {
      savedDraft = { ...savedDraft, song: { ...savedDraft.song, notes: savedDraft.song.notes.slice(1) } }
      await show()
      await click('Make notes twice as long')
      expect(host.querySelector('[role="alert"]')).not.toBeNull()
    })

    it('puts a note picked before back to nothing selected after the notes were made again', async () => {
      await show()
      await act(async () => chip('C5')?.click())
      await click('Make notes twice as long')
      expect(host.querySelector('button[data-chip][aria-pressed="true"]')).toBeNull()
    })
  })

  describe('when the app is not sure about the speed', () => {
    beforeEach(() => startWith(messyNotes()))

    it('opens the settings box by itself and asks about the note lengths', async () => {
      await show()
      expect(settingsBox()?.querySelector('details')?.open).toBe(true)
      expect(button('Keep them')).toBeDefined()
    })

    it('says "(not sure)" next to the speed and says it is a guess', async () => {
      await show()
      expect(speedText()).toMatch(/beats a minute \(not sure\)$/)
      expect(text()).toContain('The note lengths are a guess.')
    })

    it('Keep them keeps the speed, stops asking and saves that choice', async () => {
      await show()
      const before = chips()
      const bpm = runVideoDraft(notes, BASE, {}).bpm
      await click('Keep them')
      expect(text()).not.toContain('The note lengths are a guess.')
      expect(speedText()).toBe(`${bpm} beats a minute`)
      expect(lastSettings()?.settings).toEqual({ bpm, tempoKept: true })
      expect(chips()).toEqual(before)
    })

    it('does not ask again after the review is opened again with the kept choice', async () => {
      await show()
      const bpm = runVideoDraft(notes, BASE, {}).bpm
      act(() => root.unmount())
      root = createRoot(host)
      startWith(messyNotes(), { bpm, tempoKept: true })
      await show()
      expect(button('Keep them')).toBeUndefined()
      expect(settingsBox()?.querySelector('details')?.open).toBe(false)
    })

    it('asks again when the note lengths were chosen with a button instead of kept', async () => {
      await show()
      await click('Make notes twice as long')
      expect(lastSettings()?.settings.tempoKept).toBeUndefined()
    })

    it('keeps the notes Bar changed when the speed is kept', async () => {
      await show()
      await act(async () => host.querySelector<HTMLButtonElement>('button[data-chip]')?.click())
      await click('One key up')
      const edited = chips()
      await click('Keep them')
      expect(host.querySelector('[role="alert"]')).toBeNull()
      expect(chips()).toEqual(edited)
    })
  })

  describe('names of black keys', () => {
    it('spells a black key reached from above as a flat in the list, the editor and the status line', async () => {
      await show()
      expect(chips().some((c) => c.startsWith('Bb4'))).toBe(true)
      expect(chips().some((c) => c.startsWith('A♯4'))).toBe(false)
      await act(async () => chip('Bb4')?.click())
      expect(host.querySelector('section[aria-label="Edit the selected note"] h2')?.textContent).toContain('Selected note: Bb4')
      expect(host.querySelector<HTMLInputElement>('section[aria-label="Edit the selected note"] input')?.value).toBe('Bb4')
    })

    it('writes the black key on the staff as the list names it in C major, where the direction of the tune decides', async () => {
      await show()
      await choose(select('Key'), '0')
      await act(async () => {
        await new Promise((r) => setTimeout(r, 700))
      })
      expect(chips().some((c) => c.startsWith('A♯4'))).toBe(true)
      expect(osmd.xmls.at(-1)).toContain('<step>A</step><alter>1</alter><octave>4</octave>')
      expect(osmd.xmls.at(-1)).not.toContain('<step>B</step><alter>-1</alter><octave>4</octave>')
    })

    it('writes the notes of the song again with the new key, so the saved song agrees with the screen', async () => {
      await show()
      // The tune was guessed in F major (one flat), so its black key is a flat.
      expect(savedDraft.song.notes.some((n) => n.spelling === 'flat')).toBe(true)
      await choose(select('Key'), '2')
      await click('Save to your songs')
      const sent = sentDrafts.at(-1)!
      expect(sent.song.keyFifths).toBe(2)
      expect(sent.song.notes.some((n) => n.spelling === 'flat')).toBe(false)
      expect(sent.song.notes.some((n) => n.spelling === 'sharp')).toBe(true)
    })

    it('follows the key when one is chosen', async () => {
      await show()
      await choose(select('Key'), '2')
      expect(chips().some((c) => c.startsWith('A♯4'))).toBe(true)
    })
  })

  describe('the picture of the video', () => {
    it('names the C keys on the picture, in the place of the keys', async () => {
      await show()
      const labels = [...host.querySelectorAll<HTMLElement>('[data-key-label]')]
      expect(labels.map((l) => l.textContent)).toEqual(['C2', 'C3', 'C4', 'C5', 'C6', 'C7'])
      // 61 keys from C2 to C7 over x 20..1260 (36 white keys): C2 is the middle of the first white key.
      const white = (1260 - 20) / 36
      expect(parseFloat(labels[0].style.left)).toBeCloseTo(((20 + white / 2) * 0.5 / 640) * 100, 1)
      expect(labels[0].getAttribute('aria-hidden')).toBe('true')
      expect(text()).toContain('The letters on the picture name the C keys.')
    })

    it('shows no key names when the keyboard marks were not kept', async () => {
      details = { ...details!, calibration: undefined }
      await show()
      expect(host.querySelectorAll('[data-key-label]')).toHaveLength(0)
      expect(host.querySelector('img')).not.toBeNull()
    })

    it('has Picture a bit earlier and Picture a bit later, which ask for the picture one beat before or after the start of the line', async () => {
      await show()
      const start = savedDraft.lines[0].startBeat
      expect(frameCalls.at(-1)).toEqual({ scanId: SCAN, beat: start })
      await click('Picture a bit later')
      expect(frameCalls.at(-1)).toEqual({ scanId: SCAN, beat: start + 1 })
      expect(pictureSaid()).toBe('The picture is now 1 beat later than the start of the line.')
      await click('Picture a bit later')
      expect(frameCalls.at(-1)).toEqual({ scanId: SCAN, beat: start + 2 })
      expect(pictureSaid()).toBe('The picture is now 2 beats later than the start of the line.')
      await click('Picture a bit earlier')
      await click('Picture a bit earlier')
      await click('Picture a bit earlier')
      expect(frameCalls.at(-1)?.beat).toBe(Math.max(0, start - 1))
      expect(pictureSaid()).toBe('The picture is now 1 beat earlier than the start of the line.')
    })

    it('has a way back to the start of the line only after the picture was moved', async () => {
      await show()
      expect(button('Back to the start of the line')).toBeUndefined()
      await click('Picture a bit later')
      expect(text()).toContain('This is the video 1 beat later than the start of this line.')
      await click('Back to the start of the line')
      expect(text()).toContain('This is the video at the start of this line.')
      expect(pictureSaid()).toBe('The picture is at the start of the line again.')
      expect(status()).toBe('')
      expect(button('Back to the start of the line')).toBeUndefined()
      expect(document.activeElement).toBe(button('Picture a bit earlier'))
    })

    it('keeps the move for the next line, and never asks for a time before the start of the song', async () => {
      await show()
      await click('Picture a bit earlier')
      expect(frameCalls.at(-1)).toEqual({ scanId: SCAN, beat: 0 })
      await act(async () => lineButton(2)?.click())
      expect(frameCalls.at(-1)).toEqual({ scanId: SCAN, beat: savedDraft.lines[1].startBeat - 1 })
    })

    it('asks for new pictures after the speed changed, once the new timing is kept', async () => {
      await show()
      const asked = frameCalls.length
      let release: () => void = () => {}
      settingsGate = new Promise((resolve) => (release = resolve))
      await click('Make notes twice as long')
      // The picture waits for the new timing to reach the main side.
      expect(frameCalls).toHaveLength(asked)
      await act(async () => release())
      expect(frameCalls.length).toBeGreaterThan(asked)
    })

    it('tells the truth when there is no picture here', async () => {
      frameReply = { ok: false, error: 'The video picture is not available for this song.' }
      await show()
      expect(host.querySelector('img')).toBeNull()
      expect(text()).toContain('There is no picture here. The app keeps only the pictures you looked at before, not the whole video.')
      // Bar can still move the picture (a place he looked at before may have one).
      expect(button('Picture a bit earlier')).toBeDefined()
      expect(button('Picture a bit later')).toBeDefined()
    })
  })
})
