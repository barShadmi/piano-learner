import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// CSS cannot run in unit tests, so these check the rules in the file; the screenshots check the pixels.
const css = readFileSync(new URL('./Review.module.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const tsx = (name: string): string => readFileSync(new URL(`./${name}`, import.meta.url), 'utf8')

describe('the review screen look (Review.module.css)', () => {
  it('shows the hand of a note by its fill and its row, with no coloured bar on the left edge of the chip', () => {
    expect(css).not.toMatch(/\.chip[^{]*\{[^}]*border-left/)
    expect(css).toMatch(/\.chip\[data-hand='right'\]\s*\{[^}]*--hand-right-soft/)
    expect(css).toMatch(/\.chip\[data-hand='left'\]\s*\{[^}]*--hand-left-soft/)
  })

  it('groups the toolbar controls: listening, checking notes and undoing each in a group with a hairline between', () => {
    expect(css).toMatch(/\.controlGroup\s*\{/)
    expect(css).toMatch(/\.controlGroup \+ \.controlGroup\s*\{[^}]*border-left:\s*1px solid var\(--border\)/)
    const groups = [...tsx('ReviewToolbar.tsx').matchAll(/role="group" aria-label="([^"]+)"/g)].map((m) => m[1])
    expect(groups).toEqual(['Listen', 'Check the notes', 'Undo'])
  })

  it('keeps the place of the sound mark after the bar name, so the title starts at the same x as the hand names', () => {
    const notes = tsx('ReviewNotes.tsx')
    const title = notes.slice(notes.indexOf('<h3'), notes.indexOf('</h3>'))
    expect(title.indexOf('Bar {group.measure + 1}')).toBeGreaterThan(-1)
    expect(title.indexOf('Bar {group.measure + 1}')).toBeLessThan(title.indexOf('data-sounding-mark'))
  })
})
