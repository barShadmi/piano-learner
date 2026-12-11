import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// A text field needs an edge with 3:1 contrast against the page, so its shape can be seen (WCAG 1.4.11).
const rule = (file: string, selector: string): string => {
  const css = readFileSync(new URL(file, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const start = css.indexOf(`\n${selector} {`)
  expect(start, `${file} ${selector}`).toBeGreaterThanOrEqual(0)
  return css.slice(start, css.indexOf('}', start) + 1)
}

describe('text fields have a strong edge', () => {
  it.each([
    ['Library.module.css', '.search'],
    ['Video.module.css', '.field'],
    ['Review.module.css', '.input'],
    ['VideoCalibrate.module.css', '.field']
  ])('%s %s', (file, selector) => {
    expect(rule(file, selector)).toMatch(/border:\s*1px solid var\(--border-strong\)/)
  })
})
