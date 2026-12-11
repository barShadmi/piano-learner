import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// CSS cannot run in unit tests, so these read the rules; the screenshots and frame sequence check the pixels.
const read = (p: string): string => readFileSync(new URL(p, import.meta.url), 'utf8')
const strip = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '')
const css = strip(read('./Keyboard.module.css'))
const tokens = read('../../styles/tokens.css')
const darkTokens = tokens.slice(tokens.indexOf("[data-theme='dark']"))
const lightTokens = tokens.slice(0, tokens.indexOf("[data-theme='dark']"))
const NEW_TOKENS = ['--key-shine', '--key-shade', '--dur-key-down', '--dur-key-up', '--dur-pulse']

describe('key press motion', () => {
  it('only transitions transform and opacity', () => {
    const props = [...css.matchAll(/transition(?:-property)?:\s*([^;]+);/g)].map((m) => m[1])
    expect(props.length).toBeGreaterThan(0)
    for (const p of props) {
      for (const part of p.split(',')) {
        expect(part.trim().split(/\s+/)[0], part).toMatch(/^(transform|opacity|none)$/)
      }
    }
  })

  it('animates only transform and opacity in keyframes, and never box-shadow or filter', () => {
    const at = css.indexOf('@keyframes key-pulse')
    expect(at).toBeGreaterThanOrEqual(0)
    const frames = [css.slice(at, css.indexOf('\n}\n', at))]
    expect(frames[0]).toMatch(/transform/)
    expect(frames[0]).toMatch(/opacity/)
    expect(frames[0]).not.toMatch(/box-shadow|filter|width|height|top|left/)
    expect(css).not.toMatch(/filter:|backdrop-filter/)
  })

  it('goes down fast and comes back slower, by tokens', () => {
    expect(css).toMatch(/\.key\s*{[^}]*transition:\s*transform var\(--dur-key-up\) var\(--ease\)/)
    expect(css).toMatch(/\.key\[data-state='pressed'\]\s*{[^}]*transition-duration:\s*var\(--dur-key-down\)/)
    expect(css).not.toMatch(/\d+ms/)
  })

  it('tilts a white key from its top edge and sinks a black key less', () => {
    expect(css).toMatch(/\.key\s*{[^}]*transform-origin:\s*50% 0/)
    expect(css).toMatch(/\.white\[data-state='pressed'\]\s*{[^}]*translateY\(2px\)/)
    expect(css).toMatch(/\.black\[data-state='pressed'\]\s*{[^}]*translateY\(1px\)/)
  })

  it('sets the state at once: the colour is not transitioned', () => {
    expect(css).not.toMatch(/transition[^;]*(background|color|box-shadow)/)
  })

  it('keeps the three pressed signals: sink, grey fill, dot', () => {
    expect(css).toMatch(/\.key\[data-state='pressed'\]\s*{[^}]*background:\s*var\(--text-muted\)/)
    expect(css).toMatch(/\.dot\s*{/)
  })

  it('shines unpressed keys with a pre-painted layer that fades out by opacity, and will-change only on pressed keys', () => {
    expect(css).toMatch(/\.key::before\s*{[^}]*var\(--key-shine\)[^}]*var\(--key-shade\)|\.key::before\s*{[^}]*var\(--key-shade\)[^}]*var\(--key-shine\)/)
    expect(css).toMatch(/data-state='pressed'\]::before[^{]*{[^}]*opacity:\s*0/)
    const wc = [...css.matchAll(/([^{}]+){[^}]*will-change/g)].map((m) => m[1].trim())
    expect(wc).toEqual([".key[data-state='pressed']"])
  })

  it('pulses a ring in the hand colour for a lit hand key and for a hit', () => {
    expect(css).toMatch(/\.key\[data-state='right'\]::after/)
    expect(css).toMatch(/\.key\[data-state='left'\]::after/)
    expect(css).toMatch(/\.key\[data-feedback='hit'\]::after/)
    expect(css).toMatch(/animation:\s*key-pulse var\(--dur-pulse\)/)
    expect(css).toMatch(/--pulse:\s*var\(--hand-right\)/)
    expect(css).toMatch(/--pulse:\s*var\(--hand-left\)/)
  })

  it('removes the pulse and the spring under reduced motion', () => {
    const start = css.indexOf('@media (prefers-reduced-motion: reduce)')
    expect(start).toBeGreaterThanOrEqual(0)
    const block = css.slice(start, css.indexOf('\n}\n', start))
    expect(block).toMatch(/\.key::after[^}]*animation:\s*none/)
    expect(block).toMatch(/\.key\s*,?[^}]*transition:\s*none/)
  })

  it('stops transitions while the theme switches, but never touches animations (removing the rule would replay a finished pulse)', () => {
    const rules = [...css.matchAll(/([^{}]*data-theme-changing[^{}]*){([^}]*)}/g)]
    expect(rules.length).toBeGreaterThan(0)
    for (const r of rules) {
      expect(r[2]).toMatch(/transition:\s*none/)
      expect(r[2]).not.toMatch(/animation/)
    }
  })

  it('uses a different animation name for a lit key and for a hit, so a hit on a lit key starts a new animation', () => {
    const name = (sel: string): string => {
      const m = new RegExp(`${sel}::after\\s*[,{][^}]*animation:\\s*([\\w-]+)`).exec(css)
      expect(m, sel).not.toBeNull()
      return m![1]
    }
    const lit = name("\\.key\\[data-state='right'\\]")
    expect(name("\\.key\\[data-state='left'\\]")).toBe(lit)
    const hit = name("\\.key\\[data-feedback='hit'\\]")
    expect(hit).not.toBe(lit)
    expect(css).toMatch(new RegExp(`@keyframes ${hit}\\b`))
    expect(css).toMatch(new RegExp(`@keyframes ${lit}\\b`))
  })

  it('never says a black key sinks 2px in a comment', () => {
    expect(read('./Keyboard.module.css')).not.toMatch(/sinks 2 px,/)
  })

  it('keeps forced colours working: no shine, a system-colour ring', () => {
    const forced = css.slice(css.indexOf('@media (forced-colors: active)'))
    expect(forced).toMatch(/\.key::before\s*{[^}]*display:\s*none/)
    expect(forced).toMatch(/\.key::after\s*{[^}]*Highlight/)
  })

  it('has the new tokens in both themes', () => {
    for (const t of NEW_TOKENS) {
      // Durations are the same in both themes, so they live in :root only; only the colour tokens have a dark twin.
      if (t.startsWith('--dur')) {
        expect(lightTokens, t).toMatch(new RegExp(`${t}:`))
        expect(darkTokens, t).not.toMatch(new RegExp(`${t}:`))
      } else {
        expect(lightTokens, t).toMatch(new RegExp(`${t}:`))
        expect(darkTokens, t).toMatch(new RegExp(`${t}:`))
      }
    }
  })
})
