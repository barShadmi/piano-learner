// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import FlowSteps from './FlowSteps'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

const items = (): HTMLElement[] => [...host.querySelectorAll<HTMLElement>('li')]

describe('FlowSteps (the step chips of the scan and video flows)', () => {
  it('lists the five scan steps as chips with a number and a word each', async () => {
    await act(async () => root.render(<FlowSteps flow="scan" current="pages" />))
    expect(host.querySelector('ol')?.getAttribute('aria-label')).toBe('Steps')
    expect(items().map((li) => li.textContent?.replace(/, (done|now)$/, ''))).toEqual(['1Pages', '2Clean up', '3Lines', '4Read', '5Check'])
  })

  it('lists the four video steps', async () => {
    await act(async () => root.render(<FlowSteps flow="video" current="video" />))
    expect(items().map((li) => li.textContent?.replace(/, (done|now)$/, ''))).toEqual(['1Video', '2Mark the keys', '3Read', '4Check'])
  })

  it('marks the current step with aria-current and says done for the steps before it, so colour is not the only signal', async () => {
    await act(async () => root.render(<FlowSteps flow="scan" current="lines" />))
    const [pages, clean, lines, read] = items()
    expect(lines.getAttribute('aria-current')).toBe('step')
    expect(pages.getAttribute('aria-current')).toBeNull()
    expect(pages.textContent).toContain('done')
    expect(clean.textContent).toContain('done')
    expect(lines.textContent).not.toContain('done')
    expect(read.textContent).not.toContain('done')
    // A done step shows a check mark that is not read aloud twice.
    expect(pages.querySelector('[aria-hidden="true"]')?.textContent).toBe('✓')
    expect(pages.textContent).toBe('✓Pages, done')
  })

  it('has no heading, so a screen keeps its one h1', async () => {
    await act(async () => root.render(<FlowSteps flow="scan" current="pages" />))
    expect(host.querySelector('h1, h2, h3')).toBeNull()
  })

  it('ticks no earlier step on an empty or error screen, where nothing before it was done', async () => {
    await act(async () => root.render(<FlowSteps flow="scan" current="lines" empty />))
    expect(items().map((li) => li.textContent)).toEqual(['1Pages', '2Clean up', '3Lines', '4Read', '5Check'])
    expect(host.querySelector('[aria-hidden="true"]')).toBeNull()
    expect(host.textContent).not.toContain('done')
    // The screen is still the current step.
    expect(items()[2].getAttribute('aria-current')).toBe('step')
  })

  it('says "Step 2 of 4: Mark the keys" in one line for the screen that hides the chips in a short window', async () => {
    await act(async () => root.render(<FlowSteps flow="video" current="mark" hideShort />))
    expect(host.querySelector('[data-step-line]')?.textContent).toBe('Step 2 of 4: Mark the keys')
  })

  it('has no one-line step text when the chips are always shown', async () => {
    await act(async () => root.render(<FlowSteps flow="video" current="mark" />))
    expect(host.querySelector('[data-step-line]')).toBeNull()
  })
})
