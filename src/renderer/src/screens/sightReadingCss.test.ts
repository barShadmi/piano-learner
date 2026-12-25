import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// CSS cannot run in unit tests, so this checks the rules in the file; the e2e and the screenshots check the pixels.
const css = readFileSync(new URL('./SightReading.module.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

describe('SightReading.module.css', () => {
  it('uses only tokens: no colour, no pixel size and no shadow of its own', () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(css).not.toMatch(/\brgba?\(|\bhsla?\(/)
    expect(css).not.toMatch(/box-shadow|backdrop-filter/)
    // Every size, gap and radius is a token (or a sum of tokens); the only px value allowed is the 2 px focus ring.
    for (const match of css.matchAll(/(-?\d*\.?\d+)px/g)) expect(match[0]).toBe('2px')
  })

  it('draws every colour, space and type size from a var()', () => {
    for (const match of css.matchAll(/\b(color|background|gap|margin[a-z-]*|padding[a-z-]*|font-size|border-radius):\s*([^;]+);/g)) {
      const value = match[2].trim()
      if (/^(0|auto)$/.test(value)) continue
      expect(value, match[0]).toMatch(/var\(--/)
    }
  })

  it('gives the sheet a box of its own height to scroll in, about 200 px so New line and Try again fit at 1024 x 640', () => {
    expect(css).toMatch(/\.sheet\s*{[^}]*display:\s*flex[^}]*height:\s*calc\(var\(--space-9\) \* 2 \+ var\(--space-5\)\)/)
  })

  it('keeps a focus ring on the result box', () => {
    expect(css).toMatch(/\.result:focus-visible\s*{[^}]*outline:\s*2px solid var\(--accent\)/)
  })
})
