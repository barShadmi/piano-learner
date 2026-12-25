import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// The stars take no height of their own in the card (they sit on the title line) and the row keeps them apart from
// the New best star. CSS cannot be laid out in unit tests, so these check the rules in the files; the e2e checks the pixels.
const play = readFileSync(new URL('./Play.module.css', import.meta.url), 'utf8')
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

describe('stars in the card', () => {
  it('are one row, not a column, so they sit on the title line', () => {
    const rule = block(play, '.stars')
    expect(rule).toMatch(/display:\s*(inline-)?flex/)
    expect(rule).not.toMatch(/flex-direction:\s*column/)
  })
  it('the title line holds the title and the stars side by side', () => {
    expect(block(play, '.titleRow')).toMatch(/display:\s*flex/)
  })
})

describe('stars in the row', () => {
  it('are separated from the New best star in the text by a hairline', () => {
    expect(block(play, '.resultRow .stars')).toMatch(/border-right:\s*1px solid var\(--border\)/)
  })
})

describe('no dead class names', () => {
  it('every styles.<name> used in ScoreBlock.tsx has a rule in Play.module.css', () => {
    const used = new Set([...score.matchAll(/styles\.(\w+)/g)].map((m) => m[1]))
    expect(used.size).toBeGreaterThan(0)
    for (const name of used) {
      expect(play, `.${name} has no rule`).toMatch(new RegExp(`\\.${name}\\b`))
    }
  })
})
