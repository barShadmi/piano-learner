// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MidiEvent, MidiStatusReply } from '../../../shared/audio'
import { localDay } from '../../../shared/dailyPlan'
import { LESSONS } from '../../../shared/lessons'
import { loadPracticeLog } from '../../../shared/practiceLog'
import { markDone, readDone } from '../lessons/progress'
import a11yStyles from '../styles/a11y.module.css'
import Lesson from './Lesson'
import Lessons from './Lessons'

// A fake OpenSheetMusicDisplay: it keeps the music it was given and draws a tiny svg.
const osmd = vi.hoisted(() => ({ xmls: [] as string[], failLoad: false }))

vi.mock('opensheetmusicdisplay', () => {
  class OpenSheetMusicDisplay {
    EngravingRules: Record<string, unknown> = {}
    constructor(public host: HTMLElement) {}
    async load(xml: string): Promise<void> {
      osmd.xmls.push(xml)
      if (osmd.failLoad) throw new Error('bad')
    }
    render() {
      this.host.append(document.createElement('svg'))
    }
    clear() {}
  }
  return { OpenSheetMusicDisplay }
})

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement
let midiListeners: Array<(events: MidiEvent[]) => void>
let midiSubscribes: number
let midiReply: MidiStatusReply

beforeEach(() => {
  localStorage.clear()
  osmd.xmls = []
  osmd.failLoad = false
  midiListeners = []
  midiSubscribes = 0
  midiReply = { ok: true, status: { connected: true, portName: 'Yamaha P-121' } } as MidiStatusReply
  ;(window as unknown as { pianoLearner: unknown }).pianoLearner = {
    midi: {
      status: () => Promise.resolve(midiReply),
      onEvents: (callback: (events: MidiEvent[]) => void) => {
        midiSubscribes++
        midiListeners.push(callback)
        return () => {
          midiListeners = midiListeners.filter((l) => l !== callback)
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
})

const flush = async (): Promise<void> => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0))
  })
}

async function show(node: React.ReactElement): Promise<void> {
  await act(async () => {
    root.render(node)
  })
  await flush()
}

const press = async (...notes: number[]): Promise<void> => pressAt(notes.map((note) => [note, 0] as const))

// Each press is [note, seconds]: the time the engine stamped on the key press.
const pressAt = async (presses: readonly (readonly [number, number])[]): Promise<void> => {
  for (const [note, seconds] of presses) {
    await act(async () => {
      const events: MidiEvent[] = [
        { kind: 'on', note, velocity: 80, timeUs: seconds * 1e6 },
        { kind: 'off', note, velocity: 0, timeUs: seconds * 1e6 + 1 }
      ]
      for (const listener of [...midiListeners]) listener(events)
    })
  }
}

const holdDown = async (note: number): Promise<void> => {
  await act(async () => {
    for (const listener of [...midiListeners]) listener([{ kind: 'on', note, velocity: 80, timeUs: 0 }])
  })
}

const button = (name: string): HTMLElement => {
  const found = [...host.querySelectorAll<HTMLElement>('button, a')].find((el) => el.textContent?.trim() === name)
  if (!found) throw new Error(`No button called "${name}". Found: ${host.textContent}`)
  return found
}
const hasButton = (name: string): boolean =>
  [...host.querySelectorAll('button, a')].some((el) => el.textContent?.trim() === name)
const click = async (name: string): Promise<void> => {
  await act(async () => {
    button(name).click()
  })
  await flush()
}
const status = (): string => host.querySelector('[role="status"]')?.textContent ?? ''
const keyState = (note: number): string | null =>
  host.querySelector(`[data-note="${note}"]`)?.getAttribute('data-state') ?? null
const isBlocked = (el: HTMLElement): boolean =>
  el.getAttribute('aria-disabled') === 'true' || (el as HTMLButtonElement).disabled

describe('the lessons list', () => {
  it('shows the six lessons, and the first one not done is the filled button', async () => {
    markDone('middle-c')
    await show(<Lessons />)
    const rows = host.querySelectorAll('li')
    expect(rows).toHaveLength(6)
    expect(rows[0].textContent).toContain('Middle C')
    expect(rows[0].textContent).toContain('Done')
    expect(rows[1].textContent).not.toContain('Done')
    const again = rows[0].querySelector('a') as HTMLElement
    const start = rows[1].querySelector('a') as HTMLElement
    expect(again.textContent).toBe('Do again')
    expect(start.textContent).toBe('Start')
    expect(start.className).not.toContain('button-secondary')
    expect(again.className).toContain('button-secondary')
    expect(start.getAttribute('href')).toBe('#/lessons/finger-numbers')
    // The sidebar has the way back to the songs, so the list has no second link of its own.
    expect(host.querySelector('a[href="#/"]')).toBeNull()
  })

  it('has the one h1, and one h2 per lesson', async () => {
    await show(<Lessons />)
    expect(host.querySelectorAll('h1')).toHaveLength(1)
    expect(host.querySelector('h1')?.textContent).toBe('Beginner lessons')
    expect(host.querySelectorAll('h2')).toHaveLength(6)
  })

  it('has no Done label for a new user and fills the first Start', async () => {
    await show(<Lessons />)
    const links = [...host.querySelectorAll('li a')] as HTMLElement[]
    expect(links.map((a) => a.textContent)).toEqual(['Start', 'Start', 'Start', 'Start', 'Start', 'Start'])
    expect(links.filter((a) => !a.className.includes('button-secondary'))).toHaveLength(1)
    expect(links[0].className).not.toContain('button-secondary')
    expect(host.textContent).not.toContain('Done')
  })
})

describe('a lesson', () => {
  it('starts with the posture step: words, no key to play, Next open', async () => {
    await show(<Lesson lessonId="middle-c" />)
    expect(host.textContent).toContain('Step 1 of 4')
    expect(host.querySelector('h2')?.textContent).toBe('Sit and shape your hands')
    expect(host.textContent).toContain('Sit tall')
    expect(host.textContent).toContain('wrists level')
    expect(host.querySelector('[role="status"]')).toBeNull()
    expect(isBlocked(button('Next'))).toBe(false)
    expect(isBlocked(button('Back'))).toBe(true)
  })

  it('has a toolbar with a back arrow to the lessons, the lesson title as the one h1 and the step counter under it', async () => {
    await show(<Lesson lessonId="middle-c" />)
    await click('Next')
    const header = host.querySelector('main > header') as HTMLElement
    expect(header.querySelector('h1')?.textContent).toBe('Middle C')
    expect(host.querySelectorAll('h1')).toHaveLength(1)
    const back = header.querySelector('a') as HTMLAnchorElement
    expect(back.getAttribute('href')).toBe('#/lessons')
    expect(back.textContent).toBe('Back to lessons')
    expect(header.textContent).toContain('Step 2 of 4')
    expect(host.textContent?.split('Step 2 of 4')).toHaveLength(2)
  })

  it('puts Back at the far left of the footer and the main action (Skip, Next) in a group at the right', async () => {
    await show(<Lesson lessonId="middle-c" />)
    await click('Next')
    const footer = button('Back').parentElement as HTMLElement
    expect(footer.firstElementChild).toBe(button('Back'))
    const main = footer.querySelector('[data-main-actions]') as HTMLElement
    expect(main).not.toBeNull()
    expect(main.contains(button('Next'))).toBe(true)
    expect(main.contains(button('Back'))).toBe(false)
    expect(footer.lastElementChild).toBe(main)
    const css = readFileSync(join(process.cwd(), 'src/renderer/src/screens/Lesson.module.css'), 'utf8')
    expect(css).toMatch(/\.actionsMain\s*\{[^}]*margin-left:\s*auto/)
  })

  it('on the finished screen puts All lessons at the left and the next lesson (the main action) at the right', async () => {
    await show(<Lesson lessonId="middle-c" />)
    for (const name of ['Next', 'Next', 'Skip this step', 'Finish lesson']) await click(name)
    const footer = button('All lessons').parentElement as HTMLElement
    expect(footer.firstElementChild).toBe(button('All lessons'))
    expect((footer.lastElementChild as HTMLElement).hasAttribute('data-main-actions')).toBe(true)
    expect(footer.lastElementChild?.textContent).toBe('Next lesson')
  })

  it('keeps the toolbar on the finished screen, with the lesson title as its h1', async () => {
    await show(<Lesson lessonId="middle-c" />)
    for (const name of ['Next', 'Next', 'Skip this step', 'Finish lesson']) await click(name)
    const header = host.querySelector('main > header') as HTMLElement
    expect(header.querySelector('h1')?.textContent).toBe('Middle C')
    expect(header.querySelector('a')?.getAttribute('href')).toBe('#/lessons')
    expect(host.querySelector('h2')?.textContent).toContain('Lesson done')
  })

  it('shows the step heading, the counter, the text and the lit key', async () => {
    await show(<Lesson lessonId="middle-c" />)
    await click('Next')
    expect(host.querySelector('h1')?.textContent).toBe('Middle C')
    expect(host.textContent).toContain('Step 2 of 4')
    expect(host.querySelector('h2')?.textContent).toBe('Find middle C')
    expect(host.textContent).toContain('just left of the two black keys in the middle')
    expect(keyState(60)).toBe('look')
    expect(host.textContent).toContain('You will play it with the thumb of your right hand.')
    expect(host.textContent).toContain('Keys shown: C4 (middle C)')
    expect(host.textContent).not.toContain('Keys to play')
    expect(host.querySelector('[role="img"][aria-label="Piano keyboard"]')).not.toBeNull()
    // A step with nothing to play: Next is open and there is no status or Skip.
    expect(isBlocked(button('Next'))).toBe(false)
    expect(hasButton('Skip this step')).toBe(false)
    expect(host.querySelector('[role="status"]')).toBeNull()
    expect(isBlocked(button('Back'))).toBe(false)
  })

  it('zooms the keyboard to about two octaves around the lit keys, but shows all 88 on the find-the-middle step', async () => {
    const keyCount = (): number => host.querySelectorAll('[data-note]').length
    await show(<Lesson lessonId="middle-c" />)
    await click('Next')
    expect(keyCount()).toBe(88)
    await click('Next')
    expect(keyCount()).toBeGreaterThanOrEqual(24)
    expect(keyCount()).toBeLessThan(40)
    expect(keyState(60)).toBe('right')
  })

  it('subscribes to the piano once, over all steps, and stops when it is left', async () => {
    await show(<Lesson lessonId="middle-c" />)
    await click('Next')
    await click('Back')
    expect(midiSubscribes).toBe(1)
    expect(midiListeners).toHaveLength(1)
    act(() => root.render(<div />))
    expect(midiListeners).toHaveLength(0)
  })

  it('keeps Next closed until the key is played, then opens it', async () => {
    await show(<Lesson lessonId="middle-c" />)
    await click('Next')
    await click('Next')
    expect(host.querySelector('h2')?.textContent).toBe('Play middle C')
    expect(host.textContent).toContain('Play it on your piano')
    expect(status()).toContain('0 of 1 played')
    expect(isBlocked(button('Next'))).toBe(true)
    await press(62)
    expect(isBlocked(button('Next'))).toBe(true)
    await press(60)
    expect(status()).toContain('1 of 1 played')
    expect(isBlocked(button('Next'))).toBe(false)
  })

  it('shows the keys Bar holds on top of the lit key, and lets go on release', async () => {
    await show(<Lesson lessonId="middle-c" />)
    await click('Next')
    await click('Next')
    expect(keyState(60)).toBe('right')
    await holdDown(60)
    expect(keyState(60)).toBe('pressed')
    await act(async () => {
      for (const l of [...midiListeners]) l([{ kind: 'off', note: 60, velocity: 0, timeUs: 2 }])
    })
    expect(keyState(60)).toBe('right')
  })

  it('counts an in-order step, and a wrong key starts the notes again', async () => {
    await show(<Lesson lessonId="finger-numbers" />)
    await click('Next')
    expect(host.querySelector('h2')?.textContent).toBe('Play C D E')
    await press(60, 62)
    expect(status()).toContain('2 of 3 played')
    expect(status()).not.toContain('Start again')
    await press(67)
    expect(status()).toContain('0 of 3 played')
    expect(status()).toContain('That was G4, not E4. Start again from the first key.')
    expect(isBlocked(button('Next'))).toBe(true)
    await press(60, 62, 64)
    expect(status()).toContain('3 of 3 played')
    expect(status()).not.toContain('Start again')
    expect(isBlocked(button('Next'))).toBe(false)
  })

  it('lists the fingers in words under the keyboard', async () => {
    await show(<Lesson lessonId="finger-numbers" />)
    await click('Next')
    const text = host.textContent ?? ''
    expect(text).toContain('Thumb (1) on C')
    expect(text).toContain('Index finger (2) on D')
    expect(text).toContain('Middle finger (3) on E')
  })

  it('puts the hand and finger on each lit key, like R1 R2 R3 or L5 L4', async () => {
    const letter = (note: number): string => host.querySelector(`[data-note="${note}"]`)?.textContent ?? ''
    await show(<Lesson lessonId="finger-numbers" />)
    await click('Next')
    expect([60, 62, 64].map(letter)).toEqual(['R1', 'R2', 'R3'])
    act(() => root.render(<div />))
    await show(<Lesson lessonId="five-finger-position" />)
    await click('Skip this step')
    expect([48, 50, 52, 53, 55].map(letter)).toEqual(['L5', 'L4', 'L3', 'L2', 'L1'])
  })

  it('lights the keys of a look-only step in a neutral way, with the note name and no hand letter, and keeps the hand on steps with fingers', async () => {
    await show(<Lesson lessonId="middle-c" />)
    await click('Next')
    // "Find middle C": nothing to play and no finger, so the key is only shown.
    expect(keyState(60)).toBe('look')
    expect(host.querySelector('[data-note="60"]')?.textContent).toBe('C')
    await click('Next')
    // "Play middle C" has a finger: the hand colour and R1.
    expect(keyState(60)).toBe('right')
    expect(host.querySelector('[data-note="60"]')?.textContent).toBe('R1')
  })

  it('says Keys to play only when there is something to play, and Keys shown otherwise', async () => {
    const lines = async (id: string): Promise<[string, boolean][]> => {
      act(() => root.render(<div />))
      await show(<Lesson lessonId={id} />)
      const out: [string, boolean][] = []
      const steps = LESSONS.find((l) => l.id === id)!.steps
      for (let i = 0; i < steps.length; i++) {
        const text = host.textContent ?? ''
        const hasPlay = steps[i].play !== undefined
        out.push([steps[i].id, text.includes('Keys to play')])
        if (i < steps.length - 1) await click(hasPlay ? 'Skip this step' : 'Next')
      }
      return out
    }
    expect((await lines('black-keys')).filter(([, said]) => said).map(([id]) => id)).toEqual([
      'sharp',
      'c-sharp',
      'd-position'
    ])
    expect((await lines('two-staffs')).filter(([, said]) => said).map(([id]) => id)).toEqual([
      'line-or-space',
      'between'
    ])
  })

  it('hides the keyboard on a step with no keys to show, so the words use the full width', async () => {
    await show(<Lesson lessonId="middle-c" />)
    expect(host.querySelector('[data-note]')).toBeNull()
    expect(host.querySelector('[aria-label="Piano keyboard"]')).toBeNull()
    expect(host.querySelector('[data-whole="true"]')).not.toBeNull()
    await click('Next')
    expect(host.querySelector('[aria-label="Piano keyboard"]')).not.toBeNull()
    await click('Next')
    expect(host.querySelector('[data-whole="true"]')).toBeNull()
    await click('Skip this step')
    expect(host.querySelector('[aria-label="Piano keyboard"]')).toBeNull()
  })

  it('forgets the presses of the last step when the step changes', async () => {
    await show(<Lesson lessonId="two-staffs" />)
    await click('Next')
    await click('Next')
    await click('Skip this step')
    await click('Next')
    expect(host.querySelector('h2')?.textContent).toBe('Middle C between the staffs')
    await press(60)
    expect(isBlocked(button('Next'))).toBe(false)
    await click('Back')
    await click('Next')
    expect(status()).toContain('0 of 1 played')
    expect(isBlocked(button('Next'))).toBe(true)
  })

  it('lets Bar skip a step to move on without playing', async () => {
    await show(<Lesson lessonId="middle-c" />)
    await click('Next')
    await click('Next')
    expect(isBlocked(button('Next'))).toBe(true)
    await click('Skip this step')
    expect(host.querySelector('h2')?.textContent).toBe('Well done')
    expect(host.textContent).toContain('Step 4 of 4')
  })

  it('says to connect the piano, and still lets Bar skip', async () => {
    midiReply = { ok: true, status: { connected: false } } as MidiStatusReply
    await show(<Lesson lessonId="middle-c" />)
    await click('Next')
    await click('Next')
    expect(host.textContent).toContain('Connect your piano to try this. You can skip the step.')
    expect(isBlocked(button('Skip this step'))).toBe(false)
    await click('Skip this step')
    expect(host.querySelector('h2')?.textContent).toBe('Well done')
  })

  it('does not say to connect the piano when it is connected', async () => {
    await show(<Lesson lessonId="middle-c" />)
    await click('Next')
    await click('Next')
    expect(host.textContent).not.toContain('Connect your piano')
  })

  it('moves focus to the step heading when the step changes', async () => {
    await show(<Lesson lessonId="middle-c" />)
    await click('Next')
    expect(document.activeElement).toBe(host.querySelector('h2'))
    await click('Back')
    expect(document.activeElement).toBe(host.querySelector('h2'))
    expect(host.querySelector('h2')?.textContent).toBe('Sit and shape your hands')
  })

  it('saves the lesson as done on the last step and offers the next lesson', async () => {
    await show(<Lesson lessonId="middle-c" />)
    await click('Next')
    await click('Next')
    await press(60)
    await click('Next')
    expect(readDone().has('middle-c')).toBe(false)
    expect(loadPracticeLog(localStorage).days).toEqual({})
    await click('Finish lesson')
    expect(readDone().has('middle-c')).toBe(true)
    expect(loadPracticeLog(localStorage).days[localDay(new Date())]?.lesson).toBe(1)
    expect(host.textContent).toContain('Lesson done')
    expect(button('Next lesson').getAttribute('href')).toBe('#/lessons/finger-numbers')
    expect(button('All lessons').getAttribute('href')).toBe('#/lessons')
    expect(document.activeElement).toBe(host.querySelector('h2'))
  })

  it('has no Next lesson after the last lesson', async () => {
    const last = LESSONS[LESSONS.length - 1]
    await show(<Lesson lessonId={last.id} />)
    for (let i = 0; i < last.steps.length - 1; i++) {
      const skip = hasButton('Skip this step')
      await click(skip ? 'Skip this step' : 'Next')
    }
    await click('Finish lesson')
    expect(readDone().has(last.id)).toBe(true)
    expect(hasButton('Next lesson')).toBe(false)
    expect(hasButton('All lessons')).toBe(true)
    expect(button('Practise Canon in D').getAttribute('href')).toBe('#/play?hands=right&mode=learn')
    expect(button('Practise Canon in D').className).not.toContain('button-secondary')
    expect(button('All lessons').className).toContain('button-secondary')
  })

  it('has no Practise Canon in D button after a middle lesson', async () => {
    await show(<Lesson lessonId="middle-c" />)
    await click('Next')
    await click('Next')
    await click('Skip this step')
    await click('Finish lesson')
    expect(hasButton('Practise Canon in D')).toBe(false)
  })

  it('says a C in another octave is not the middle C, and clears it on the right key', async () => {
    await show(<Lesson lessonId="middle-c" />)
    await click('Next')
    await click('Next')
    await press(48)
    expect(status()).toContain('That is a C, but not the middle one. Find the C in the middle.')
    await press(60)
    expect(status()).not.toContain('not the middle one')
    expect(isBlocked(button('Next'))).toBe(false)
  })

  it('explains the octave number once, on the first step that names keys, and not again', async () => {
    const note = 'The number after a letter says which part of the piano the key is in. C4 is middle C, C3 is the C below it, and D3 is the D just above C3.'
    await show(<Lesson lessonId="middle-c" />)
    let withKeys = 0
    let withNote = 0
    for (let i = 0; i < 12; i++) {
      if (host.textContent?.includes('Keys to play') || host.textContent?.includes('Keys shown')) withKeys++
      if (host.textContent?.includes(note)) withNote++
      if (!hasButton('Next') || isBlocked(button('Next'))) {
        if (!hasButton('Skip this step')) break
        await click('Skip this step')
        continue
      }
      await click('Next')
    }
    expect(withKeys).toBeGreaterThan(1)
    expect(withNote).toBe(1)
  })

  describe('four steady beats', () => {
    const toCountStep = async (): Promise<void> => {
      await show(<Lesson lessonId="beats" />)
      for (let i = 0; i < 3; i++) await click('Next')
      await click('Next')
      expect(host.querySelector('h2')?.textContent).toBe('Play four steady beats')
    }

    it('lets Bar on after four even presses', async () => {
      await toCountStep()
      await pressAt([[60, 0], [60, 0.8], [60, 1.6], [60, 2.4]])
      expect(status()).toContain('4 of 4 played')
      expect(isBlocked(button('Next'))).toBe(false)
    })

    it('says to keep the gaps even after four uneven presses, and starts again', async () => {
      await toCountStep()
      await pressAt([[60, 0], [60, 0.5], [60, 1.5], [60, 2.0]])
      expect(status()).toContain('Keep the gaps even. Count out loud and try again.')
      expect(status()).toContain('0 of 4 played')
      expect(isBlocked(button('Next'))).toBe(true)
      await pressAt([[60, 10], [60, 10.8], [60, 11.6], [60, 12.4]])
      expect(status()).not.toContain('Keep the gaps even')
      expect(isBlocked(button('Next'))).toBe(false)
    })

    it('says the same for rushed presses', async () => {
      await toCountStep()
      await pressAt([[60, 0], [60, 0.2], [60, 0.4], [60, 0.6]])
      expect(status()).toContain('Even, but quick. Count slower and try again.')
      expect(status()).toContain('0 of 4 played')
    })

    it('says even but very slow for dragged presses', async () => {
      await toCountStep()
      await pressAt([[60, 0], [60, 2], [60, 4], [60, 6]])
      expect(status()).toContain('Even, but very slow. Count a little faster and try again.')
    })
  })

  it('does not repeat the sharp note on the first black-keys step: the sharp step teaches it', async () => {
    await show(<Lesson lessonId="black-keys" />)
    expect(host.textContent).not.toContain('♯ (sharp) means')
    await click('Next')
    expect(host.textContent).toContain('The ♯ sign is called a sharp. It means the black key just right of a white key')
  })

  it('shows the black keys on the first black-keys step without their names, and says the octave note on the second', async () => {
    const note = 'The number after a letter says which part of the piano the key is in. C4 is middle C, C3 is the C below it, and D3 is the D just above C3.'
    await show(<Lesson lessonId="black-keys" />)
    expect(host.textContent).not.toContain('Keys shown')
    expect(host.textContent).not.toContain('C♯4')
    expect(host.textContent).not.toContain(note)
    expect(keyState(61)).toBe('look')
    await click('Next')
    expect(host.textContent).toContain('Keys to play: F4, F♯4')
    expect(host.textContent).toContain(note)
  })

  it('draws a staff for a step that has one, with the notes spelled in words', async () => {
    await show(<Lesson lessonId="two-staffs" />)
    const staff = host.querySelector('[data-mini-staff]') as HTMLElement
    expect(staff).not.toBeNull()
    await flush()
    expect(osmd.xmls).toHaveLength(1)
    expect(osmd.xmls[0]).toContain('<score-partwise')
    expect(staff.getAttribute('data-mini-staff')).toBe('ready')
    const label = staff.querySelector('[role="img"]')?.getAttribute('aria-label') ?? ''
    expect(label).toContain('Right hand: a quarter note on C4, a quarter note on D4, a quarter note on E4, then a rest.')
    expect(label).toContain('Left hand: a quarter note on C3, a quarter note on D3, a quarter note on E3, then a rest.')
  })

  // A sharp is seen as ♯ but said as "sharp": the visible copy is hidden from a screen reader, the spoken copy is hidden from sight.
  const hiddenCopy = (text: string): boolean =>
    [...host.querySelectorAll('[aria-hidden="true"]')].some((el) => el.textContent === text)
  const spokenCopy = (text: string): boolean =>
    [...host.querySelectorAll('span')].some((el) => el.textContent === text && el.className.includes('visuallyHidden'))

  it('says a sharp key as "sharp" to a screen reader, and shows ♯ only to the eye', async () => {
    await show(<Lesson lessonId="black-keys" />)
    await click('Next')
    expect(hiddenCopy('F♯4')).toBe(true)
    expect(spokenCopy('F sharp 4')).toBe(true)
    expect(hiddenCopy('F4')).toBe(false)
  })

  it('says a sharp in the finger lines as "sharp", and keeps the visible ♯', async () => {
    await show(<Lesson lessonId="black-keys" />)
    await click('Next')
    expect(hiddenCopy('Middle finger (3) on F♯')).toBe(true)
    expect(spokenCopy('Middle finger (3) on F sharp')).toBe(true)
    expect(hiddenCopy('Index finger (2) on F')).toBe(false)
  })

  it('prints the letter under each note only on the steps that ask for it', async () => {
    await show(<Lesson lessonId="two-staffs" />)
    expect(osmd.xmls[0]).not.toContain('<lyric>')
    await click('Next')
    await click('Next')
    expect(host.querySelector('h2')?.textContent).toBe('On a line or in a space')
    await flush()
    const xml = osmd.xmls[osmd.xmls.length - 1]
    expect([...xml.matchAll(/<lyric><text>(\w)<\/text><\/lyric>/g)].map((m) => m[1])).toEqual(['E', 'F', 'G', 'A'])
  })

  it('on the d-major step, the staff and the keyboard agree: C♯ then F♯, letters under the notes, and the no-♯ sentence', async () => {
    await show(<Lesson lessonId="black-keys" />)
    await click('Next')
    await click('Skip this step')
    await click('Skip this step')
    expect(host.querySelector('h2')?.textContent).toBe('Canon is in D major')
    await flush()
    const xml = osmd.xmls[osmd.xmls.length - 1]
    expect([...xml.matchAll(/<lyric><text>([^<]+)<\/text><\/lyric>/g)].map((m) => m[1])).toEqual(['C♯', 'F♯'])
    expect(host.textContent).toContain('Keys shown: C♯4')
    expect(hiddenCopy('F♯4')).toBe(true)
    expect(keyState(61)).toBe('look')
    expect(keyState(66)).toBe('look')
    expect(host.textContent).toContain('On the staff, the F and the C have no ♯ beside them, but you still play F♯ and C♯.')
    const label = host.querySelector('[data-mini-staff] [role="img"]')?.getAttribute('aria-label') ?? ''
    expect(label).toContain('Right hand: a half note on C sharp 4, a half note on F sharp 4')
  })

  it('lights E F G A with finger letters on the keys and asks for them in order', async () => {
    await show(<Lesson lessonId="two-staffs" />)
    await click('Next')
    await click('Next')
    expect(keyState(64)).toBe('right')
    expect(keyState(69)).toBe('right')
    await press(64, 65, 67)
    expect(status()).toContain('3 of 4 played')
    await press(69)
    expect(isBlocked(button('Next'))).toBe(false)
  })

  it('says so in plain words when the staff cannot be drawn', async () => {
    osmd.failLoad = true
    await show(<Lesson lessonId="two-staffs" />)
    await flush()
    expect(host.querySelector('[data-mini-staff]')?.getAttribute('data-mini-staff')).toBe('failed')
    expect(host.textContent).toContain('The notes could not be drawn as a staff.')
  })

  it('gives the staff a picture role and label only once it is drawn', async () => {
    await act(async () => {
      root.render(<Lesson lessonId="two-staffs" />)
    })
    // Still drawing: nothing to describe yet.
    expect(host.querySelector('[data-mini-staff="drawing"] [role="img"][aria-label*="Staff"]')).toBeNull()
    await flush()
    expect(host.querySelector('[data-mini-staff="ready"] [role="img"]')).not.toBeNull()
  })

  it('has no picture role on a staff that failed, and only one live region', async () => {
    osmd.failLoad = true
    await show(<Lesson lessonId="two-staffs" />)
    await flush()
    await click('Next')
    await click('Next')
    await click('Next')
    await flush()
    expect(host.querySelector('[data-mini-staff="failed"]')).not.toBeNull()
    expect(host.querySelector('[data-mini-staff] [role="img"]')).toBeNull()
    expect(host.querySelectorAll('[role="status"]')).toHaveLength(1)
  })

  it('draws no staff on a step without one', async () => {
    await show(<Lesson lessonId="middle-c" />)
    expect(host.querySelector('[data-mini-staff]')).toBeNull()
  })

  it('still works when saving is blocked', async () => {
    const real = Storage.prototype.setItem
    Storage.prototype.setItem = () => {
      throw new Error('blocked')
    }
    try {
      await show(<Lesson lessonId="middle-c" />)
      await click('Next')
      await click('Next')
      await click('Skip this step')
      await click('Finish lesson')
      expect(host.textContent).toContain('Lesson done')
    } finally {
      Storage.prototype.setItem = real
    }
  })
})

// What a screen reader says for an element: its text, without the parts hidden from it (aria-hidden).
const spokenText = (el: Element): string =>
  [...el.childNodes]
    .map((node) => (node instanceof Element ? (node.getAttribute('aria-hidden') === 'true' ? '' : spokenText(node)) : node.textContent ?? ''))
    .join('')

describe('a sharp in a lesson, read aloud', () => {
  it('says the Play C♯ heading as "Play C sharp", and keeps ♯ on screen', async () => {
    await show(<Lesson lessonId="black-keys" />)
    await click('Next')
    await click('Skip this step')
    const heading = host.querySelector('h2')!
    expect(heading.textContent).toContain('Play C♯')
    expect(spokenText(heading)).toBe('Play C sharp')
  })

  it('says a sharp in a line of words as "sharp"', async () => {
    await show(<Lesson lessonId="black-keys" />)
    await click('Next')
    await click('Skip this step')
    const line = [...host.querySelectorAll('p')].find((p) => p.textContent?.startsWith('C♯ is the black key'))!
    expect(spokenText(line)).toBe('C sharp is the black key just right of middle C. Play it with your right hand.')
  })

  it('says a sharp in a hint as "sharp"', async () => {
    await show(<Lesson lessonId="black-keys" />)
    await click('Next')
    await click('Skip this step')
    await press(60)
    expect(status()).toContain('That was C4. C♯ is the black key just right of middle C.')
    expect(spokenText(host.querySelector('[role="status"]')!)).toContain('That was C4. C sharp is the black key just right of middle C.')
  })

  it('takes the screen-reader-only class from the shared a11y stylesheet', async () => {
    await show(<Lesson lessonId="black-keys" />)
    await click('Next')
    const spoken = [...host.querySelectorAll('span')].find((el) => el.textContent === 'F sharp 4')
    expect(spoken).toBeDefined()
    expect(spoken!.className).toBe(a11yStyles.visuallyHidden)
  })
})
