import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync(new URL('./Library.module.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const rule = (selector: string): string => {
  const start = css.indexOf(`\n${selector} {`)
  expect(start, selector).toBeGreaterThanOrEqual(0)
  return css.slice(start, css.indexOf('}', start) + 1)
}

describe('Library.module.css (reference look)', () => {
  it('puts the song table on --surface, radius 3, with a hairline and no shadow', () => {
    const panel = rule('.panel')
    expect(panel).toMatch(/background:\s*var\(--surface\)/)
    expect(panel).toMatch(/border-radius:\s*var\(--radius-3\)/)
    expect(panel).toMatch(/border:\s*1px solid var\(--border\)/)
    expect(panel).not.toMatch(/shadow/)
  })
  it('gives the table a quiet header row on the sidebar colour', () => {
    expect(rule('.tableHead')).toMatch(/background:\s*var\(--bg-sidebar\)/)
    expect(rule('.tableHead')).toMatch(/color:\s*var\(--text-muted\)/)
  })
  it('sets the toolbar title semibold at the headline size', () => {
    expect(rule('.title')).toMatch(/font-size:\s*var\(--text-lg\)[\s\S]*font-weight:\s*600/)
  })
  it('makes rows at least 52 px high with a full-width hairline between them', () => {
    expect(rule('.row')).toMatch(/min-height:\s*calc\(var\(--space-7\) \+ var\(--space-1\)\)/)
    expect(rule('.row + .row')).toMatch(/border-top:\s*1px solid var\(--border\)/)
  })
  it('draws the source tiles from the tile tokens', () => {
    expect(rule('.tileScan')).toMatch(/background:\s*var\(--tile-scan\)[\s\S]*color:\s*var\(--tile-scan-ink\)/)
    expect(rule('.tileVideo')).toMatch(/background:\s*var\(--tile-video\)[\s\S]*color:\s*var\(--tile-video-ink\)/)
    expect(rule('.tileMidi')).toMatch(/background:\s*var\(--tile-midi\)/)
  })
  it('has a soft Play button, quiet and 44 px high', () => {
    const soft = rule('a.softButton')
    expect(soft).toMatch(/background:\s*var\(--surface-raised\)/)
    expect(soft).toMatch(/color:\s*var\(--text\)/)
    expect(soft).toMatch(/min-height:\s*44px/)
  })
  it('has a segmented control where the chosen segment is ink, every segment 44 px high', () => {
    expect(rule('.segmentOn')).toMatch(/background:\s*var\(--accent\)[\s\S]*color:\s*var\(--on-accent\)/)
    expect(rule('.segment')).toMatch(/min-height:\s*44px/)
    expect(rule('.segmented')).toMatch(/background:\s*var\(--surface-raised\)/)
  })
  it('has a link-style button for Make simpler versions: underlined, no fill, still 44 px high', () => {
    const link = rule('button.linkButton')
    expect(link).toMatch(/background:\s*transparent/)
    expect(link).toMatch(/text-decoration:\s*underline/)
    expect(link).toMatch(/min-height:\s*44px/)
  })
  it('has cards on --surface with a hairline, and a progress bar filled with ink', () => {
    expect(rule('.card')).toMatch(/background:\s*var\(--surface\)/)
    expect(rule('.card')).toMatch(/border:\s*1px solid var\(--border\)/)
    expect(rule('.barFill')).toMatch(/background:\s*var\(--accent\)/)
  })
  it('puts the search field on the sunken colour, 44 px high', () => {
    expect(rule('.search')).toMatch(/background:\s*var\(--surface-sunken\)/)
    expect(rule('.search')).toMatch(/min-height:\s*44px/)
  })
  it('keeps the cards in one column and puts two side by side from 1200 px of content, measured on the screen not the window', () => {
    expect(css).toMatch(/\.screen \{[^}]*container-type:\s*inline-size/)
    expect(rule('.cards')).toMatch(/grid-template-columns:\s*minmax\(0, 1fr\)/)
    expect(css).toMatch(/@container \(min-width: 1200px\)\s*\{\s*\.cards\s*\{\s*grid-template-columns:\s*repeat\(2/)
  })
  it('draws the status line as a chip, and keeps the search inside a narrow toolbar', () => {
    expect(rule('.status')).toMatch(/border-radius:\s*var\(--radius-full\)/)
    expect(rule('.status:empty')).toMatch(/display:\s*none/)
    expect(rule('.search')).toMatch(/width:\s*min\(.*100%\)/)
  })
  it('writes no loose colours', () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,6}\b|rgba?\(/i)
  })
})
