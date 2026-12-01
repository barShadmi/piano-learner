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
  const card = block(play, '.resultCard')
  it('fades opacity in with the duration and easing tokens', () => {
    expect(card).toMatch(/transition:\s*opacity var\(--dur-fast\) var\(--ease\)/)
  })
  it('starts from invisible when it appears (@starting-style)', () => {
    expect(play).toMatch(/@starting-style\s*\{\s*\.resultCard\s*\{\s*opacity:\s*0;?\s*\}\s*\}/)
  })
  it('is covered by the global reduced-motion guard: it does not opt out as content, and the guard shortens transitions', () => {
    expect(score).not.toMatch(/data-motion/)
    expect(base).toMatch(/prefers-reduced-motion: reduce[\s\S]*transition-duration: 1ms !important/)
  })
})
