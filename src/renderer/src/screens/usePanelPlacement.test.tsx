// @vitest-environment jsdom
import { act, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { usePanelPlacement } from './usePanelPlacement'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function Probe({ open, dock }: { open: boolean; dock?: boolean }) {
  const button = useRef<HTMLButtonElement>(null)
  const style = usePanelPlacement(open, button, 'legend', dock)
  return (
    <div>
      <button ref={button}>b</button>
      <p id="legend">legend</p>
      <div id="out" data-top={style.top} data-max={style.maxHeight} data-right={String(style.right)} data-left={String(style.left)} />
    </div>
  )
}

let root: Root
let host: HTMLElement
let keyboard: HTMLElement

const rect = (top: number, bottom: number, left = 0, right = 100): DOMRect =>
  ({ top, bottom, left, right, width: right - left, height: bottom - top, x: left, y: top, toJSON: () => ({}) }) as DOMRect
const size = (w: number, h: number): void => {
  Object.defineProperty(window, 'innerWidth', { value: w, configurable: true })
  Object.defineProperty(window, 'innerHeight', { value: h, configurable: true })
}
const out = (): HTMLElement => host.querySelector('#out')!

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  keyboard = document.createElement('div')
  keyboard.setAttribute('role', 'img')
  keyboard.setAttribute('aria-label', 'Piano keyboard')
  document.body.append(keyboard)
  root = createRoot(host)
  size(1280, 800)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  keyboard.remove()
})

describe('usePanelPlacement', () => {
  it('measures the anchor and the keyboard when it opens, and again when the window is resized', async () => {
    await act(async () => root.render(<Probe open={false} />))
    const legend = host.querySelector('#legend') as HTMLElement
    legend.getBoundingClientRect = () => rect(70, 90)
    keyboard.getBoundingClientRect = () => rect(640, 800)
    await act(async () => root.render(<Probe open />))
    expect(out().dataset['top']).toBe('94')
    expect(Number(out().dataset['max'])).toBe(640 - 4 - 94)

    // The window gets shorter: the keyboard and the legend move, and the panel follows.
    size(1024, 640)
    keyboard.getBoundingClientRect = () => rect(480, 640)
    legend.getBoundingClientRect = () => rect(60, 80)
    await act(async () => {
      window.dispatchEvent(new Event('resize'))
    })
    expect(out().dataset['top']).toBe('84')
    expect(Number(out().dataset['max'])).toBe(480 - 4 - 84)
  })

  it('docks to the right edge of the stage element when asked', async () => {
    const stage = document.createElement('div')
    stage.setAttribute('data-stage', '')
    stage.getBoundingClientRect = () => rect(100, 700, 100, 1180)
    document.body.append(stage)
    try {
      await act(async () => root.render(<Probe open dock />))
      expect(out().dataset['right']).toBe('100')
      expect(out().dataset['left']).toBe('auto')
    } finally {
      stage.remove()
    }
  })

  it('stops listening to resize when it closes', async () => {
    await act(async () => root.render(<Probe open />))
    const legend = host.querySelector('#legend') as HTMLElement
    legend.getBoundingClientRect = () => rect(70, 90)
    await act(async () => root.render(<Probe open={false} />))
    const before = out().dataset['top']
    legend.getBoundingClientRect = () => rect(10, 20)
    await act(async () => {
      window.dispatchEvent(new Event('resize'))
    })
    expect(out().dataset['top']).toBe(before)
  })
})
