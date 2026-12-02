// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import PlayControls from './PlayControls'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement
let speeds: number[]

beforeEach(async () => {
  speeds = []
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
  it('says in its title what a clean run is, with the Play along timing', () => {
    const label = host.querySelector('label')!
    expect(label.getAttribute('title')).toBe('Clean run: 9 in 10 notes right and no wrong keys (in Play along, 7 in 10 on time too).')
  })
})
