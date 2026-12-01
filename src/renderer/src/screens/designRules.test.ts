import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// CSS cannot be run in unit tests, so these check the rules in the files; the e2e checks the pixels.
const play = readFileSync(new URL('./Play.module.css', import.meta.url), 'utf8')
const keyboard = readFileSync(new URL('../keyboard/Keyboard.module.css', import.meta.url), 'utf8')
const sheet = readFileSync(new URL('../sheet/SheetView.module.css', import.meta.url), 'utf8')

const block = (css: string, selector: string): string => {
  const start = css.indexOf(`\n${selector} {`)
  expect(start, selector).toBeGreaterThanOrEqual(0)
  return css.slice(start, css.indexOf('}', start) + 1)
}

describe('Practice group', () => {
  it('is only as wide as its controls, at the left, and never wider than the page', () => {
    const rule = block(play, '.practice')
    expect(rule).toMatch(/width:\s*fit-content/)
    expect(rule).toMatch(/align-self:\s*flex-start/)
    expect(rule).toMatch(/max-width:\s*100%/)
  })
})

describe('sheet host', () => {
  it('has --space-2 above the music, so the tempo mark is not cut', () => {
    expect(block(sheet, '.host')).toMatch(/padding:\s*var\(--space-2\) var\(--space-4\) var\(--space-3\)/)
  })
})

describe('look-only key outline', () => {
  it('uses spacing tokens for its rings, not loose pixel values', () => {
    const rule = block(keyboard, ".key[data-state='look']")
    expect(rule).toMatch(/inset 0 0 0 var\(--space-1\) var\(--key-black\)/)
    expect(rule).not.toMatch(/\d+px/)
    // On a black key the ring takes the white key colour, so it shows in both themes.
    const black = block(keyboard, ".black[data-state='look']")
    expect(black).toMatch(/inset 0 0 0 var\(--space-1\) var\(--key-white\)/)
    expect(black).not.toMatch(/\d+px/)
  })
})
