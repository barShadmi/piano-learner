import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// CSS cannot be run in unit tests, so these check the rules in the file; the e2e checks the pixels.
const css = readFileSync(new URL('./Hands.module.css', import.meta.url), 'utf8')
const code = css.replace(/\/\*[\s\S]*?\*\//g, '')

describe('Hands.module.css', () => {
  it('glides with the duration and easing tokens, not loose values', () => {
    expect(code).not.toMatch(/\d+ms/)
    expect(code).not.toMatch(/cubic-bezier/)
    expect(code).toMatch(/transform var\(--dur-fast\) var\(--ease\)/)
    expect(code).toMatch(/opacity var\(--dur-fast\) var\(--ease\)/)
  })

  it('does not transition an SVG group: each hand part is its own element', () => {
    expect(code).not.toMatch(/\bg\b\s*[{,]/)
  })

  it('draws stroke widths as plain pixels, not spacing tokens', () => {
    const widths = [...code.matchAll(/stroke-width:\s*([^;]+);/g)].map((m) => m[1])
    expect(widths.length).toBeGreaterThan(0)
    for (const w of widths) expect(w).toMatch(/^\d+px$/)
  })

  it('outlines a hand with its soft colour in the dark theme, keeping the hand colour as the fill', () => {
    const dark = code.slice(code.indexOf("[data-theme='dark']"))
    expect(dark).toMatch(/stroke:\s*var\(--hand-soft\)/)
    expect(code).toMatch(/--hand-soft:\s*var\(--hand-right-soft\)/)
    expect(code).toMatch(/--hand-soft:\s*var\(--hand-left-soft\)/)
    expect(code).toMatch(/fill:\s*var\(--hand\)/)
  })
})
