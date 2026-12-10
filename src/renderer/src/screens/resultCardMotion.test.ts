import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// The result card fades in. CSS cannot be run in unit tests, so these check the rules in the files, and the e2e checks the pixels.
const play = readFileSync(new URL('./Play.module.css', import.meta.url), 'utf8')
const base = readFileSync(new URL('../../styles/base.css', import.meta.url), 'utf8')
const score = readFileSync(new URL('./ScoreBlock.tsx', import.meta.url), 'utf8')

const block = (css: string, selector: string): string => {
  const start = css.indexOf(`${selector} {`)
  expect(start).toBeGreaterThanOrEqual(0)
  let depth = 0
  for (let i = css.indexOf('{', start); i < css.length; i++) {
    if (css[i] === '{') depth++
    if (css[i] === '}' && --depth === 0) return css.slice(start, i + 1)
  }
  throw new Error('unclosed block')
}

describe('result card fade-in', () => {
  const overlay = block(play, '.resultOverlay')
  it('fades the whole overlay in (card and buttons together) with the duration and easing tokens', () => {
    expect(overlay).toMatch(/transition:\s*opacity var\(--dur-fast\) var\(--ease\)/)
    expect(block(play, '.resultCard')).not.toMatch(/transition:/)
  })
  it('starts from invisible when it appears (@starting-style)', () => {
    expect(play).toMatch(/@starting-style\s*\{\s*\.resultOverlay\s*\{\s*opacity:\s*0;?\s*\}\s*\}/)
  })
  it('is covered by the global reduced-motion guard: it does not opt out as content, and the guard shortens transitions', () => {
    expect(score).not.toMatch(/data-motion/)
    expect(base).toMatch(/prefers-reduced-motion: reduce[\s\S]*transition-duration: 1ms !important/)
  })
})

describe('result card and row spacing', () => {
  it('the buttons sit under the text inside the card with --space-3 above them', () => {
    expect(block(play, '.resultButtons')).toMatch(/margin-top:\s*var\(--space-3\)/)
  })
  it('the row has no room above its buttons, so the status row keeps its 44 px', () => {
    expect(block(play, '.resultRow .resultButtons')).toMatch(/margin-top:\s*0/)
  })
  it('in the sheet row the button stays next to the text and keeps --space-4 before the layout switch', () => {
    expect(block(play, '.resultRowBody')).toMatch(/flex:\s*0 1 auto/)
    expect(block(play, '.resultRow')).toMatch(/padding-right:\s*var\(--space-4\)/)
  })
  it('the figures of the card have one size', () => {
    expect(block(play, '.figure')).toMatch(/text-align:\s*center/)
    expect(block(play, '.figureValue')).toMatch(/font-size:\s*var\(--text-lg\)/)
    expect(block(play, '.ring')).toMatch(/width:\s*calc\(var\(--space-8\) \+ var\(--space-3\)\)/)
  })
})
