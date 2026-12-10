import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// CSS cannot be run in unit tests, so these check the rules in the files; the e2e checks the pixels.
const play = readFileSync(new URL('./Play.module.css', import.meta.url), 'utf8')
const keyboard = readFileSync(new URL('../keyboard/Keyboard.module.css', import.meta.url), 'utf8')
const sheet = readFileSync(new URL('../sheet/SheetView.module.css', import.meta.url), 'utf8')

const block = (css: string, selector: string): string => {
  const start = css.indexOf(`\n${selector} {`)
  expect(start, selector).toBeGreaterThanOrEqual(0)
  return css.slice(start, css.indexOf('}', start) + 1)
}

describe('toolbar', () => {
  it('keeps the speed, the layout choice and Settings together at the right end, as wide as they are', () => {
    const rule = block(play, '.tools')
    expect(rule).toMatch(/justify-content:\s*flex-end/)
    expect(rule).toMatch(/min-width:\s*min-content/)
  })
  it('wraps its three groups under each other when the window is narrow', () => {
    expect(block(play, '.toolbar')).toMatch(/flex-wrap:\s*wrap/)
  })
  it('opens the Settings panel over the page, under its button, and hides it with the hidden attribute', () => {
    const rule = block(play, '.settingsPanel')
    expect(rule).toMatch(/position:\s*absolute/)
    expect(rule).toMatch(/right:\s*0/)
    expect(rule).toMatch(/box-shadow:\s*var\(--shadow-float\)/)
    expect(block(play, '.settingsPanel[hidden]')).toMatch(/display:\s*none/)
  })
  it('keeps every toolbar control at least 44 px', () => {
    for (const selector of ['.segment', '.iconButton', '.tempo .tempoStep']) {
      expect(block(play, selector), selector).toMatch(/(min-)?(height|width):\s*44px/)
    }
  })
})

describe('status row', () => {
  it('never wraps, and keeps the legend on one line (its words are cut with an ellipsis), so its height does not depend on the result', () => {
    expect(block(play, '.statusRow')).toMatch(/flex-wrap:\s*nowrap/)
    const legend = block(play, '.legend')
    expect(legend).toMatch(/flex-wrap:\s*nowrap/)
    expect(legend).toMatch(/min-width:\s*0/)
    const note = block(play, '.legendNote')
    expect(note).toMatch(/white-space:\s*nowrap/)
    expect(note).toMatch(/text-overflow:\s*ellipsis/)
  })
})

describe('mode segments', () => {
  it('keep one font weight whether chosen or not, so choosing a mode never widens the toolbar and re-wraps it', () => {
    expect(block(play, '.segment')).toMatch(/font-weight:\s*600/)
    expect(block(play, '.segmentOn')).not.toMatch(/font-weight/)
  })
})

describe('sheet host', () => {
  it('has --space-2 above the music, so the tempo mark is not cut', () => {
    expect(block(sheet, '.host')).toMatch(/padding:\s*var\(--space-2\) var\(--space-4\) var\(--space-3\)/)
  })
})

describe('look-only key outline', () => {
  it('uses spacing tokens for its rings, not loose pixel values', () => {
    const rule = block(keyboard, ".key[data-state='look']")
    expect(rule).toMatch(/inset 0 0 0 var\(--space-1\) var\(--key-black\)/)
    expect(rule).not.toMatch(/\d+px/)
    // On a black key the ring takes the white key colour, so it shows in both themes.
    const black = block(keyboard, ".black[data-state='look']")
    expect(black).toMatch(/inset 0 0 0 var\(--space-1\) var\(--key-white\)/)
    expect(black).not.toMatch(/\d+px/)
  })
})

describe('look black key: dot and bar (L4a)', () => {
  it('the dot on a black look key is --space-3 square and white, the same as its ring', () => {
    const rule = block(keyboard, '.black .lookDot')
    expect(rule).toMatch(/width:\s*var\(--space-3\)/)
    expect(rule).toMatch(/height:\s*var\(--space-3\)/)
    expect(rule).toMatch(/background:\s*var\(--key-white\)/)
    expect(rule).not.toMatch(/\d+px/)
  })
  it('a black look key has a --space-2 bar in --key-white along its bottom', () => {
    const rule = block(keyboard, ".black[data-state='look']")
    expect(rule).toMatch(/background-image:\s*linear-gradient\(var\(--key-white\),\s*var\(--key-white\)\)/)
    expect(rule).toMatch(/background-size:\s*100%\s+var\(--space-2\)/)
    expect(rule).toMatch(/background-position:\s*bottom/)
    expect(rule).toMatch(/background-repeat:\s*no-repeat/)
    expect(rule).not.toMatch(/\d+px/)
  })
})

describe('two-pixel hand border on black keys (L4b)', () => {
  it('a black key with a right or left hand has a 2px border', () => {
    const rule = block(keyboard, ".black[data-state='right'], .black[data-state='left']")
    expect(rule).toMatch(/border-width:\s*2px/)
  })
})

describe('result buttons alignment (L4c)', () => {
  it('inside the card the buttons sit at the right end, under a hairline', () => {
    expect(block(play, '.resultButtons')).toMatch(/justify-content:\s*flex-end/)
    expect(block(play, '.resultCard .resultButtons')).toMatch(/border-top:\s*1px solid var\(--border\)/)
  })
  it('in the status row the buttons stay centred', () => {
    expect(block(play, '.resultRow .resultButtons')).toMatch(/justify-content:\s*center/)
  })
})

// Forced colours (Windows high contrast) strip box shadows and set colours itself, so the look key and its dot need their own rules there.
describe('look key in forced colours (L4d)', () => {
  const start = keyboard.indexOf('@media (forced-colors: active)')
  const forced = keyboard.slice(start, keyboard.indexOf('\n}\n', start) + 3)
  const forcedRule = (selector: string): string => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const found = new RegExp(`\\n\\s*${escaped} \\{([^}]*)\\}`).exec(forced)
    expect(found, selector).not.toBeNull()
    return found![1]
  }
  it('a look key gets a --space-1 Highlight outline, drawn inside the key', () => {
    const rule = forcedRule(".key[data-state='look']")
    expect(rule).toMatch(/outline:\s*var\(--space-1\)\s+solid\s+Highlight/)
    expect(rule).toMatch(/outline-offset:\s*calc\(-1\s*\*\s*var\(--space-1\)\)/)
  })
  it('the look dot keeps its colour in forced colours', () => {
    const rule = forcedRule('.lookDot')
    expect(rule).toMatch(/forced-color-adjust:\s*none/)
    expect(rule).toMatch(/background:\s*CanvasText/)
  })
  it('the dot on a black look key is Canvas in forced colours', () => {
    expect(forcedRule('.black .lookDot')).toMatch(/background:\s*Canvas/)
  })
})
