import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// CSS cannot run in unit tests, so this checks the rules in the file; the e2e and the screenshots check the pixels.
const css = readFileSync(new URL('./DailyCard.module.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

describe('DailyCard.module.css', () => {
  it('uses only tokens: no colour, no pixel size and no shadow of its own', () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(css).not.toMatch(/\brgba?\(|\bhsla?\(/)
    expect(css).not.toMatch(/box-shadow|backdrop-filter/)
    // The only px values allowed are the 2 px focus ring and the 1 px hairline border.
    for (const match of css.matchAll(/(-?\d*\.?\d+)px/g)) expect(['1px', '2px', '44px']).toContain(match[0])
  })

  it('draws every colour, space and type size from a var()', () => {
    for (const match of css.matchAll(/\b(color|background|gap|margin[a-z-]*|padding[a-z-]*|font-size|border-radius):\s*([^;]+);/g)) {
      const value = match[2].trim()
      if (/^(0|auto)$/.test(value)) continue
      expect(value, match[0]).toMatch(/var\(--/)
    }
  })

  it('keeps a focus ring on the step links and a 44 px hit area', () => {
    expect(css).toMatch(/:focus-visible\s*{[^}]*outline:\s*2px solid var\(--accent\)/)
    expect(css).toMatch(/min-height:\s*44px/)
  })

  it('has no motion of its own, so reduced motion is respected', () => {
    expect(css).not.toMatch(/animation|transition/)
  })
})
