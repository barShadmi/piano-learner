// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import AppearanceControl from './AppearanceControl'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement

beforeEach(() => {
  window.localStorage.clear()
  document.documentElement.removeAttribute('data-theme')
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

const radios = (scope: ParentNode = host): HTMLInputElement[] => [...scope.querySelectorAll<HTMLInputElement>('input[type="radio"]')]

describe('AppearanceControl', () => {
  it('offers Auto, Light and Dark as radio buttons in one group named Appearance', async () => {
    await act(async () => root.render(<AppearanceControl />))
    const group = host.querySelector('[role="radiogroup"]') as HTMLElement
    expect(group.getAttribute('aria-label')).toBe('Appearance')
    expect(radios(group).map((r) => r.closest('label')?.textContent)).toEqual(['Auto', 'Light', 'Dark'])
  })

  it('checks the stored choice, and Auto when nothing is stored', async () => {
    window.localStorage.setItem('theme', 'light')
    await act(async () => root.render(<AppearanceControl />))
    expect(radios().map((r) => r.checked)).toEqual([false, true, false])
  })

  it('checks Auto when nothing is stored', async () => {
    await act(async () => root.render(<AppearanceControl />))
    expect(radios().map((r) => r.checked)).toEqual([true, false, false])
  })

  it('gives each control its own radio name, so two controls on one page do not share a choice', async () => {
    await act(async () => root.render(<><AppearanceControl /><AppearanceControl /></>))
    const names = new Set(radios().map((r) => r.name))
    expect(names.size).toBe(2)
  })

  it('gives the chosen label its own class, so it reads without colour alone', async () => {
    window.localStorage.setItem('theme', 'dark')
    await act(async () => root.render(<AppearanceControl />))
    const chosen = radios().find((r) => r.checked)?.closest('label') as HTMLElement
    const other = radios().find((r) => !r.checked)?.closest('label') as HTMLElement
    expect(chosen.className).not.toBe(other.className)
  })

  it('saves and applies the theme when a radio is chosen', async () => {
    await act(async () => root.render(<AppearanceControl />))
    const dark = radios()[2]
    await act(async () => dark.click())
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(window.localStorage.getItem('theme')).toBe('dark')
  })

  it('shows a choice made in one control as checked in the other, mounted on the same page', async () => {
    await act(async () => root.render(<><AppearanceControl /><AppearanceControl /></>))
    const [first, second] = [0, 1].map((i) => host.querySelectorAll<HTMLElement>('[role="radiogroup"]')[i])
    const darkFirst = radios(first)[2]
    await act(async () => darkFirst.click())
    expect(radios(second).map((r) => r.checked)).toEqual([false, false, true])
    expect(radios(first).map((r) => r.checked)).toEqual([false, false, true])
  })
})
