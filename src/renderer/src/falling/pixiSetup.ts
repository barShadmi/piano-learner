// The set-up the falling notes need before they can draw: the colours and sizes read from the CSS tokens, and the
// label font. It only reads and installs; it never draws a frame.
import { BitmapFont, BitmapText } from 'pixi.js'
import { parseHex, pickTextColour } from './colors'
import type { LabelSizes } from './label'

export const FONT_NAME = 'NoteLabel'
// The label font is drawn at this size once, then set to the token sizes. Glyph widths are measured at it.
export const FONT_BASE_PX = 32
const LABEL_CHARS = '0123456789RL'
// Width of each label character at FONT_BASE_PX, measured once after the font is installed.
const glyphWidth = new Float64Array(128)
let glyphsMeasured = false
// How wide a label text is at a font size. Reads the table, makes nothing.
const labelTextWidth = (text: string, size: number): number => {
  let w = 0
  for (let i = 0; i < text.length; i++) w += glyphWidth[text.charCodeAt(i)]
  return (w * size) / FONT_BASE_PX
}
// The label font is installed once for the whole app run (the colour is a tint, so a theme change needs no new font).
let fontInstalled = false

export type Theme = {
  right: number
  left: number
  rightText: number
  leftText: number
  edge: number
  line: number
  radius: number
  font: string
  // Label sizes and inset from the tokens (--text-md, --text-sm, --space-1), in px.
  labels: LabelSizes
  /** Smallest check or cross worth drawing, from --space-2, in px. */
  markMin: number
}

function cssValue(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

// Reads the colours from the CSS tokens. Undefined when one of them is missing or not a hex colour.
export function readTheme(): Theme | undefined {
  const right = parseHex(cssValue('--hand-right'))
  const left = parseHex(cssValue('--hand-left'))
  const surface = parseHex(cssValue('--surface'))
  const text = parseHex(cssValue('--text'))
  const line = parseHex(cssValue('--border'))
  const radius = parseFloat(cssValue('--radius-1'))
  const font = cssValue('--font-sans')
  const textMd = parseFloat(cssValue('--text-md'))
  const textSm = parseFloat(cssValue('--text-sm'))
  const space1 = parseFloat(cssValue('--space-1'))
  const space2 = parseFloat(cssValue('--space-2'))
  if (
    right === undefined ||
    left === undefined ||
    surface === undefined ||
    text === undefined ||
    line === undefined ||
    !Number.isFinite(radius) ||
    !Number.isFinite(textMd) ||
    !Number.isFinite(textSm) ||
    !Number.isFinite(space1) ||
    !Number.isFinite(space2) ||
    font === ''
  ) {
    return undefined
  }
  return {
    right,
    left,
    rightText: pickTextColour(right, surface, text),
    leftText: pickTextColour(left, surface, text),
    edge: surface,
    line,
    radius,
    font,
    markMin: space2,
    labels: {
      md: textMd,
      sm: textSm,
      inset: space1,
      textWidth: labelTextWidth
    }
  }
}

/** Installs the label font once, then measures each label character once. Later calls do nothing. */
export function installLabelFont(font: string): void {
  if (!fontInstalled) {
    BitmapFont.install({
      name: FONT_NAME,
      style: {
        fontFamily: font,
        fontSize: FONT_BASE_PX,
        fontWeight: '700',
        fill: 0xffffff
      },
      chars: [['0', '9'], 'RL']
    })
    fontInstalled = true
  }
  if (!glyphsMeasured) {
    for (const c of LABEL_CHARS) {
      const probe = new BitmapText({
        text: c,
        style: { fontFamily: FONT_NAME, fontSize: FONT_BASE_PX }
      })
      glyphWidth[c.charCodeAt(0)] = probe.width
      probe.destroy()
    }
    glyphsMeasured = true
  }
}
