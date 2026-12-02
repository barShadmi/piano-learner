// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { lessonById } from '../../../shared/lessons'
import MiniStaff, { staffInWords } from './MiniStaff'

// A fake OpenSheetMusicDisplay: it draws a tiny svg with a sharp sign in it, the way OSMD puts ♯ into its drawing.
vi.mock('opensheetmusicdisplay', () => {
  class OpenSheetMusicDisplay {
    constructor(public host: HTMLElement) {}
    async load(): Promise<void> {}
    render() {
      this.host.insertAdjacentHTML('beforeend', '<svg><text>C♯</text></svg>')
    }
    clear() {}
  }
  return { OpenSheetMusicDisplay }
})

type Note = { pitch: number; hand: 'right' | 'left'; start: number; duration: number }

const right = (pitch: number, start: number, duration: number): Note => ({ pitch, hand: 'right', start, duration })

describe('staffInWords', () => {
  it('names the note lengths and counts equal notes together, then says the rest', () => {
    const eighths = [0, 0.5, 1, 1.5].map((start) => right(60, start, 0.5))
    expect(staffInWords(eighths)).toBe('Staff with the notes. Right hand: four eighth notes on C4, then a rest.')
  })

  it('says a single note as "a"', () => {
    expect(staffInWords([right(60, 0, 4)])).toBe('Staff with the notes. Right hand: a whole note on C4.')
  })

  it('lists quarter, half and quarter notes in the order they are played, with no rest at the end of the bar', () => {
    const notes = [right(60, 0, 1), right(62, 1, 2), right(64, 3, 1)]
    expect(staffInWords(notes)).toBe(
      'Staff with the notes. Right hand: a quarter note on C4, a half note on D4, a quarter note on E4.'
    )
  })

  it('says a sharp as "sharp", so a screen reader does not read the sign', () => {
    expect(staffInWords([right(66, 0, 1)])).toBe('Staff with the notes. Right hand: a quarter note on F sharp 4, then a rest.')
  })

  it('says the rest between two notes that do not touch', () => {
    const notes = [right(60, 0, 1), right(62, 2, 1)]
    expect(staffInWords(notes)).toBe(
      'Staff with the notes. Right hand: a quarter note on C4, then a rest, a quarter note on D4, then a rest.'
    )
  })

  it('gives each hand its own line, and leaves out a hand with no notes', () => {
    const notes: Note[] = [right(60, 0, 1), { pitch: 48, hand: 'left', start: 0, duration: 4 }]
    expect(staffInWords(notes)).toBe(
      'Staff with the notes. Right hand: a quarter note on C4, then a rest. Left hand: a whole note on C3.'
    )
  })

  it('names the notes of the two-staffs lesson step in words', () => {
    const step = lessonById('two-staffs')!.steps.find((s) => s.id === 'look')!
    expect(staffInWords(step.staff!.notes)).toBe(
      'Staff with the notes. Right hand: a quarter note on C4, a quarter note on D4, a quarter note on E4, then a rest. Left hand: a quarter note on C3, a quarter note on D3, a quarter note on E3, then a rest.'
    )
  })

  it('says the key signature when there is one, for the d-major step', () => {
    const step = lessonById('black-keys')!.steps.find((s) => s.id === 'd-major')!
    expect(staffInWords(step.staff!.notes, step.staff!.keyFifths)).toBe(
      'Staff with two sharps at the start, F sharp and C sharp, and the notes. Right hand: a half note on C sharp 4, a half note on F sharp 4.'
    )
  })

  it('does not mention a key signature when keyFifths is 0 or missing', () => {
    expect(staffInWords([right(60, 0, 4)], 0)).toBe('Staff with the notes. Right hand: a whole note on C4.')
    expect(staffInWords([right(60, 0, 4)])).toBe('Staff with the notes. Right hand: a whole note on C4.')
  })

  it('says one sharp, and names F sharp', () => {
    expect(staffInWords([right(60, 0, 4)], 1)).toBe(
      'Staff with one sharp at the start, F sharp, and the notes. Right hand: a whole note on C4.'
    )
  })

  it('says three sharps, and names F sharp, C sharp and G sharp in that order', () => {
    expect(staffInWords([right(60, 0, 4)], 3)).toBe(
      'Staff with three sharps at the start, F sharp, C sharp and G sharp, and the notes. Right hand: a whole note on C4.'
    )
  })

  it('says one flat, and names B flat', () => {
    expect(staffInWords([right(60, 0, 4)], -1)).toBe(
      'Staff with one flat at the start, B flat, and the notes. Right hand: a whole note on C4.'
    )
  })

  it('says two flats, and names B flat and E flat in that order', () => {
    expect(staffInWords([right(60, 0, 4)], -2)).toBe(
      'Staff with two flats at the start, B flat and E flat, and the notes. Right hand: a whole note on C4.'
    )
  })
})

// What a screen reader says for an element: its text, without the parts hidden from it (aria-hidden).
const spokenText = (el: Element): string =>
  [...el.childNodes]
    .map((node) => (node instanceof Element ? (node.getAttribute('aria-hidden') === 'true' ? '' : spokenText(node)) : node.textContent ?? ''))
    .join('')

describe('MiniStaff, read aloud', () => {
  let root: Root
  let host: HTMLElement
  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
  })
  afterEach(() => {
    act(() => root.unmount())
    host.remove()
  })

  it('leaves the labelled image with only its label to say, once the staff is drawn', async () => {
    const notes = [{ pitch: 66, hand: 'right' as const, start: 0, duration: 1 }]
    await act(async () => {
      root.render(createElement(MiniStaff, { notes }))
    })
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0))
    })
    const img = host.querySelector('[role="img"]') as HTMLElement
    expect(img).not.toBeNull()
    expect(img.querySelector('svg')).not.toBeNull()
    expect(img.getAttribute('aria-label')).toBe(staffInWords(notes))
    expect(spokenText(img)).toBe('')
  })
})
