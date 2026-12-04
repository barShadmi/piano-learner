// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SongSettings from './SongSettings'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement
const handlers = {
  onChange: vi.fn(),
  onKeepTempo: vi.fn(),
  onReset: vi.fn(),
  onConfirm: vi.fn(),
  onCancel: vi.fn()
}
const BASE = { bpm: 100, tempoUnsure: false, beatsPerBar: 4 as 3 | 4, pickup: 0, keyFifths: 0, usingGuess: true, pending: false, said: '', tempoKept: false }

beforeEach(() => {
  for (const fn of Object.values(handlers)) fn.mockReset()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

async function show(props: Partial<typeof BASE> = {}): Promise<void> {
  await act(async () => {
    root.render(<SongSettings {...BASE} {...props} {...handlers} />)
  })
}
const text = (): string => host.textContent ?? ''
const button = (name: string): HTMLButtonElement | undefined =>
  [...host.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent?.replace(/^✓/, "")) === name)
const click = (name: string) =>
  act(async () => {
    button(name)?.click()
  })
const select = (label: string): HTMLSelectElement =>
  [...host.querySelectorAll('label')].find((l) => l.querySelector('span')?.textContent === label)!.querySelector('select')!
const choose = (el: HTMLSelectElement, value: string) =>
  act(async () => {
    el.value = value
    el.dispatchEvent(new Event('change', { bubbles: true }))
  })

describe('SongSettings', () => {
  it('is a closed box whose summary says the settings in plain words', async () => {
    await show()
    const details = host.querySelector('details')!
    expect(details.open).toBe(false)
    expect(host.querySelector('summary')?.textContent).toBe('Song settings: quarter note 0.6 s, 4 beats a bar, no pickup, C major or A minor, no sharps or flats')
    expect(host.querySelector('section')?.getAttribute('aria-labelledby')).toBe(host.querySelector('summary')?.id)
    await show({ bpm: 90, beatsPerBar: 3, pickup: 4, keyFifths: -1 })
    expect(host.querySelector('summary')?.textContent).toBe('Song settings: quarter note 0.7 s, 3 beats a bar, 1 beat pickup, F major or D minor, 1 flat')
  })

  it('says in plain words that this changes how notes are written, not how the song sounds', async () => {
    await show()
    expect(text()).toContain('The app worked these out from the video. Change them if the notes look wrong.')
    expect(text()).toContain('This changes how the notes are written, not how the song sounds. To practise slower, use Speed on the Play screen.')
  })

  it('opens on its own only when the app is not sure or the note lengths look slow or fast', async () => {
    await show({ bpm: 100 })
    expect(host.querySelector('details')?.open).toBe(false)
    await show({ bpm: 100, tempoUnsure: true })
    expect(host.querySelector('details')?.open).toBe(true)
  })

  it('opens for a slow or fast speed even when the app is sure', async () => {
    await show({ bpm: 55 })
    expect(host.querySelector('details')?.open).toBe(true)
    await show({ bpm: 200 })
    expect(host.querySelector('details')?.open).toBe(true)
  })

  it('says how long a quarter note is, and the beats a minute, with "(not sure)" only when unsure', async () => {
    await show({ bpm: 96 })
    expect(host.querySelector('[aria-label="Note lengths"] p')?.textContent).toBe('A quarter note is 0.6 s (96 beats a minute)')
    await show({ bpm: 96, tempoUnsure: true })
    expect(host.querySelector('[aria-label="Note lengths"] p')?.textContent).toBe('A quarter note is 0.6 s (96 beats a minute, not sure)')
  })

  it('has buttons that make the notes twice or half as long', async () => {
    await show({ bpm: 90 })
    await click('Make notes half as long')
    expect(handlers.onChange).toHaveBeenLastCalledWith({ bpm: 45 })
    await click('Make notes twice as long')
    expect(handlers.onChange).toHaveBeenLastCalledWith({ bpm: 180 })
    expect(text()).not.toContain('speed')
  })

  it('turns a note-length button off at the limit and does nothing when it is pressed', async () => {
    await show({ bpm: 300 })
    expect(button('Make notes twice as long')?.getAttribute('aria-disabled')).toBe('true')
    await click('Make notes twice as long')
    expect(handlers.onChange).not.toHaveBeenCalled()
  })

  it('shows the bar length as two buttons, the chosen one pressed with a tick that is not read out', async () => {
    await show({ beatsPerBar: 3 })
    expect(button('3 beats (3/4)')?.getAttribute('aria-pressed')).toBe('true')
    expect(button('4 beats (4/4)')?.getAttribute('aria-pressed')).toBe('false')
    const tick = button('3 beats (3/4)')?.querySelector('span[aria-hidden="true"]')
    expect(tick?.textContent).toBe('✓')
    expect(button('4 beats (4/4)')?.querySelector('span[aria-hidden="true"]')).toBeNull()
    expect(button('3 beats (3/4)')?.getAttribute('aria-disabled')).toBeNull()
    await click('4 beats (4/4)')
    expect(handlers.onChange).toHaveBeenLastCalledWith({ beatsPerBar: 4 })
  })

  it('does not ask again for the bar length that is already chosen', async () => {
    await show({ beatsPerBar: 4 })
    await click('4 beats (4/4)')
    expect(handlers.onChange).not.toHaveBeenCalled()
  })

  it('has a labelled pickup list for the bar length, in beats or sixteenth notes', async () => {
    await show({ beatsPerBar: 4, pickup: 4 })
    const pickup = select('Notes before bar 1 (pickup)')
    expect(pickup.value).toBe('4')
    expect([...pickup.options].map((o) => o.textContent)).toEqual([
      'None',
      '1 sixteenth note',
      '2 sixteenth notes',
      '3 sixteenth notes',
      '1 beat',
      '5 sixteenth notes',
      '6 sixteenth notes',
      '7 sixteenth notes',
      '2 beats',
      '9 sixteenth notes',
      '10 sixteenth notes',
      '11 sixteenth notes',
      '3 beats',
      '13 sixteenth notes',
      '14 sixteenth notes',
      '15 sixteenth notes'
    ])
    await choose(pickup, '8')
    expect(handlers.onChange).toHaveBeenLastCalledWith({ pickup: 8 })
  })

  it('has a shorter pickup list in 3/4', async () => {
    await show({ beatsPerBar: 3 })
    expect(select('Notes before bar 1 (pickup)').options).toHaveLength(12)
  })

  it('has a labelled key list from seven flats to seven sharps, each naming both keys', async () => {
    await show({ keyFifths: -2 })
    const key = select('Key')
    expect(key.options).toHaveLength(15)
    expect(key.value).toBe('-2')
    expect(key.selectedOptions[0].textContent).toBe('B♭ major or G minor, 2 flats')
    await choose(key, '1')
    expect(handlers.onChange).toHaveBeenLastCalledWith({ keyFifths: 1 })
  })

  it('has Use the app\'s guess, which is off while the guess is in use', async () => {
    await show({ usingGuess: true })
    expect(button("Use the app's guess")?.getAttribute('aria-disabled')).toBe('true')
    await click("Use the app's guess")
    expect(handlers.onReset).not.toHaveBeenCalled()
    await show({ usingGuess: false })
    await click("Use the app's guess")
    expect(handlers.onReset).toHaveBeenCalledTimes(1)
  })

  it('shows what was said after a change, inside the box, as a status', async () => {
    await show({ said: 'Notes are now twice as long.' })
    const status = host.querySelector('details [role="status"]')
    expect(status?.textContent).toBe('Notes are now twice as long.')
  })

  describe('the question about the note lengths', () => {
    it('asks about slow note lengths, with a button to make them longer and one to keep them', async () => {
      await show({ bpm: 55, tempoUnsure: true })
      expect(text()).toContain('The notes look very short (many eighths and sixteenths). Make them twice as long?')
      await click('Make them longer')
      expect(handlers.onChange).toHaveBeenLastCalledWith({ bpm: 110 })
      await click('Keep them')
      expect(handlers.onKeepTempo).toHaveBeenCalledTimes(1)
    })

    it('asks about fast note lengths, with a button to make them shorter', async () => {
      await show({ bpm: 200, tempoUnsure: true })
      expect(text()).toContain('The notes look very long. Make them half as long?')
      await click('Make them shorter')
      expect(handlers.onChange).toHaveBeenLastCalledWith({ bpm: 100 })
    })

    it('says the lengths are a guess, with a way to keep them, for a speed in between', async () => {
      await show({ bpm: 100, tempoUnsure: true })
      expect(text()).toContain('The note lengths are a guess. If they look too long or too short, use the buttons below.')
      expect(button('Make them longer')).toBeUndefined()
      expect(button('Keep them')).toBeDefined()
    })

    it('asks when the lengths look slow or fast even if the app is sure', async () => {
      await show({ bpm: 55, tempoUnsure: false })
      expect(text()).toContain('Make them twice as long?')
      await show({ bpm: 200, tempoUnsure: false })
      expect(text()).toContain('Make them half as long?')
    })

    it('shows nothing when the app is sure and the lengths look ordinary', async () => {
      await show({ bpm: 100, tempoUnsure: false })
      expect(button('Keep them')).toBeUndefined()
      expect(text()).not.toContain('Make them')
    })

    it('does not ask when the note lengths were already kept, and the box stays closed', async () => {
      await show({ bpm: 55, tempoKept: true })
      expect(button('Keep them')).toBeUndefined()
      expect(host.querySelector('details')?.open).toBe(false)
    })

    const question = (): Element | null => host.querySelector('[role="group"][aria-label="Are the notes too short or too long?"]')

    it('does not ask right after Bar made the notes half or twice as long himself', async () => {
      await show({ bpm: 200, tempoUnsure: true })
      expect(question()).not.toBeNull()
      handlers.onChange.mockImplementation(() => {})
      await click('Make notes half as long')
      // The screen answers with the new number of beats a minute.
      await show({ bpm: 100, tempoUnsure: true })
      expect(question()).toBeNull()
      await show({ bpm: 55, tempoUnsure: true })
      expect(question()).not.toBeNull()
      await click('Make notes twice as long')
      await show({ bpm: 110, tempoUnsure: true })
      expect(question()).toBeNull()
    })

    it('hides the question after Keep them, and puts focus on Make notes twice as long', async () => {
      await show({ bpm: 55, tempoUnsure: false })
      await click('Keep them')
      expect(button('Keep them')).toBeUndefined()
      expect(document.activeElement).toBe(button('Make notes twice as long'))
    })

    it('puts focus on Make notes twice as long after Make them longer', async () => {
      await show({ bpm: 55, tempoUnsure: true })
      await click('Make them longer')
      expect(document.activeElement).toBe(button('Make notes twice as long'))
    })
  })

  describe('when the change would drop notes Bar edited', () => {
    it('warns in plain words and asks, with Keep my changes in focus', async () => {
      await show({ pending: true })
      const warning = host.querySelector('[role="alert"]')
      expect(warning?.textContent).toBe(
        'You changed some notes by hand. This change reads the notes again from the video, so those changes are lost. Undo brings them back.'
      )
      expect(document.activeElement).toBe(button('Keep my changes'))
      await click('Change and drop my changes')
      expect(handlers.onConfirm).toHaveBeenCalledTimes(1)
      await click('Keep my changes')
      expect(handlers.onCancel).toHaveBeenCalledTimes(1)
    })

    it('opens the box when a warning waits', async () => {
      await show({ pending: true })
      expect(host.querySelector('details')?.open).toBe(true)
    })

    it('puts focus back on the control that started the change when the question is answered', async () => {
      await show({ bpm: 100 })
      host.querySelector('details')!.open = true
      const starter = button('3 beats (3/4)')!
      await act(async () => starter.focus())
      await show({ pending: true })
      expect(document.activeElement).toBe(button('Keep my changes'))
      await show({ pending: false })
      expect(document.activeElement).toBe(starter)
    })

    it('puts focus on the box summary when nothing started the change', async () => {
      await show({ pending: true })
      await show({ pending: false })
      expect(document.activeElement).toBe(host.querySelector('summary'))
    })

    it('shows no warning when nothing waits', async () => {
      await show({ pending: false })
      expect(host.querySelector('[role="alert"]')).toBeNull()
    })
  })

  it('labels every control, so none is nameless', async () => {
    await show({ tempoUnsure: true, bpm: 55 })
    for (const b of host.querySelectorAll('button')) expect((b.getAttribute('aria-label') ?? b.textContent ?? '').trim()).not.toBe('')
    for (const s of host.querySelectorAll('select')) expect(s.closest('label')?.textContent ?? '').not.toBe('')
  })
})
