import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync(new URL('./Progress.module.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

describe('Progress.module.css', () => {
  it('lays the setups out in a grid at 1600 px and wider', () => {
    const wide = css.slice(css.indexOf('@media (min-width: 1600px)'))
    expect(wide).toMatch(/\.setups\s*{[^}]*display:\s*grid/)
    expect(wide).toMatch(/\.setups\s*{[^}]*gap:\s*var\(--space-\d\)/)
  })
})
