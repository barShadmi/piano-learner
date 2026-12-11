import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// The motion rules, read from the stylesheets (CSS cannot run in unit tests): only cheap properties move, every keyframe
// animation is for people who have not asked for less motion, and every duration is a token.
const root = join(process.cwd(), 'src/renderer')
const strip = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '')
function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : cssFiles(path)
    return name.endsWith('.css') ? [path] : []
  })
}
// The keyboard and the falling notes are not part of this task; the Read bar's width is older. They are listed, not hidden.
const NOT_CHECKED = ['src/keyboard/', 'src/falling/', 'src/screens/Read.module.css']
const rel = (file: string): string => file.slice(root.length + 1)
const files = cssFiles(root).filter((file) => !NOT_CHECKED.some((skip) => rel(file).startsWith(skip)))
const read = (path: string): string => strip(readFileSync(join(root, path), 'utf8'))

interface Declaration {
  property: string
  value: string
  /** The at-rules around it, outermost first: "@media (prefers-reduced-motion: no-preference)", "@keyframes x". */
  within: string[]
}

// A small walk over the braces: each declaration with the at-rules it sits in.
function declarations(css: string): Declaration[] {
  const found: Declaration[] = []
  const stack: { prelude: string; at: boolean }[] = []
  let text = ''
  for (const ch of css) {
    if (ch === '{') {
      const prelude = text.trim()
      stack.push({ prelude, at: prelude.startsWith('@') })
      text = ''
    } else if (ch === '}') {
      push(text)
      stack.pop()
      text = ''
    } else if (ch === ';') {
      push(text)
      text = ''
    } else text += ch
  }
  function push(raw: string): void {
    const m = /^\s*([a-z-]+)\s*:\s*([\s\S]+?)\s*$/.exec(raw)
    if (m) found.push({ property: m[1], value: m[2], within: stack.filter((s) => s.at).map((s) => s.prelude) })
  }
  return found
}
const all = files.flatMap((file) => declarations(strip(readFileSync(file, 'utf8'))).map((d) => ({ ...d, file: rel(file) })))
const NO_PREFERENCE = '@media (prefers-reduced-motion: no-preference)'

describe('motion in the stylesheets', () => {
  it('finds transitions and animations (so the test is not empty)', () => {
    expect(all.filter((d) => d.property === 'transition').length).toBeGreaterThan(5)
    expect(all.filter((d) => d.property === 'animation').length).toBeGreaterThan(3)
  })

  it('transitions only opacity, transform and colours, and never all', () => {
    const allowed = new Set(['opacity', 'transform', 'background', 'background-color', 'color'])
    for (const d of all.filter((x) => x.property === 'transition' || x.property === 'transition-property')) {
      const first = d.property === 'transition-property' ? d.value.split(',') : d.value.split(/,(?![^(]*\))/).map((part) => part.trim().split(/\s+/)[0])
      for (const property of first.map((p) => p.trim())) {
        if (property === 'none') continue
        expect(allowed.has(property), `${d.file}: transition of ${property}`).toBe(true)
      }
    }
  })

  it('puts every keyframe and every animation under prefers-reduced-motion: no-preference', () => {
    const keyframes = files.flatMap((file) => [...strip(readFileSync(file, 'utf8')).matchAll(/@keyframes\s+[\w-]+\s*\{/g)].map((m) => ({ file: rel(file), at: m.index })))
    expect(keyframes.length).toBeGreaterThan(3)
    for (const file of files) {
      const css = strip(readFileSync(file, 'utf8'))
      for (const m of css.matchAll(/@keyframes\s+[\w-]+\s*\{/g)) {
        // Every @keyframes is inside a no-preference block: count the braces before it.
        const before = css.slice(0, m.index)
        const open = (before.match(/\{/g) ?? []).length - (before.match(/\}/g) ?? []).length
        expect(open, `${rel(file)}: ${m[0]} is at the top level`).toBeGreaterThan(0)
        expect(before.lastIndexOf(NO_PREFERENCE), `${rel(file)}: ${m[0]}`).toBeGreaterThanOrEqual(0)
      }
    }
    for (const d of all.filter((x) => x.property.startsWith('animation') && x.property !== 'animation-fill-mode' && x.value !== 'none' && !x.within.some((w) => w.includes('reduce')))) {
      expect(d.within, `${d.file}: ${d.property}: ${d.value}`).toContain(NO_PREFERENCE)
    }
  })

  it('takes every duration and delay from a token', () => {
    // The global reduced-motion rule (base.css) shortens everything to 1 ms on purpose.
    for (const d of all.filter((x) => /^(transition|animation)/.test(x.property) && !x.within.some((w) => w.includes('reduce')))) {
      const outsideVar = d.value.replace(/var\([^)]*\)/g, '')
      expect(outsideVar.match(/\b\d*\.?\d+m?s\b/g) ?? [], `${d.file}: ${d.property}: ${d.value}`).toEqual([])
    }
  })

  it('defines the press and stagger durations as tokens', () => {
    const tokens = readFileSync(join(root, 'styles/tokens.css'), 'utf8')
    expect(tokens).toMatch(/--dur-press:\s*80ms/)
    expect(tokens).toMatch(/--stagger:\s*40ms/)
  })
})

describe('the motion of each part', () => {
  it('lifts the screen in: a fade and an 8 px rise on the content only, never the chrome', () => {
    const css = read('src/Shell.module.css')
    expect(css).toMatch(/@keyframes screen-in\s*\{\s*from\s*\{[^}]*opacity:\s*0;[^}]*translateY\(var\(--space-2\)\)/)
    expect(css).toMatch(/\.enter\s*\{[^}]*animation:\s*screen-in var\(--dur\) var\(--ease\)/)
  })

  it('pops a menu in from its anchor, in the fast duration', () => {
    const css = read('src/Menu.module.css')
    expect(css).toMatch(/@keyframes menu-pop\s*\{[^}]*scale\(0\.96\)/)
    expect(css).toMatch(/transform-origin:\s*top right/)
    expect(css).toMatch(/animation:\s*menu-pop var\(--dur-fast\) var\(--ease\)/)
  })

  it('slides the sidebar in with a transform and fade, and never animates the blur', () => {
    const css = read('src/Shell.module.css')
    expect(css).toMatch(/@keyframes sidebar-in/)
    expect(css).toMatch(/\.sidebarIn\s*\{[^}]*animation:\s*sidebar-in var\(--dur\) var\(--ease\)/)
    for (const d of all.filter((x) => x.file === 'src/Shell.module.css' && x.property.startsWith('transition'))) {
      expect(d.value).not.toMatch(/filter/)
    }
  })

  it('presses every button to 97 percent in the press duration, only for people who accept motion', () => {
    const css = read('styles/base.css')
    expect(css).toMatch(/prefers-reduced-motion: no-preference\)\s*\{[\s\S]*:active[\s\S]*scale\(0\.97\)/)
    expect(css).toMatch(/transition:\s*transform var\(--dur-press\) var\(--ease\)/)
  })

  it('has no sliding pill: no script, no data-pill rules, no important fills', () => {
    const base = read('styles/base.css')
    expect(base).not.toContain('data-pill')
    expect(base).not.toMatch(/background:\s*transparent\s*!important/)
    expect(existsSync(join(root, 'src/slidingPill.ts'))).toBe(false)
    expect(readFileSync(join(root, 'src/App.tsx'), 'utf8')).not.toMatch(/slidingPill|SlidingPill/)
  })

  it('fades the colours of every kind of segment, with tokens', () => {
    const want = /transition:\s*background-color var\(--dur-fast\) var\(--ease\),\s*color var\(--dur-fast\) var\(--ease\)/
    expect(read('src/Shell.module.css')).toMatch(/\.segment\s*\{[^}]*transition:\s*background-color/)
    expect(read('src/styles/page.module.css')).toMatch(/\.segment\s*\{[^}]*transition:\s*background-color/)
    // Not the Play mode buttons or view switch: a test reads their colour the moment after a click or a disable, and a fade would be half way.
    expect(read('src/screens/Play.module.css')).not.toMatch(/\.segment\s*\{[^}]*transition/)
    expect(read('src/screens/Play.module.css')).not.toMatch(/\.viewLabel\s*\{[^}]*transition/)
    for (const f of ['src/Shell.module.css', 'src/styles/page.module.css']) expect(read(f)).toMatch(want)
  })

  it('fades the sidebar rows, but not while the theme switches', () => {
    expect(read('src/Shell.module.css')).toMatch(/\.item\s*\{[^}]*transition:\s*background var\(--dur-fast\) var\(--ease\)/)
    expect(read('styles/base.css')).toMatch(/\[data-theme-changing\] \*[\s\S]*transition:\s*none !important/)
  })

  it('lets the result card and its New best badge rise in', () => {
    const css = read('src/screens/Play.module.css')
    expect(css).toMatch(/\.resultCard\s*\{[^}]*animation:\s*rise-in/)
    expect(css).toMatch(/\.badge\s*\{[^}]*animation:\s*rise-in/)
  })

  it('fades the Progress cards in, 40 ms apart, for the first five', () => {
    const css = read('src/screens/Progress.module.css')
    expect(css).toMatch(/\.card\s*\{[^}]*animation:\s*rise-in/)
    for (const n of [2, 3, 4]) expect(css).toContain(`.card:nth-child(${n})`)
    // The fifth and every later card share the fifth step, so the stagger never runs past 160 ms.
    expect(css).toContain('.card:nth-child(n + 5)')
    expect(css).toMatch(/animation-delay:\s*calc\(var\(--stagger\) \* 4\)/)
  })
})
