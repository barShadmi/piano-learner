import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync(new URL('./Shell.module.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const rule = (selector: string): string => {
  const start = css.indexOf(`\n${selector} {`)
  expect(start, selector).toBeGreaterThanOrEqual(0)
  return css.slice(start, css.indexOf('}', start) + 1)
}

describe('Shell.module.css', () => {
  it('puts the sidebar on its own warm colour with a hairline', () => {
    expect(rule('.sidebar')).toMatch(/background:\s*var\(--bg-sidebar\)/)
    expect(rule('.sidebar')).toMatch(/border-right:\s*1px solid var\(--border\)/)
  })
  it('makes each sidebar row a 44 px link and the current one a pill', () => {
    expect(rule('.item')).toMatch(/min-height:\s*44px/)
    expect(rule(".item[aria-current='page']")).toMatch(/background:\s*var\(--pill\)/)
  })
  it('gives the current row a bar that does not depend on colour, and lets long labels wrap', () => {
    expect(rule(".item[aria-current='page']::before")).toMatch(/background:\s*var\(--text\)/)
    expect(rule('.label')).not.toMatch(/nowrap|ellipsis/)
  })
  it('lets the toolbar wrap in a narrow or zoomed window', () => {
    expect(rule('.toolbar')).toMatch(/flex-wrap:\s*wrap/)
    expect(rule('.tools')).toMatch(/flex-wrap:\s*wrap/)
  })
  it('makes the sidebar button a 44 px hit area', () => {
    expect(rule('.toggle')).toMatch(/width:\s*44px/)
    expect(rule('.toggle')).toMatch(/height:\s*44px/)
  })
  it('shows the sound dot as a filled disc when on and a ring when off, so colour is not the only signal', () => {
    expect(rule('.dotOn')).toMatch(/background:\s*var\(--correct\)/)
    expect(rule('.dotOff')).toMatch(/border:\s*2px solid var\(--text-muted\)/)
  })
  it('has a translucent toolbar with an opaque --bg fallback and a hairline', () => {
    const toolbar = rule('.toolbar')
    expect(toolbar).toMatch(/background:\s*var\(--bg\);[\s\S]*backdrop-filter/)
    expect(toolbar).toMatch(/border-bottom:\s*1px solid var\(--border\)/)
  })
  it('writes no loose colours', () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,6}\b|rgba?\(/i)
  })
  it('takes no extra room for a compact bar (just the 44 px sidebar button)', () => {
    expect(rule('.compact')).toMatch(/min-height:\s*0/)
    expect(rule('.compact')).toMatch(/padding-block:\s*0/)
  })
  it('makes the sidebar slimmer in a narrow window', () => {
    expect(css).toMatch(/@media \(max-width: 1000px\)\s*\{\s*\.shell\s*\{\s*--sidebar-width:\s*calc\(var\(--space-9\) \* 2\)/)
  })
})
