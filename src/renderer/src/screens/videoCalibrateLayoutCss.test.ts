import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// The marking screen is laid out by the width of the shell's content area (a container query), not by the window:
// the sidebar takes 190 to 260 px of the window, so a window width says little about the room the screen has.
const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const calibrate = read('./VideoCalibrate.module.css')
const shell = read('../Shell.module.css')

/** The top-level rules of a stylesheet in source order: at-rules keep their header and their inner text. */
function topLevel(css: string): Array<{ head: string; body: string; at: number }> {
  const out: Array<{ head: string; body: string; at: number }> = []
  let depth = 0
  let head = ''
  let bodyStart = 0
  for (let i = 0; i < css.length; i++) {
    const c = css[i]
    if (c === '{') {
      if (depth === 0) {
        head = css.slice(headStart(css, i), i).trim()
        bodyStart = i + 1
      }
      depth++
    } else if (c === '}') {
      depth--
      if (depth === 0) out.push({ head, body: css.slice(bodyStart, i), at: i })
    }
  }
  return out
}
function headStart(css: string, brace: number): number {
  let i = brace - 1
  while (i >= 0 && css[i] !== '}' && css[i] !== ';' && css[i] !== '{') i--
  return i + 1
}
const selectorsIn = (body: string): string[] => [...body.matchAll(/(?:^|\})\s*([^{}@]+?)\s*\{/g)].flatMap((m) => m[1].split(',').map((s) => s.trim()))

describe('the marking screen layout (VideoCalibrate.module.css)', () => {
  it('measures the shell body with a container query, not the window width', () => {
    expect(shell).toMatch(/\.body\s*\{[^}]*container-type:\s*inline-size/)
    expect(calibrate).toMatch(/@container \(min-width: 900px\)/)
    expect(calibrate).not.toMatch(/@media[^{]*(min|max)-width/)
  })

  it('puts every short-window rule after the base rules of the same selectors, so it can win', () => {
    const rules = topLevel(calibrate)
    const short = rules.filter((r) => /^@media[^{]*max-height/.test(r.head))
    expect(short.length).toBeGreaterThan(0)
    for (const block of short) {
      const first = rules.indexOf(block)
      for (const selector of selectorsIn(block.body)) {
        const later = rules.slice(first + 1).filter((r) => !r.head.startsWith('@') && r.head.split(',').map((s) => s.trim()).includes(selector))
        expect(later, `${selector} is defined after the ${block.head} block, which would override it`).toEqual([])
      }
    }
  })

  it('keeps the picture at least 480 px wide in the stacked layout', () => {
    expect(calibrate).toMatch(/\.stage\s*\{[^}]*max\(calc\(var\(--space-9\) \* 5\)/)
  })
})

describe('the sticky Read the notes bar', () => {
  it('keeps the page scrolling to a focused control above the bar, and hides the strip of page below the bar', () => {
    expect(calibrate).toMatch(/:global\(html\):has\(\.readBar\)\s*\{[^}]*scroll-padding-bottom:\s*calc\(var\(--space-9\) \+ var\(--space-5\)\)/)
    expect(calibrate).toMatch(/\.readBar::after\s*\{[^}]*top:\s*100%[^}]*background:\s*var\(--bg\)/)
  })
})
