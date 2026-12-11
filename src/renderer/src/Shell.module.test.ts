import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync(new URL('./Shell.module.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const rule = (selector: string): string => {
  const start = css.indexOf(`\n${selector} {`)
  expect(start, selector).toBeGreaterThanOrEqual(0)
  return css.slice(start, css.indexOf('}', start) + 1)
}

describe('Shell.module.css', () => {
  it('puts the sidebar on its own warm colour with a hairline, as an inset floating panel', () => {
    expect(rule('.sidebar')).toMatch(/background:\s*var\(--bg-sidebar\)/)
    expect(rule('.sidebar')).toMatch(/border:\s*1px solid var\(--border\)/)
    expect(rule('.sidebar')).toMatch(/border-radius:\s*var\(--radius-4\)/)
    expect(rule('.sidebar')).toMatch(/margin:\s*var\(--space-3\)/)
  })
  it('lays the soft page wash under the shell, fixed so the blur has something to refract', () => {
    expect(rule('.shell')).toMatch(/background:\s*var\(--bg-wash\),\s*var\(--bg\)/)
    expect(rule('.shell')).toMatch(/background-attachment:\s*fixed/)
  })
  it('makes the sidebar and the toolbar glass (edge, shadow, blur token) inside @supports', () => {
    for (const sel of ['.sidebar', '.toolbar']) {
      const at = css.indexOf('@supports', css.indexOf('.toolbar {'))
      expect(at).toBeGreaterThanOrEqual(0)
      const supported = css.slice(at)
      const start = supported.indexOf(`${sel} {`)
      expect(start, sel).toBeGreaterThanOrEqual(0)
      const body = supported.slice(start, supported.indexOf('}', start))
      expect(body).toMatch(/background:\s*var\(--glass-bg\)/)
      expect(body).toMatch(/border-color:\s*var\(--glass-edge\)/)
      expect(body).toMatch(/box-shadow:\s*var\(--glass-shadow\)/)
      expect(body).toMatch(/backdrop-filter:\s*var\(--glass-blur\)/)
    }
  })
  it('keeps the selected sidebar row solid: a pill and an ink bar, never only translucent', () => {
    expect(rule(".item[aria-current='page']")).toMatch(/background:\s*var\(--pill\)/)
    expect(rule(".item[aria-current='page']::before")).toMatch(/background:\s*var\(--text\)/)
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
  it('has an opaque --bg toolbar as the fallback, with a hairline, that floats inset', () => {
    const toolbar = rule('.toolbar')
    expect(toolbar).toMatch(/background:\s*var\(--bg\)/)
    expect(toolbar).not.toMatch(/backdrop-filter/)
    expect(toolbar).toMatch(/border:\s*1px solid var\(--border\)/)
    expect(toolbar).toMatch(/border-radius:\s*var\(--radius-4\)/)
  })
  it('writes no loose colours', () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,6}\b|rgba?\(/i)
  })
  it('has one toolbar height: no compact bar rule', () => {
    expect(css).not.toContain('.compact')
  })
  it('keeps whole words in the sidebar labels in a narrow window: a slimmer panel with less side padding', () => {
    expect(css).toMatch(/@media \(max-width: 1000px\)[\s\S]*\.sidebar\s*\{\s*padding:\s*var\(--space-4\) var\(--space-2\)/)
  })
  it('makes the sidebar slimmer in a narrow window', () => {
    expect(css).toMatch(/@media \(max-width: 1000px\)\s*\{\s*\.shell\s*\{\s*--sidebar-width:\s*calc\(var\(--space-9\) \* 2 \+ var\(--space-3\)\)/)
  })
})
