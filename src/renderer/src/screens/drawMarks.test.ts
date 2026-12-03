import { describe, expect, it } from 'vitest'
import { drawMarks, type MarkStyle } from './drawMarks'

interface Call {
  name: string
  args: unknown[]
  lineWidth: number
  strokeStyle: string
  alpha: number
}

// A drawing surface that writes down what was drawn.
function recorder(): { ctx: CanvasRenderingContext2D; calls: Call[]; fonts: string[] } {
  const calls: Call[] = []
  const fonts: string[] = []
  const state: Record<string, unknown> = { lineWidth: 1, strokeStyle: '', globalAlpha: 1 }
  const ctx = new Proxy(state, {
    get: (target, name: string) => {
      if (name in target) return target[name]
      if (name === 'measureText') return (text: string) => ({ width: text.length * 4 })
      return (...args: unknown[]) =>
        calls.push({
          name,
          args,
          lineWidth: target.lineWidth as number,
          strokeStyle: target.strokeStyle as string,
          alpha: target.globalAlpha as number
        })
    },
    set: (target, name: string, value) => {
      target[name] = value
      if (name === 'font') fonts.push(String(value))
      return true
    }
  }) as unknown as CanvasRenderingContext2D
  return { ctx, calls, fonts }
}

const style: MarkStyle = {
  cssPx: 2,
  accent: 'ink',
  halo: 'paper',
  text: 'ink',
  fontFamily: 'Segoe',
  fontSize: 13,
  padSmall: 4,
  padMedium: 8,
  padLarge: 24
}
const frame = { width: 1000, height: 500 }
const box = { left: 0, right: 1000, top: 400, bottom: 500 }

describe('drawMarks', () => {
  it('draws one CSS pixel lines in the accent colour with a wider halo behind', () => {
    const { ctx, calls } = recorder()
    drawMarks(ctx, frame, box, { first: 36, last: 84 }, style)
    const boxLines = calls.filter((c) => c.name === 'strokeRect')
    expect(boxLines).toHaveLength(2)
    expect(boxLines[0].strokeStyle).toBe('paper')
    expect(boxLines[0].lineWidth).toBe(6)
    expect(boxLines[1].strokeStyle).toBe('ink')
    expect(boxLines[1].lineWidth).toBe(2)
  })

  it('writes the C names at 13 CSS pixels in the font token, not from the picture size', () => {
    const { ctx, fonts } = recorder()
    drawMarks(ctx, frame, box, { first: 36, last: 84 }, style)
    expect(fonts).toEqual(['26px Segoe'])
  })

  it('keeps every C name inside the box', () => {
    const { ctx, calls } = recorder()
    // The last key is a C on the very edge, so its name must be pulled in.
    drawMarks(ctx, frame, box, { first: 36, last: 84 }, style)
    const texts = calls.filter((c) => c.name === 'fillText')
    expect(texts.length).toBeGreaterThan(0)
    for (const t of texts) {
      const x = t.args[1] as number
      const half = (String(t.args[0]).length * 4) / 2
      expect(x - half).toBeGreaterThanOrEqual(box.left)
      expect(x + half).toBeLessThanOrEqual(box.right)
    }
  })

  it('keeps every C name clear of the edge handles: half the name plus 24 CSS pixels from the box side', () => {
    const { ctx, calls } = recorder()
    drawMarks(ctx, frame, box, { first: 36, last: 84 }, { ...style, padLarge: 24 })
    const clear = 24 * style.cssPx
    for (const t of calls.filter((c) => c.name === 'fillText')) {
      const x = t.args[1] as number
      const half = (String(t.args[0]).length * 4) / 2
      expect(x - half).toBeGreaterThanOrEqual(box.left + clear)
      expect(x + half).toBeLessThanOrEqual(box.right - clear)
    }
  })

  it('draws octave lines at full strength and the other keys fainter', () => {
    const { ctx, calls } = recorder()
    drawMarks(ctx, frame, box, { first: 36, last: 48 }, style)
    const alphas = new Set(calls.filter((c) => c.name === 'stroke').map((c) => c.alpha))
    expect(alphas.has(1)).toBe(true)
    expect([...alphas].some((a) => a < 1)).toBe(true)
  })

  it('draws no keys when there is no valid range, only the box', () => {
    const { ctx, calls } = recorder()
    drawMarks(ctx, frame, box, undefined, style)
    expect(calls.some((c) => c.name === 'fillText')).toBe(false)
    expect(calls.filter((c) => c.name === 'strokeRect')).toHaveLength(2)
  })

  it('rings the spot a colour was picked from', () => {
    const { ctx, calls } = recorder()
    drawMarks(ctx, frame, box, undefined, style, { x: 300, y: 100 })
    const rings = calls.filter((c) => c.name === 'arc')
    expect(rings.length).toBeGreaterThan(0)
    expect(rings[0].args.slice(0, 2)).toEqual([300, 100])
  })
})
