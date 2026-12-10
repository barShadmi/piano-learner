import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Reads tokens.css and measures WCAG contrast for each colour pair, in both themes.
const css = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8')

const blockBody = (selector: string): string => {
  const start = css.indexOf(`${selector} {`)
  expect(start, selector).toBeGreaterThanOrEqual(0)
  return css.slice(start, css.indexOf('\n}', start))
}

const declarations = (body: string): Record<string, string> => {
  const out: Record<string, string> = {}
  for (const m of body.matchAll(/(--[\w-]+):\s*([^;]+);/g)) out[m[1]] = m[2].trim()
  return out
}

const light = declarations(blockBody(':root'))
const dark = { ...light, ...declarations(blockBody("[data-theme='dark']")) }

const resolve = (tokens: Record<string, string>, name: string): string => {
  let value = tokens[name]
  expect(value, name).toBeDefined()
  for (let i = 0; i < 5; i++) {
    const ref = /^var\((--[\w-]+)\)$/.exec(value)
    if (!ref) break
    value = tokens[ref[1]]
  }
  expect(value, name).toMatch(/^#[0-9a-f]{6}$/i)
  return value
}

const luminance = (hex: string): number => {
  const channel = (i: number): number => {
    const c = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2)
}

const ratio = (tokens: Record<string, string>, a: string, b: string): number => {
  const [x, y] = [luminance(resolve(tokens, a)), luminance(resolve(tokens, b))]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

const themes = { light, dark }

describe.each(Object.entries(themes))('%s theme contrast', (_name, tokens) => {
  it.each([
    ['--text', '--surface'],
    ['--text', '--bg'],
    ['--text-muted', '--surface'],
    ['--text-muted', '--bg'],
    ['--on-accent', '--accent'],
    ['--text', '--surface-raised'],
    ['--text-muted', '--surface-raised'],
    ['--correct', '--surface'],
    ['--correct', '--bg'],
    ['--wrong', '--surface'],
    ['--wrong', '--bg'],
  ])('%s on %s is at least 4.5:1', (fg, bg) => {
    expect(ratio(tokens, fg, bg)).toBeGreaterThanOrEqual(4.5)
  })

  it.each(['--hand-right', '--hand-left'])('%s on --surface and --bg is at least 3:1', (fg) => {
    expect(ratio(tokens, fg, '--surface')).toBeGreaterThanOrEqual(3)
    expect(ratio(tokens, fg, '--bg')).toBeGreaterThanOrEqual(3)
  })
})

describe('new scale', () => {
  it('uses the 6 10 14 20 radii and keeps --radius-5 as an alias', () => {
    expect(light['--radius-1']).toBe('6px')
    expect(light['--radius-2']).toBe('10px')
    expect(light['--radius-3']).toBe('14px')
    expect(light['--radius-4']).toBe('20px')
    expect(light['--radius-5']).toBe('var(--radius-4)')
  })
  it('has the type scale and a float shadow in both themes', () => {
    expect(light['--text-xs']).toBe('12px')
    expect(light['--text-2xl']).toBe('34px')
    expect(light['--shadow-float']).toContain('rgba(0, 0, 0, 0.12)')
    expect(dark['--shadow-float']).toContain('rgba(0, 0, 0, 0.5)')
  })
})
