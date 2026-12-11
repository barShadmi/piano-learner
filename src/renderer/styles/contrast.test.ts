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
    ['--text', '--bg-sidebar'],
    ['--text-muted', '--bg-sidebar'],
    ['--text', '--pill'],
    ['--text-muted', '--pill'],
    ['--text', '--surface-sunken'],
    ['--text-muted', '--surface-sunken'],
    ['--tile-scan-ink', '--tile-scan'],
    ['--tile-video-ink', '--tile-video'],
    ['--text-muted', '--tile-midi'],
  ])('%s on %s is at least 4.5:1', (fg, bg) => {
    expect(ratio(tokens, fg, bg)).toBeGreaterThanOrEqual(4.5)
  })

  // Shapes (an input's edge, a ring, a bar, a dot) need 3:1 against what is behind them.
  it.each([
    ['--border-strong', '--surface'],
    ['--border-strong', '--surface-raised'],
    ['--border-strong', '--surface-sunken'],
    ['--border-strong', '--bg'],
    ['--border-strong', '--bg-sidebar'],
    ['--accent', '--surface-raised'],
    ['--hand-right', '--hand-right-soft'],
    ['--hand-left', '--hand-left-soft'],
    ['--correct', '--bg-sidebar'],
    ['--text', '--pill'],
  ])('shapes: %s on %s is at least 3:1', (fg, bg) => {
    expect(ratio(tokens, fg, bg)).toBeGreaterThanOrEqual(3)
  })

  it.each(['--hand-right', '--hand-left'])('%s on --surface and --bg is at least 3:1', (fg) => {
    expect(ratio(tokens, fg, '--surface')).toBeGreaterThanOrEqual(3)
    expect(ratio(tokens, fg, '--bg')).toBeGreaterThanOrEqual(3)
  })
})

describe('warm palette (sampled from the reference Library picture)', () => {
  it('sets the light page, sidebar, card, ink and muted text', () => {
    expect(light['--bg']).toBe('#fbfaf7')
    expect(light['--bg-sidebar']).toBe('#f4f2ed')
    expect(light['--surface']).toBe('#ffffff')
    expect(light['--surface-raised']).toBe('#f2f2f1')
    expect(light['--surface-sunken']).toBe('#eeede8')
    expect(light['--pill']).toBe('#dedcd7')
    expect(light['--text']).toBe('#1c1b19')
    expect(light['--text-muted']).toBe('#57554f')
  })
  it('has a warm dark set for every new surface token', () => {
    for (const name of ['--bg', '--bg-sidebar', '--surface', '--surface-raised', '--surface-sunken', '--pill', '--border', '--text', '--text-muted', '--tile-scan', '--tile-scan-ink', '--tile-video', '--tile-video-ink', '--tile-midi']) {
      expect(dark[name], name).not.toBe(light[name])
    }
  })
  it('keeps the hand, correct and wrong colours', () => {
    expect(light['--hand-right']).toBe('#0a63d6')
    expect(light['--hand-left']).toBe('#c2410c')
    expect(light['--correct']).toBe('#137c3a')
    expect(light['--wrong']).toBe('#c4204a')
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

// Liquid glass: the translucent surfaces must keep their text readable over the worst backdrop that can scroll under them.
// Ink or pure black (a dark photo) under the light glass, pure white (a white page photo) under the dark glass. Text and muted text pass on both glass tokens.
const parseRgba = (value: string): [number, number, number, number] => {
  const m = /^rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\s*\)$/.exec(value)
  expect(m, value).not.toBeNull()
  return [Number(m![1]), Number(m![2]), Number(m![3]), Number(m![4])]
}
const hexToRgb = (hex: string): [number, number, number] => [0, 1, 2].map((i) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16)) as [number, number, number]
const lum = (rgb: number[]): number => {
  const ch = rgb.map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2]
}
const over = (glass: string, backdropHex: string): number[] => {
  const [r, g, b, a] = parseRgba(glass)
  const back = hexToRgb(backdropHex)
  return [r, g, b].map((v, i) => v * a + back[i] * (1 - a))
}
const contrast = (a: number[], b: number[]): number => {
  const [x, y] = [lum(a), lum(b)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

const glassThemes = {
  light: { tokens: light, worst: ['#1c1b19', '#000000', '#ffffff'] },
  dark: { tokens: dark, worst: ['#ffffff', '#e9e8e4', '#161512'] }
}

describe.each(Object.entries(glassThemes))('%s glass', (_name, { tokens, worst }) => {
  it('has every glass token', () => {
    for (const n of ['--glass-bg', '--glass-bg-strong', '--glass-edge', '--glass-highlight', '--glass-shadow', '--glass-blur', '--bg-wash']) {
      expect(tokens[n], n).toBeDefined()
    }
    expect(tokens['--glass-blur']).toMatch(/^blur\(\d+px\) saturate\(\d+%\)$/)
  })
  it.each(['--glass-bg', '--glass-bg-strong'])('%s keeps text and muted text at 4.5:1 over the worst backdrop', (name) => {
    for (const backdrop of worst) {
      const surface = over(tokens[name], backdrop)
      expect(contrast(hexToRgb(resolve(tokens, '--text')), surface), `${name} text over ${backdrop}`).toBeGreaterThanOrEqual(4.5)
      expect(contrast(hexToRgb(resolve(tokens, '--text-muted')), surface), `${name} muted over ${backdrop}`).toBeGreaterThanOrEqual(4.5)
    }
  })
  it('keeps the focus ring (ink) at 3:1 over the glass on the worst backdrop', () => {
    for (const backdrop of worst) {
      expect(contrast(hexToRgb(resolve(tokens, '--accent')), over(tokens['--glass-bg'], backdrop))).toBeGreaterThanOrEqual(3)
    }
  })
  it('keeps the ink chosen segment readable on the translucent track', () => {
    expect(ratio(tokens, '--on-accent', '--accent')).toBeGreaterThanOrEqual(4.5)
  })
})

describe('glass is a different set per theme', () => {
  it('has a dark twin for every glass token', () => {
    for (const n of ['--glass-bg', '--glass-bg-strong', '--glass-edge', '--glass-highlight', '--glass-shadow', '--bg-wash']) {
      expect(dark[n], n).not.toBe(light[n])
    }
  })
})
