// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { keepsFocus } from './routeFocus'

afterEach(() => {
  document.body.innerHTML = ''
})

function page(): { toggle: HTMLElement; link: HTMLElement; inMain: HTMLElement } {
  document.body.innerHTML = `
    <aside><nav><a id="link" href="#/">Songs</a></nav></aside>
    <header><button id="toggle">x</button><h1>Title</h1></header>
    <main><button id="inMain">y</button></main>`
  const get = (id: string): HTMLElement => document.getElementById(id) as HTMLElement
  return { toggle: get('toggle'), link: get('link'), inMain: get('inMain') }
}

describe('keepsFocus', () => {
  it('keeps the focus when it is inside the screen (main)', () => {
    expect(keepsFocus(page().inMain, false, 'sound')).toBe(true)
  })
  it('moves the focus to the heading when it is on the sidebar button or the toolbar', () => {
    expect(keepsFocus(page().toggle, false, 'sound')).toBe(false)
  })
  it('moves the focus from the sidebar, except when a Library filter is chosen on the Library', () => {
    const { link } = page()
    expect(keepsFocus(link, false, 'sound')).toBe(false)
    expect(keepsFocus(link, true, 'library')).toBe(true)
    expect(keepsFocus(link, false, 'library')).toBe(false)
  })
  it('moves the focus when nothing has it', () => {
    expect(keepsFocus(null, false, 'sound')).toBe(false)
    expect(keepsFocus(document.body, false, 'sound')).toBe(false)
  })
})
