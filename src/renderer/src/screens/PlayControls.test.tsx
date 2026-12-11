// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import PlayControls from './PlayControls'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement
let speeds: number[]
let opened: boolean[]

beforeEach(async () => {
  speeds = []
  opened = []
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => {
    root.render(
      <PlayControls
        tempo={{ percent: 50, auto: true }}
        onTempo={(p) => speeds.push(p)}
        onKeepTempo={() => undefined}
        hands={{ choice: 'both', other: 'hear' }}
        onHands={() => undefined}
        loop={{ on: false, fromBar: 1, toBar: 1 }}
        barCount={4}
        onLoop={() => undefined}
        fingeredNotes={[]}
        measures={[]}
        onFinger={() => undefined}
        onResetBar={() => undefined}
        settingsOpen={false}
        onSettingsOpen={(open) => opened.push(open)}
      />
    )
  })
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

const press = async (el: Element, key: string): Promise<boolean> => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  await act(async () => {
    el.dispatchEvent(event)
  })
  return event.defaultPrevented
}
const minus = (): HTMLButtonElement => host.querySelector('button[aria-label^="Slower"]')!
const plus = (): HTMLButtonElement => host.querySelector('button[aria-label^="Faster"]')!

describe('the Speed stepper keys', () => {
  it('arrows move one step: left and down slower, right and up faster', async () => {
    await press(minus(), 'ArrowLeft')
    await press(minus(), 'ArrowDown')
    await press(plus(), 'ArrowRight')
    await press(plus(), 'ArrowUp')
    expect(speeds).toEqual([40, 40, 60, 60])
  })

  it('Home goes to the slowest step and End to the fastest', async () => {
    await press(plus(), 'Home')
    await press(plus(), 'End')
    expect(speeds).toEqual([25, 100])
  })

  it('keeps the page from scrolling on those keys, and leaves other keys alone', async () => {
    expect(await press(minus(), 'ArrowLeft')).toBe(true)
    expect(await press(minus(), 'Home')).toBe(true)
    expect(await press(minus(), 'a')).toBe(false)
  })

  it('the step-up checkbox next to it keeps its own keys: an arrow there does not change the speed', async () => {
    const box = host.querySelector('input[type="checkbox"]')!
    await press(box, 'ArrowRight')
    expect(speeds).toEqual([])
  })
})

describe('the step-up box', () => {
  it('says in a visible caption what a clean run is, in the percents the score uses', () => {
    const box = host.querySelector<HTMLInputElement>('input[type="checkbox"]')!
    const caption = document.getElementById(box.getAttribute('aria-describedby') ?? 'none')!
    expect(caption.textContent).toBe('Clean run: 90% of notes right and no wrong keys (Play along: 70% on time too).')
    expect(caption.className).not.toContain('visuallyHidden')
    expect(box.closest('label')?.hasAttribute('title')).toBe(false)
  })
})

describe('the Speed stepper label', () => {
  it('shows the word Speed beside the stepper, and the group keeps its name', () => {
    const speed = host.querySelector('[role="group"][aria-label="Speed"]')!
    const visible = [...speed.querySelectorAll('span')].filter((el) => !el.className.includes('visuallyHidden') && el.textContent === 'Speed')
    expect(visible).toHaveLength(1)
    expect(speed.querySelector('[data-speed-value]')?.textContent).toBe('50%')
  })
})

describe('the Settings button', () => {
  it('has the visible word Settings, says it is closed and what it controls, and asks to open the panel', async () => {
    const button = host.querySelector<HTMLButtonElement>('[aria-controls="play-settings-panel"]')!
    expect(button.textContent).toBe('Settings')
    expect(button.querySelector('svg')).not.toBeNull()
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(button.getAttribute('aria-controls')).toBe('play-settings-panel')
    await act(async () => button.click())
    expect(opened).toEqual([true])
  })

  it('keeps the panel in the page but hidden while it is closed, with the step-up box and the three menus in it', () => {
    const panel = host.querySelector<HTMLElement>('#play-settings-panel')!
    expect(panel.hidden).toBe(true)
    expect(panel.querySelector('input[type="checkbox"]')).not.toBeNull()
    for (const name of [/^Hands/, /^Loop/, /^Fingers/]) {
      expect([...panel.querySelectorAll('button')].some((b) => name.test(b.textContent ?? ''))).toBe(true)
    }
  })
})
