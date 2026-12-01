// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { readTheme } from './pixiSetup'

const TOKENS: Record<string, string> = {
  '--hand-right': '#ff0000',
  '--hand-left': '#0000ff',
  '--surface': '#ffffff',
  '--text': '#000000',
  '--border': '#cccccc',
  '--radius-1': '4px',
  '--font-sans': 'sans-serif',
  '--text-md': '16px',
  '--text-sm': '12px',
  '--space-1': '4px',
  '--space-2': '8px'
}
const setTokens = (skip?: string): void => {
  const s = document.documentElement.style
  for (const [k, v] of Object.entries(TOKENS)) {
    if (k !== skip) s.setProperty(k, v)
  }
}
afterEach(() => {
  const s = document.documentElement.style
  for (const k of Object.keys(TOKENS)) s.removeProperty(k)
})

describe('readTheme', () => {
  it('reads the colours, sizes and font from the CSS tokens', () => {
    setTokens()
    const theme = readTheme()!
    expect(theme.right).toBe(0xff0000)
    expect(theme.left).toBe(0x0000ff)
    expect(theme.edge).toBe(0xffffff)
    expect(theme.line).toBe(0xcccccc)
    expect(theme.radius).toBe(4)
    expect(theme.font).toBe('sans-serif')
    expect(theme.markMin).toBe(8)
    expect(theme.labels).toMatchObject({ md: 16, sm: 12, inset: 4 })
  })

  it('gives undefined when one token is missing', () => {
    setTokens('--hand-left')
    expect(readTheme()).toBeUndefined()
  })
})
