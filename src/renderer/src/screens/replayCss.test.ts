import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// CSS cannot run in unit tests, so these check the rules in the file; the e2e and the screenshots check the pixels.
const css = readFileSync(new URL('./Replay.module.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const rule = (selector: string): string => {
  const start = css.indexOf(`\n${selector} {`)
  expect(start, selector).toBeGreaterThanOrEqual(0)
  return css.slice(start, css.indexOf('}', start) + 1)
}

describe('the Replay look (Replay.module.css)', () => {
  it('draws Play as a soft round 44 px button, so the ink is only on the chosen speed', () => {
    const play = rule('.playButton')
    expect(play).toMatch(/border-radius:\s*var\(--radius-full\)/)
    expect(play).toMatch(/background:\s*var\(--surface-raised\)/)
    expect(play).toMatch(/width:\s*44px/)
    expect(play).toMatch(/height:\s*44px/)
    expect(play).not.toMatch(/--accent/)
  })

  it('lets the list of mistakes grow with the page: no inner scrollbar, no fixed screen height', () => {
    expect(rule('.markList')).not.toMatch(/overflow(-y)?:\s*(auto|scroll)/)
    expect(rule('.markList')).not.toMatch(/flex:\s*1/)
    expect(css).not.toMatch(/(?<!-)height:\s*100vh/)
  })
})
