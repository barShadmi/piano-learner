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
const BASE = { bpm: 100, tempoUnsure: false, beatsPerBar: 4 as 3 | 4, pickup: 0, keyFifths: 0, usingGuess: true, pending: false }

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
  [...host.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name)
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
  it('has a heading and says in plain words that the song sounds the same', async () => {
    await show()
    expect(host.querySelector('h2')?.textContent).toBe('Song settings')
    expect(text()).toContain('The song sounds the same.')
  })

  it('shows the speed in beats a minute, with "(not sure)" only when the app is not sure', async () => {
    await show({ bpm: 96 })
    expect(text()).toContain('96 beats a minute')
    expect(text()).not.toContain('not sure')
    await show({ bpm: 96, tempoUnsure: true })
    expect(text()).toContain('96 beats a minute (not sure)')
  })

  it('has Half speed and Double speed, which ask for half and double the speed', async () => {
    await show({ bpm: 90 })
    await click('Half speed')
    expect(handlers.onChange).toHaveBeenLastCalledWith({ bpm: 45 })
    await click('Double speed')
    expect(handlers.onChange).toHaveBeenLastCalledWith({ bpm: 180 })
  })

  it('turns a speed button off at the limit and does nothing when it is pressed', async () => {
    await show({ bpm: 300 })
    expect(button('Double speed')?.getAttribute('aria-disabled')).toBe('true')
    await click('Double speed')
    expect(handlers.onChange).not.toHaveBeenCalled()
  })

  it('shows the time signature as two buttons, the chosen one pressed', async () => {
    await show({ beatsPerBar: 3 })
    expect(button('3/4')?.getAttribute('aria-pressed')).toBe('true')
    expect(button('4/4')?.getAttribute('aria-pressed')).toBe('false')
    await click('4/4')
    expect(handlers.onChange).toHaveBeenLastCalledWith({ beatsPerBar: 4 })
  })

  it('does not ask again for the time signature that is already chosen', async () => {
    await show({ beatsPerBar: 4 })
    await click('4/4')
    expect(handlers.onChange).not.toHaveBeenCalled()
  })

  it('has a labelled pickup list for the bar length, in beats or sixteenth notes', async () => {
    await show({ beatsPerBar: 4, pickup: 4 })
    const pickup = select('Pickup')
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
    expect(select('Pickup').options).toHaveLength(12)
  })

  it('has a labelled key list from seven flats to seven sharps', async () => {
    await show({ keyFifths: -2 })
    const key = select('Key')
    expect(key.options).toHaveLength(15)
    expect(key.value).toBe('-2')
    expect(key.selectedOptions[0].textContent).toBe('B♭ major, 2 flats')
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

  describe('when the app is not sure about the speed', () => {
    it('asks "This looks slow. Double speed?" for a slow speed, with a button to double and one to keep it', async () => {
      await show({ bpm: 55, tempoUnsure: true })
      expect(text()).toContain('This looks slow. Double speed?')
      await click('Double it')
      expect(handlers.onChange).toHaveBeenLastCalledWith({ bpm: 110 })
      await click('Keep it')
      expect(handlers.onKeepTempo).toHaveBeenCalledTimes(1)
    })

    it('asks about half speed for a fast speed', async () => {
      await show({ bpm: 200, tempoUnsure: true })
      expect(text()).toContain('This looks fast. Half speed?')
      await click('Halve it')
      expect(handlers.onChange).toHaveBeenLastCalledWith({ bpm: 100 })
    })

    it('says it is only a guess, with a way to keep it, for a speed in between', async () => {
      await show({ bpm: 100, tempoUnsure: true })
      expect(text()).toContain('The speed is only a guess. If the notes look too long or too short, try Half speed or Double speed.')
      expect(button('Double it')).toBeUndefined()
      expect(button('Keep it')).toBeDefined()
    })

    it('shows nothing about it when the app is sure', async () => {
      await show({ bpm: 55, tempoUnsure: false })
      expect(text()).not.toContain('This looks slow')
      expect(button('Keep it')).toBeUndefined()
    })
  })

  describe('when the change would drop notes Bar edited', () => {
    it('warns in plain words and asks, with Keep my changes in focus', async () => {
      await show({ pending: true })
      const warning = host.querySelector('[role="alert"]')
      expect(warning?.textContent).toContain('You changed some notes by hand.')
      expect(warning?.textContent).toContain('Undo brings them back.')
      expect(document.activeElement).toBe(button('Keep my changes'))
      await click('Change and drop my changes')
      expect(handlers.onConfirm).toHaveBeenCalledTimes(1)
      await click('Keep my changes')
      expect(handlers.onCancel).toHaveBeenCalledTimes(1)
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
