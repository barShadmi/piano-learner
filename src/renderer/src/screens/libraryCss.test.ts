import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync(new URL('./Library.module.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const rule = (selector: string): string => {
  const start = css.indexOf(`${selector} {`)
  expect(start, selector).toBeGreaterThanOrEqual(0)
  return css.slice(start, css.indexOf('}', start) + 1)
}

describe('Library.module.css (HIG pilot)', () => {
  it('puts the groups on --surface with radius 3 and no heavy border or shadow', () => {
    const panel = rule('.panel')
    expect(panel).toMatch(/background:\s*var\(--surface\)/)
    expect(panel).toMatch(/border-radius:\s*var\(--radius-3\)/)
    expect(panel).not.toMatch(/border:/)
    expect(panel).not.toMatch(/shadow/)
  })
  it('sets the large title and section titles semibold at the scale sizes', () => {
    expect(rule('.title')).toMatch(/font-size:\s*var\(--text-2xl\)[\s\S]*font-weight:\s*600/)
    expect(rule('.sectionTitle')).toMatch(/font-size:\s*var\(--text-lg\)[\s\S]*font-weight:\s*600/)
  })
  it('makes rows 52 px high with a separator inset by --space-4', () => {
    expect(rule('.row')).toMatch(/min-height:\s*calc\(var\(--space-7\) \+ var\(--space-1\)\)/)
    expect(rule('.row::after')).toMatch(/left:\s*var\(--space-4\)/)
  })
  it('has a translucent header with an opaque --bg fallback and a hairline', () => {
    const header = rule('.header')
    expect(header).toMatch(/background:\s*var\(--bg\);[\s\S]*backdrop-filter/)
    expect(header).toMatch(/border-bottom:\s*1px solid var\(--border\)/)
  })
  it('has a plain text style for minor actions', () => {
    expect(rule('button.plain')).toMatch(/background:\s*transparent/)
  })
  it('writes no loose colours', () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,6}\b|rgba?\(/i)
  })
})
