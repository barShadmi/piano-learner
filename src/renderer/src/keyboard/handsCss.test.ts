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

  it('the dark hand outline is only the soft colour because the full hand colour is under 3:1 on the keys; the dark edge stays on top', () => {
    const tokens = readFileSync(new URL('../../styles/tokens.css', import.meta.url), 'utf8')
    const dark = tokens.slice(tokens.indexOf("[data-theme='dark']"))
    const get = (name: string): string => new RegExp(`${name}:\\s*(#[0-9a-f]{6})`, 'i').exec(dark)![1]
    const lum = (hex: string): number => {
      const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
    }
    const ratio = (a: string, b: string): number => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05)
    const key = get('--key-white')
    const fullFails = ['--hand-right', '--hand-left'].some((n) => ratio(get(n), key) < 3)
    const stroke = code.slice(code.indexOf("[data-theme='dark']"))
    if (fullFails) {
      expect(stroke).toMatch(/stroke:\s*var\(--hand-soft\)/)
      expect(code).toMatch(/\.edge\s*{[^}]*stroke:\s*var\(--key-black\);[^}]*stroke-width:\s*1px/)
    } else {
      expect(stroke).not.toMatch(/stroke:\s*var\(--hand-soft\)/)
    }
    // The fill is the same in both themes: no dark-only fill-opacity.
    expect(stroke.split('}')[0]).not.toMatch(/fill-opacity/)
  })
})
