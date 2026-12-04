// Draws the marks on the calibration picture: the box, the guessed keys, the C names and where a colour was picked.
// Pure: it only needs a drawing surface and a style, so it can be tested with a fake surface.
import { cLabels, guessKeys, type Box } from './videoCalibration'

export interface MarkStyle {
  /** How many picture pixels one CSS pixel is on the screen, so lines and text keep their size. */
  cssPx: number
  accent: string
  /** The colour of the halo behind every line (the surface colour). */
  halo: string
  text: string
  fontFamily: string
  /** Text size in CSS pixels. */
  fontSize: number
  padSmall: number
  padMedium: number
  /** Keeps the names clear of the edge handles at the sides of the box. */
  padLarge: number
}

const FAINT = 0.45
const BLACK_KEY_HEIGHT = 0.6
const RING_RADIUS = 8

function line(ctx: CanvasRenderingContext2D, style: MarkStyle, strength: number, draw: () => void): void {
  ctx.globalAlpha = strength
  ctx.lineWidth = style.cssPx * 3
  ctx.strokeStyle = style.halo
  draw()
  ctx.lineWidth = style.cssPx
  ctx.strokeStyle = style.accent
  draw()
  ctx.globalAlpha = 1
}

/** Draws every mark. `range` is missing when the key range is not valid; `landing` is where a colour was just picked. */
export function drawMarks(
  ctx: CanvasRenderingContext2D,
  frame: { width: number; height: number },
  box: Box,
  range: { first: number; last: number } | undefined,
  style: MarkStyle,
  landing?: { x: number; y: number }
): void {
  ctx.clearRect(0, 0, frame.width, frame.height)
  line(ctx, style, 1, () => ctx.strokeRect(box.left, box.top, box.right - box.left, box.bottom - box.top))
  if (range) {
    const blackBottom = box.top + (box.bottom - box.top) * BLACK_KEY_HEIGHT
    for (const key of guessKeys(box, range.first, range.last)) {
      const strength = !key.black && key.pitch % 12 === 0 ? 1 : FAINT
      line(ctx, style, strength, () => {
        ctx.beginPath()
        if (key.black) {
          ctx.rect(key.left, box.top, key.right - key.left, blackBottom - box.top)
        } else {
          ctx.moveTo(key.left, box.top)
          ctx.lineTo(key.left, box.bottom)
        }
        ctx.stroke()
      })
    }
    const size = style.fontSize * style.cssPx
    const pad = style.padSmall * style.cssPx
    ctx.font = `${size}px ${style.fontFamily}`
    ctx.textAlign = 'center'
    const y = box.bottom - style.padMedium * style.cssPx
    for (const label of cLabels(box, range.first, range.last)) {
      const width = ctx.measureText(label.text).width
      const half = width / 2 + pad
      // A name next to a side of the box is pulled in, so it is never cut off or hidden under a handle.
      const room = style.padLarge * style.cssPx
      const x = Math.min(Math.max(label.x, box.left + half + room), box.right - half - room)
      ctx.fillStyle = style.halo
      ctx.fillRect(x - half, y - size, width + pad * 2, size + pad)
      ctx.fillStyle = style.text
      ctx.fillText(label.text, x, y)
    }
  }
  if (landing) {
    line(ctx, style, 1, () => {
      ctx.beginPath()
      ctx.arc(landing.x, landing.y, RING_RADIUS * style.cssPx, 0, Math.PI * 2)
      ctx.stroke()
    })
  }
}

// The colour of a design token, read when the marks are drawn so the theme is followed.
function token(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

const pixels = (name: string): number => {
  const value = parseFloat(token(name))
  return Number.isFinite(value) ? value : 0
}

/** The style from the design tokens. `cssPx` is picture pixels per CSS pixel. */
export function readMarkStyle(cssPx: number): MarkStyle {
  return {
    cssPx,
    accent: token('--accent'),
    halo: token('--surface'),
    text: token('--text'),
    fontFamily: token('--font-sans'),
    fontSize: pixels('--text-sm'),
    padSmall: pixels('--space-1'),
    padMedium: pixels('--space-2'),
    padLarge: pixels('--space-5')
  }
}
