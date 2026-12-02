import { describe, expect, it } from 'vitest'
import type { Gray } from './cleanup'
import {
  binarize,
  cutRects,
  findLines,
  findStaffLines,
  groupStaves,
  groupSystems,
  type Binary,
  type StaffLine
} from './lines'

// A small, repeatable random number generator, so every "noisy page" is the same on every run.
function random(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

interface Extent {
  top: number
  bottom: number
}

interface SystemSpec {
  /** Row of the first staff line of the system. */
  top: number
  /** One stave (melody) or two (piano: brace and joining bar). */
  staves: 1 | 2
  /** Where the staff lines stop across the page (default 92% of the width). */
  right?: number
}

interface PageOptions {
  width: number
  height: number
  /** Distance between two staff lines. */
  spacing: number
  systems: SystemSpec[]
  /** Draws a title above the first system and a block of small text under the last one. */
  text?: boolean
  /** Degrees. Lines get the slope tan(tilt). */
  tilt?: number
  /** Strength of the grey noise (0 for none). */
  noise?: number
  /** Share of pixels that are single dark specks. */
  speckle?: number
  /** Multiplies the brightness: uneven light. */
  light?: (x: number, y: number) => number
  /** Lines at fractions of a pixel and soft edges, like a real scan. */
  antialias?: boolean
  /** Grey level of the ink (lower is darker). */
  ink?: number
  /** Leaves out one staff line: stave number (counting from the top of the page) and line 0 to 4. */
  skipLine?: { stave: number; line: number }
  /** Joining marks of a piano system. Both on by default. */
  brace?: boolean
  barline?: boolean
  /** Gap between the two staves of a piano system, in staff spacings. */
  staveGap?: number
  seed?: number
  /** The notes are between these half steps above the bottom line (default -2 to 10). */
  pitch?: [number, number]
  /**
   * No random notes. One lone note on this many ledger lines above the first stave of the first
   * system, and one below the last stave of the last system.
   */
  lone?: { above: number; below: number }
  /** Like `lone`, for any system (and no random notes either): one note on n ledger lines. */
  ledgerNotes?: { system: number; where: 'above' | 'below'; n: number }[]
  /**
   * Rows of small text (words, pedal marks, a tempo mark) at a distance in staff spacings from the
   * lowest or highest ink of the system (a lone note counts). `size` is the text height in spacings.
   */
  marks?: { system: number; where: 'above' | 'below'; gap: number; size?: number }[]
}

// Draws a page with a simple model of engraved music: ruled staves with clef, noteheads, stems and
// bar lines, joined by a brace and a bar at the left in piano systems. The lines are drawn
// directly at their slope, never by rotating, so the test does not use the code it tests.
function makePage(o: PageOptions): {
  gray: Gray
  extents: Extent[]
  staves: number
  /** The highest and lowest row with real ink. */
  inkFirst: number
  inkLast: number
  /** Where each text mark was drawn. */
  marked: { system: number; top: number; bottom: number }[]
} {
  const { width: w, height: h, spacing } = o
  const rng = random(o.seed ?? 7)
  const aa = o.antialias ?? false
  const sp = aa ? spacing * 1.03 : spacing
  const thick = aa ? 1.6 : 2
  const tan = Math.tan(((o.tilt ?? 0) * Math.PI) / 180)
  const cover = new Float32Array(w * h)

  // Fills one column between two (fractional) rows. The tilt moves the column up or down.
  const column = (x: number, ya: number, yb: number): void => {
    if (x < 0 || x >= w) return
    const off = (x - w / 2) * tan
    const a = ya + off
    const b = yb + off
    for (let y = Math.max(0, Math.floor(a)); y <= Math.min(h - 1, Math.ceil(b) - 1); y++) {
      const overlap = Math.min(b, y + 1) - Math.max(a, y)
      const c = aa ? overlap : overlap >= 0.5 ? 1 : 0
      if (c > 0) cover[y * w + x] = Math.min(1, cover[y * w + x] + c)
    }
  }
  const rect = (x0: number, x1: number, ya: number, yb: number): void => {
    for (let x = Math.round(x0); x < Math.round(x1); x++) column(x, ya, yb)
  }
  const hline = (x0: number, x1: number, y: number): void =>
    rect(x0, x1, y - thick / 2, y + thick / 2)
  const vline = (x: number, ya: number, yb: number, width: number): void => {
    const x0 = Math.round(x - width / 2)
    rect(x0, x0 + Math.max(1, Math.round(width)), ya, yb)
  }
  const ellipse = (cx: number, cy: number, rx: number, ry: number): void => {
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const t = (x + 0.5 - cx) / rx
      if (Math.abs(t) >= 1) continue
      const half = ry * Math.sqrt(1 - t * t)
      column(x, cy - half, cy + half)
    }
  }
  // A block of text: letters made of a stem and two bars, with gaps between.
  const letters = (x0: number, y0: number, count: number, size: number): void => {
    for (let i = 0; i < count; i++) {
      const x = x0 + i * size * 0.8
      rect(x, x + 3, y0, y0 + size)
      rect(x, x + size * 0.4, y0, y0 + 3)
      rect(x, x + size * 0.4, y0 + size * 0.5, y0 + size * 0.5 + 3)
    }
  }

  const left = Math.round(w * 0.08)
  const extents: Extent[] = []
  let staveNumber = 0
  const marked: { system: number; top: number; bottom: number }[] = []
  const staveHeight = 4 * sp
  const offset = aa ? 0.37 : 0
  for (const sys of o.systems) {
    const right = sys.right ?? Math.round(w * 0.92)
    const gap = (o.staveGap ?? 7) * spacing
    const tops = sys.staves === 2 ? [sys.top, sys.top + staveHeight + gap] : [sys.top]
    for (const top of tops) {
      const t = top + offset
      for (let l = 0; l < 5; l++) {
        if (o.skipLine && o.skipLine.stave === staveNumber && o.skipLine.line === l) continue
        hline(left, right, t + l * sp)
      }
      // Treble-clef-like blob, then notes with stems, ledger lines and bar lines.
      ellipse(left + 2 * sp, t + 2 * sp, 0.6 * sp, 2.6 * sp)
      let n = 0
      for (
        let x = left + 5 * sp;
        !o.lone && !o.ledgerNotes && x < right - 3 * sp;
        x += 3.2 * sp, n++
      ) {
        const [low, high] = o.pitch ?? [-2, 10]
        const p = low + Math.floor(rng() * (high - low + 1))
        const y = t + staveHeight - (p * sp) / 2
        ellipse(x, y, 0.75 * sp, 0.52 * sp)
        if (p < 0)
          for (let q = 0; q >= p; q -= 2) hline(x - sp, x + sp, t + staveHeight - (q * sp) / 2)
        if (p > 8)
          for (let q = 10; q <= p; q += 2) hline(x - sp, x + sp, t + staveHeight - (q * sp) / 2)
        if (p < 4) vline(x + 0.75 * sp - 1, y - 3.5 * sp, y, 1.4)
        else vline(x - 0.75 * sp + 1, y, y + 3.5 * sp, 1.4)
        if (n % 4 === 3) vline(x + 1.6 * sp, t, t + staveHeight, 1.5)
      }
      staveNumber++
    }
    const index = extents.length
    const ledgers = (where: 'above' | 'below'): number => {
      let n = 0
      if (o.lone && where === 'above' && index === 0) n = o.lone.above
      if (o.lone && where === 'below' && index === o.systems.length - 1) n = o.lone.below
      for (const l of o.ledgerNotes ?? []) if (l.system === index && l.where === where) n = l.n
      return n
    }
    const above = ledgers('above')
    if (above > 0) {
      const x = w / 2
      for (let k = 1; k <= above; k++) hline(x - sp, x + sp, tops[0] + offset - k * sp)
      ellipse(x, tops[0] + offset - above * sp, 0.75 * sp, 0.52 * sp)
    }
    const below = ledgers('below')
    if (below > 0) {
      const x = w / 2
      const base = tops[tops.length - 1] + offset + staveHeight
      for (let k = 1; k <= below; k++) hline(x - sp, x + sp, base + k * sp)
      ellipse(x, base + below * sp, 0.75 * sp, 0.52 * sp)
    }
    if (sys.staves === 2) {
      const a = sys.top + offset
      const b = tops[1] + offset + staveHeight
      if (o.barline ?? true) vline(left, a, b, 2)
      if (o.brace ?? true) {
        // A curve that bulges to the left in the middle of the system.
        for (let y = a; y < b; y++) {
          const u = (y - a) / (b - a)
          const cx = left - sp * (0.9 + 0.8 * (1 - Math.abs(2 * u - 1)))
          rect(cx - 0.3 * sp, cx + 0.3 * sp, y, y + 1)
        }
      }
    }
    const last = tops[tops.length - 1] + offset + staveHeight
    const sysIndex = index
    for (const m of o.marks ?? []) {
      if (m.system !== sysIndex) continue
      const size = (m.size ?? 1.2) * sp
      const ledger = ledgers(m.where)
      const reach = ledger > 0 ? (ledger + 0.6) * sp : 0
      const y =
        m.where === 'above'
          ? sys.top + offset - reach - m.gap * sp - size
          : last + reach + m.gap * sp
      letters(left + 5 * sp, y, 30, size)
      marked.push({ system: sysIndex, top: y, bottom: y + size })
    }
    extents.push({ top: sys.top + offset, bottom: last })
  }
  if (o.text) {
    const first = extents[0].top
    letters(w * 0.3, first - 9 * spacing, 18, 3 * spacing)
    const lastBottom = extents[extents.length - 1].bottom
    for (let r = 0; r < 4; r++)
      letters(w * 0.1, lastBottom + 5 * spacing + r * 2.6 * spacing, 40, 1.2 * spacing)
  }

  const paper = 235
  const ink = o.ink ?? 30
  const data = new Uint8ClampedArray(w * h)
  const noise = o.noise ?? 0
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const light = o.light ? o.light(x, y) : 1
      let v = paper * light * (1 - cover[y * w + x] * (1 - ink / 255))
      if (noise > 0) v += (rng() + rng() + rng() - 1.5) * 2 * noise
      if (o.speckle && rng() < o.speckle) v = 90
      data[y * w + x] = v
    }
  }
  let inkFirst = h
  let inkLast = 0
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (cover[y * w + x] > 0.5) {
        inkFirst = Math.min(inkFirst, y)
        inkLast = Math.max(inkLast, y)
      }
    }
  }
  return {
    gray: { width: w, height: h, data },
    extents,
    staves: staveNumber,
    inkFirst,
    inkLast,
    marked
  }
}

// The boxes must hold their system with the padding, stay out of the neighbours' staves, and be
// as wide as the staff lines.
function expectBoxes(
  page: { extents: Extent[] },
  boxes: { x: number; y: number; width: number; height: number }[],
  pageWidth: number,
  pageHeight: number,
  bounds: { left: number; right: number }[]
): void {
  expect(boxes).toHaveLength(page.extents.length)
  boxes.forEach((box, i) => {
    const ext = page.extents[i]
    const pad = 0.12 * 40 // 12% of one staff height (spacing 10)
    expect(box.y).toBeLessThanOrEqual(ext.top - pad + 1)
    expect(box.y + box.height).toBeGreaterThanOrEqual(ext.bottom + pad - 1)
    if (i > 0) expect(box.y).toBeGreaterThanOrEqual(page.extents[i - 1].bottom)
    if (i < boxes.length - 1) {
      expect(box.y + box.height).toBeLessThanOrEqual(page.extents[i + 1].top)
    }
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.y + box.height).toBeLessThanOrEqual(pageHeight)
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(pageWidth)
    expect(box.x).toBeLessThanOrEqual(bounds[i].left + 2)
    expect(box.x + box.width).toBeGreaterThanOrEqual(bounds[i].right - 2)
  })
}

const W = 1000
const H = 1400
const FULL = { left: Math.round(W * 0.08), right: Math.round(W * 0.92) }

const grandSystems: SystemSpec[] = [180, 480, 780, 1080].map((top) => ({ top, staves: 2 }))
const melodySystems: SystemSpec[] = [120, 320, 520, 720, 920, 1120].map((top) => ({
  top,
  staves: 1
}))

describe('findLines on clean made-up pages', () => {
  it('finds the 4 piano systems (2 staves each, brace and bar) as 4 lines', () => {
    const page = makePage({ width: W, height: H, spacing: 10, systems: grandSystems })
    const found = findLines(page.gray)
    expect(found.staves).toBe(8)
    expect(found.confident).toBe(true)
    expectBoxes(page, found.lines, W, H, Array(4).fill(FULL))
  })

  it('finds 6 single melody staves as 6 lines', () => {
    const page = makePage({ width: W, height: H, spacing: 10, systems: melodySystems })
    const found = findLines(page.gray)
    expect(found.staves).toBe(6)
    expect(found.confident).toBe(true)
    expectBoxes(page, found.lines, W, H, Array(6).fill(FULL))
  })

  it('does not count a title above, or a block of small text below, as lines', () => {
    const page = makePage({
      width: W,
      height: H,
      spacing: 10,
      text: true,
      systems: [180, 480, 780].map((top) => ({ top, staves: 2 as const }))
    })
    const found = findLines(page.gray)
    expect(found.staves).toBe(6)
    expect(found.lines).toHaveLength(3)
    expect(found.confident).toBe(true)
    expectBoxes(page, found.lines, W, H, Array(3).fill(FULL))
  })

  it('finds a page whose staff lines slope by 0.5 degrees (more than a staff spacing in 1600 px)', () => {
    const page = makePage({
      width: 1600,
      height: 1200,
      spacing: 10,
      tilt: 0.5,
      systems: [150, 500, 850].map((top) => ({ top, staves: 1 as const }))
    })
    const found = findLines(page.gray)
    expect(found.staves).toBe(3)
    expect(found.confident).toBe(true)
    const bounds = { left: Math.round(1600 * 0.08), right: Math.round(1600 * 0.92) }
    expectBoxes(page, found.lines, 1600, 1200, Array(3).fill(bounds))
  })

  it('finds a tilt of -0.5 degrees too', () => {
    const page = makePage({
      width: 1600,
      height: 1200,
      spacing: 10,
      tilt: -0.5,
      systems: [150, 500, 850].map((top) => ({ top, staves: 2 as const }))
    })
    // Not enough room for three piano systems here, so only count what is on the page.
    const found = findLines(page.gray)
    expect(found.lines.length).toBe(page.extents.filter((e) => e.bottom < 1200).length)
  })

  it('keeps a last system that ends halfway across the page', () => {
    const systems: SystemSpec[] = [
      { top: 180, staves: 2 },
      { top: 500, staves: 2 },
      { top: 820, staves: 2, right: Math.round(W * 0.5) }
    ]
    const page = makePage({ width: W, height: H, spacing: 10, systems })
    const found = findLines(page.gray)
    expect(found.staves).toBe(6)
    expect(found.lines).toHaveLength(3)
    expect(found.confident).toBe(true)
    expectBoxes(page, found.lines, W, H, [FULL, FULL, { left: FULL.left, right: W * 0.5 }])
    // The short line is cut short too, not padded to the full width.
    expect(found.lines[2].width).toBeLessThan(W * 0.6)
  })
})

describe('findLines on rough made-up pages', () => {
  const unevenLight = (x: number, y: number): number =>
    0.62 + 0.38 * ((x / W) * 0.6 + (y / H) * 0.4) + 0.08 * Math.sin(y / 90)

  it('copes with noise, specks, uneven light and soft anti-aliased lines on piano systems', () => {
    const page = makePage({
      width: W,
      height: H,
      spacing: 10,
      systems: grandSystems,
      antialias: true,
      noise: 12,
      speckle: 0.004,
      light: unevenLight,
      ink: 70
    })
    const found = findLines(page.gray)
    expect(found.staves).toBe(8)
    expect(found.lines).toHaveLength(4)
    expectBoxes(page, found.lines, W, H, Array(4).fill(FULL))
  })

  it('copes with the same roughness on single melody staves', () => {
    const page = makePage({
      width: W,
      height: H,
      spacing: 10,
      systems: melodySystems,
      antialias: true,
      noise: 12,
      speckle: 0.004,
      light: unevenLight,
      ink: 70,
      seed: 21
    })
    const found = findLines(page.gray)
    expect(found.staves).toBe(6)
    expectBoxes(page, found.lines, W, H, Array(6).fill(FULL))
  })

  it('copes with a faint pencil-like ink on a dim photo', () => {
    const page = makePage({
      width: W,
      height: H,
      spacing: 10,
      systems: melodySystems,
      antialias: true,
      noise: 8,
      ink: 150,
      light: (x, y) => 0.5 + 0.4 * (x / W) + 0.1 * (y / H),
      seed: 3
    })
    const found = findLines(page.gray)
    expect(found.staves).toBe(6)
    expectBoxes(page, found.lines, W, H, Array(6).fill(FULL))
  })

  it('copes with noise on a tilted, anti-aliased page', () => {
    const page = makePage({
      width: 1600,
      height: 1200,
      spacing: 10,
      tilt: 0.5,
      antialias: true,
      noise: 10,
      speckle: 0.003,
      light: (x) => 0.7 + 0.3 * (x / 1600),
      systems: [150, 500, 850].map((top) => ({ top, staves: 1 as const })),
      seed: 5
    })
    const found = findLines(page.gray)
    expect(found.staves).toBe(3)
    const bounds = { left: Math.round(1600 * 0.08), right: Math.round(1600 * 0.92) }
    expectBoxes(page, found.lines, 1600, 1200, Array(3).fill(bounds))
  })

  it('still finds a stave when one of its five lines is faded away', () => {
    const page = makePage({
      width: W,
      height: H,
      spacing: 10,
      systems: melodySystems,
      skipLine: { stave: 2, line: 2 },
      noise: 6
    })
    const found = findLines(page.gray)
    expect(found.staves).toBe(6)
    expectBoxes(page, found.lines, W, H, Array(6).fill(FULL))
  })

  it('works on a small page with thin lines', () => {
    const page = makePage({
      width: 500,
      height: 700,
      spacing: 6,
      systems: [90, 240, 390, 540].map((top) => ({ top, staves: 1 as const })),
      antialias: true,
      noise: 6
    })
    const found = findLines(page.gray)
    expect(found.staves).toBe(4)
    expect(found.lines).toHaveLength(4)
  })

  it('joins piano staves by a bar alone, or by a brace alone', () => {
    for (const marks of [{ brace: false }, { barline: false }]) {
      const page = makePage({
        width: W,
        height: H,
        spacing: 10,
        systems: grandSystems,
        noise: 6,
        ...marks
      })
      const found = findLines(page.gray)
      expect(found.staves).toBe(8)
      expect(found.lines).toHaveLength(4)
    }
  })

  it('does not join two staves that are close but have no brace or bar', () => {
    const page = makePage({
      width: W,
      height: H,
      spacing: 10,
      systems: grandSystems,
      brace: false,
      barline: false
    })
    const found = findLines(page.gray)
    expect(found.staves).toBe(8)
    expect(found.lines).toHaveLength(8)
  })
})

describe('findLines keeps notes far above and below the staves', () => {
  const cases: [number, number, number, number][] = []
  for (const width of [960, 1200, 1680, 2400])
    for (const tilt of [0.5, 2])
      for (const ledgers of [1, 2, 3]) cases.push([width, tilt, ledgers, 0])
  it.each(cases)(
    '%d px wide, tilt %d degrees, a lone note on %d ledger lines',
    (width, tilt, n) => {
      const spacing = width / 120
      const height = Math.round(width * 1.414)
      const page = makePage({
        width,
        height,
        spacing,
        tilt,
        lone: { above: n, below: n },
        systems: [16, 42, 68].map((k) => ({ top: Math.round(k * spacing), staves: 2 as const }))
      })
      const found = findLines(page.gray)
      expect(found.lines).toHaveLength(3)
      // Every bit of ink at the top and the bottom of the page lies inside the first and last box.
      expect(found.lines[0].y).toBeLessThanOrEqual(page.inkFirst)
      const last = found.lines[2]
      expect(last.y + last.height).toBeGreaterThan(page.inkLast)
      // And boxes never overlap.
      for (let i = 1; i < 3; i++) {
        expect(found.lines[i].y).toBeGreaterThanOrEqual(
          found.lines[i - 1].y + found.lines[i - 1].height
        )
      }
    }
  )
})

describe('findLines keeps the words and marks that belong to a system', () => {
  const contains = (
    found: { lines: { y: number; height: number }[] },
    page: { marked: { system: number; top: number; bottom: number }[] }
  ): void => {
    for (const m of page.marked) {
      const box = found.lines[m.system]
      expect(box.y).toBeLessThanOrEqual(Math.floor(m.top))
      expect(box.y + box.height).toBeGreaterThanOrEqual(Math.ceil(m.bottom))
    }
    for (let i = 1; i < found.lines.length; i++) {
      const a = found.lines[i - 1]
      expect(found.lines[i].y).toBeGreaterThanOrEqual(a.y + a.height)
    }
  }

  it.each([1.5, 2.5])('keeps pedal marks %d spacings under low ledger notes', (gap) => {
    const page = makePage({
      width: W,
      height: H,
      spacing: 10,
      lone: { above: 0, below: 3 },
      marks: [{ system: 2, where: 'below', gap, size: 1.4 }],
      systems: [180, 480, 780].map((top) => ({ top, staves: 2 as const }))
    })
    const found = findLines(page.gray)
    expect(found.lines).toHaveLength(3)
    contains(found, page)
  })

  it.each([1.5, 2.5])('keeps a tempo mark %d spacings above the first system', (gap) => {
    const page = makePage({
      width: W,
      height: H,
      spacing: 10,
      marks: [{ system: 0, where: 'above', gap, size: 1.3 }],
      systems: [180, 480, 780].map((top) => ({ top, staves: 2 as const }))
    })
    const found = findLines(page.gray)
    expect(found.lines).toHaveLength(3)
    contains(found, page)
  })

  it('keeps a second verse of words under the last melody staff', () => {
    const page = makePage({
      width: W,
      height: H,
      spacing: 10,
      marks: [
        { system: 5, where: 'below', gap: 2.6 },
        { system: 5, where: 'below', gap: 4.3 }
      ],
      systems: melodySystems
    })
    const found = findLines(page.gray)
    expect(found.lines).toHaveLength(6)
    contains(found, page)
  })

  it.each([9, 10, 11])(
    'keeps two verses with their own melody staff when the staves are %d spacings apart',
    (apart) => {
      const pitch = (4 + apart) * 10
      const tops = [0, 1, 2, 3, 4, 5].map((k) => 120 + k * pitch)
      const marks = tops.flatMap((_, system) => [
        { system, where: 'below' as const, gap: 2.6 },
        { system, where: 'below' as const, gap: 4.3 }
      ])
      const page = makePage({
        width: W,
        height: H,
        spacing: 10,
        marks,
        // Notes inside the stave, so no stem reaches into the words of the system above.
        pitch: [2, 8],
        systems: tops.map((top) => ({ top, staves: 1 as const }))
      })
      const found = findLines(page.gray)
      expect(found.lines).toHaveLength(6)
      contains(found, page)
    }
  )

  it('keeps a page number more than 3 spacings away out of the last box', () => {
    const page = makePage({
      width: W,
      height: H,
      spacing: 10,
      marks: [{ system: 2, where: 'below', gap: 8 }],
      systems: [180, 480, 780].map((top) => ({ top, staves: 2 as const }))
    })
    const found = findLines(page.gray)
    const last = found.lines[2]
    expect(last.y + last.height).toBeLessThan(page.marked[0].top)
  })
})

describe('findLines keeps an 8va mark with the system it is over', () => {
  for (const n of [1, 2, 3]) {
    // The two notes and the mark (2 spacings) have to fit between the staves, with clearly more
    // room above the mark than between the mark and its note.
    it.each([8, 9, 10, 11, 12].filter((apart) => apart - 2 * n - 1 >= 3.4))(
      `keeps an 8va over ${n} ledger lines with its system when the staves are %d spacings apart`,
      (apart) => {
        const lowerTop = 300 + apart * 10
        const page = makePage({
          width: W,
          height: H,
          spacing: 10,
          // The upper system ends in low ledger notes, the lower one starts under high ones.
          ledgerNotes: [
            { system: 0, where: 'below', n },
            { system: 1, where: 'above', n }
          ],
          marks: [{ system: 1, where: 'above', gap: 0.8, size: 1.2 }],
          systems: [
            { top: 150, staves: 2 as const },
            { top: lowerTop, staves: 2 as const }
          ]
        })
        const found = findLines(page.gray)
        expect(found.lines).toHaveLength(2)
        const mark = page.marked[0]
        expect(found.lines[1].y).toBeLessThanOrEqual(Math.floor(mark.top))
        expect(found.lines[0].y + found.lines[0].height).toBeLessThanOrEqual(found.lines[1].y)
        // The upper system keeps its low notes.
        const low = page.extents[0].bottom + n * 10 + 6
        expect(found.lines[0].y + found.lines[0].height).toBeGreaterThanOrEqual(low)
      }
    )
  }
})

describe('findLines with no music', () => {
  it('gives zero lines for a noisy page of speckles and text, and does not crash', () => {
    const rng = random(99)
    const w = 800
    const h = 1000
    const data = new Uint8ClampedArray(w * h)
    for (let i = 0; i < data.length; i++) {
      data[i] = 220 + (rng() - 0.5) * 50
      if (rng() < 0.03) data[i] = 40
    }
    const found = findLines({ width: w, height: h, data })
    expect(found.lines).toEqual([])
    expect(found.staves).toBe(0)
    expect(found.confident).toBe(false)
  })

  it('gives zero lines for a blank page, an all-black page and a tiny picture', () => {
    for (const value of [255, 0]) {
      const data = new Uint8ClampedArray(400 * 500).fill(value)
      const found = findLines({ width: 400, height: 500, data })
      expect(found.lines).toEqual([])
      expect(found.confident).toBe(false)
    }
    const tiny = findLines({ width: 1, height: 1, data: new Uint8ClampedArray(1) })
    expect(tiny.lines).toEqual([])
    const empty = findLines({ width: 0, height: 0, data: new Uint8ClampedArray(0) })
    expect(empty.lines).toEqual([])
  })

  it('gives zero lines for a page of text only (several rows of letters)', () => {
    const page = makePage({
      width: W,
      height: H,
      spacing: 10,
      systems: [{ top: 300, staves: 1 }],
      text: true
    })
    // Blank out the staff area itself, so only the title and the small text are left.
    for (let y = 280; y < 360; y++) page.gray.data.fill(235, y * W, (y + 1) * W)
    const found = findLines(page.gray)
    expect(found.lines).toEqual([])
  })
})

describe('findLines speed', () => {
  it('handles a noisy 2400 px wide page with 6 piano systems in under 2 seconds', () => {
    const page = makePage({
      width: 2400,
      height: 3400,
      spacing: 24,
      systems: [200, 720, 1240, 1760, 2280, 2800].map((top) => ({ top, staves: 2 as const })),
      noise: 10,
      speckle: 0.002,
      antialias: true,
      light: (x, y) => 0.7 + 0.3 * (x / 2400) - 0.1 * (y / 3400)
    })
    // The fastest of 3 runs: a busy machine slows single runs, but not all of them.
    let best = Infinity
    for (let run = 0; run < 3; run++) {
      const started = Date.now()
      const found = findLines(page.gray)
      best = Math.min(best, Date.now() - started)
      expect(found.lines).toHaveLength(6)
    }
    expect(best).toBeLessThan(2000)
  })
})

describe('binarize', () => {
  it('marks a faint line on a page that is much darker on one side', () => {
    const w = 200
    const h = 100
    const data = new Uint8ClampedArray(w * h)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const paper = 120 + (120 * x) / w
        data[y * w + x] = y === 50 ? paper - 60 : paper
      }
    }
    const bin = binarize({ width: w, height: h, data })
    let onLine = 0
    let elsewhere = 0
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!bin.data[y * w + x]) continue
        if (y === 50) onLine++
        else elsewhere++
      }
    }
    expect(onLine).toBeGreaterThan(w * 0.95)
    expect(elsewhere).toBe(0)
  })

  it('does not mark paper grain', () => {
    const rng = random(4)
    const data = new Uint8ClampedArray(300 * 300)
    for (let i = 0; i < data.length; i++) data[i] = 230 + (rng() - 0.5) * 16
    const bin = binarize({ width: 300, height: 300, data })
    expect(bin.data.reduce((a, b) => a + b, 0)).toBe(0)
  })
})

// A hand-made black and white picture: each row range is filled from x0 to x1.
function bin(width: number, height: number, fills: [number, number, number, number][]): Binary {
  const data = new Uint8Array(width * height)
  for (const [x0, x1, y0, y1] of fills) {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) data[y * width + x] = 1
  }
  return { width, height, data }
}

describe('findStaffLines', () => {
  it('finds the centre of each ruled line and the spacing', () => {
    const fills: [number, number, number, number][] = []
    for (const top of [40, 200]) {
      for (let k = 0; k < 5; k++) fills.push([20, 380, top + k * 12, top + k * 12 + 2])
    }
    // Short marks (letters) are not lines.
    fills.push([100, 120, 120, 123], [150, 170, 120, 123])
    const found = findStaffLines(bin(400, 300, fills))
    expect(found.lines).toHaveLength(10)
    expect(found.spacing).toBeCloseTo(12, 0)
    expect(found.lines[0].y).toBeCloseTo(40.5, 0)
    expect(found.lines[5].y).toBeCloseTo(200.5, 0)
    expect(found.lines[0].left).toBe(20)
    expect(found.lines[0].right).toBe(380)
  })

  it('ignores a thick dark band (a table edge or a shadow)', () => {
    const fills: [number, number, number, number][] = [[0, 400, 250, 290]]
    for (let k = 0; k < 5; k++) fills.push([20, 380, 40 + k * 12, 42 + k * 12])
    const found = findStaffLines(bin(400, 300, fills))
    expect(found.lines).toHaveLength(5)
  })

  it('reports no lines for an empty picture', () => {
    const found = findStaffLines(bin(100, 100, []))
    expect(found.lines).toEqual([])
  })
})

function line(y: number): StaffLine {
  return { y, left: 10, right: 500 }
}

describe('groupStaves', () => {
  it('groups ten evenly spaced lines into two staves of five', () => {
    const ys = [100, 112, 124, 136, 148, 300, 312, 324, 336, 348]
    const staves = groupStaves(ys.map(line), 12)
    expect(staves).toHaveLength(2)
    expect(staves[0].top).toBeCloseTo(100)
    expect(staves[0].bottom).toBeCloseTo(148)
    expect(staves[1].top).toBeCloseTo(300)
    expect(staves.every((s) => !s.partial)).toBe(true)
  })

  it('tolerates one missed line inside a stave', () => {
    const staves = groupStaves([100, 112, 136, 148].map(line), 12)
    expect(staves).toHaveLength(1)
    expect(staves[0].top).toBeCloseTo(100)
    expect(staves[0].bottom).toBeCloseTo(148)
    expect(staves[0].partial).toBe(false)
  })

  it('keeps four lines in a row as a partial stave that reaches half a spacing further each way', () => {
    const staves = groupStaves([100, 112, 124, 136].map(line), 12)
    expect(staves).toHaveLength(1)
    expect(staves[0].partial).toBe(true)
    expect(staves[0].top).toBeCloseTo(94)
    expect(staves[0].bottom).toBeCloseTo(142)
  })

  it('drops stray lines that do not make a stave', () => {
    const staves = groupStaves([30, 100, 112, 124, 136, 148, 220, 235, 400].map(line), 12)
    expect(staves).toHaveLength(1)
    expect(staves[0].top).toBeCloseTo(100)
  })

  it('allows a little wobble in the spacing', () => {
    const staves = groupStaves([100, 111, 124.5, 135, 149].map(line), 12)
    expect(staves).toHaveLength(1)
  })

  it('gives nothing for no lines', () => {
    expect(groupStaves([], 12)).toEqual([])
  })
})

describe('groupSystems', () => {
  it('joins the two staves of a piano system and keeps systems apart', () => {
    const page = makePage({ width: W, height: H, spacing: 10, systems: grandSystems })
    const found = findStaffLines(binarize(page.gray))
    const staves = groupStaves(found.lines, found.spacing)
    const { systems, clean } = groupSystems(found.sheared, staves, found.spacing)
    expect(systems.map((s) => s.length)).toEqual([2, 2, 2, 2])
    expect(clean).toBe(true)
  })

  it('keeps single melody staves apart even when they are evenly spaced', () => {
    const page = makePage({ width: W, height: H, spacing: 10, systems: melodySystems })
    const found = findStaffLines(binarize(page.gray))
    const staves = groupStaves(found.lines, found.spacing)
    const { systems, clean } = groupSystems(found.sheared, staves, found.spacing)
    expect(systems.map((s) => s.length)).toEqual([1, 1, 1, 1, 1, 1])
    expect(clean).toBe(true)
  })

  it('does not join staves that are too far apart even if a long bar crosses between them', () => {
    // Two staves with 20 spacings between them and a page-high bar at the left.
    const fills: [number, number, number, number][] = [[20, 21, 20, 340]]
    for (const top of [40, 280]) {
      for (let k = 0; k < 5; k++) fills.push([20, 380, top + k * 12, top + k * 12 + 2])
    }
    const picture = bin(400, 400, fills)
    const found = findStaffLines(picture)
    const staves = groupStaves(found.lines, found.spacing)
    expect(staves).toHaveLength(2)
    const { systems } = groupSystems(found.sheared, staves, found.spacing)
    expect(systems.map((s) => s.length)).toEqual([1, 1])
  })
})

describe('cutRects', () => {
  const picture = bin(100, 300, [
    [10, 90, 40, 60],
    [20, 70, 200, 220]
  ])
  const extents = [
    { top: 44, bottom: 56 },
    { top: 204, bottom: 216 }
  ]

  it('cuts halfway between systems, up to the ink at the page ends, and trims the sides to ink', () => {
    const rects = cutRects(picture, extents, 12)
    expect(rects).toEqual([
      { x: 10, y: 32, width: 80, height: 98 },
      { x: 20, y: 130, width: 50, height: 98 }
    ])
  })

  it('adds at least 12 percent of the staff height above and below', () => {
    const lone = bin(100, 300, [[10, 90, 100, 150]])
    const [rect] = cutRects(lone, [{ top: 100, bottom: 150 }], 50)
    expect(rect.y).toBeLessThanOrEqual(94)
    expect(rect.y + rect.height).toBeGreaterThanOrEqual(156)
  })

  it('keeps the padding inside the page', () => {
    const edge = bin(100, 300, [[10, 90, 2, 52]])
    const [rect] = cutRects(edge, [{ top: 2, bottom: 52 }], 50)
    expect(rect.y).toBe(0)
  })

  it('adds room for a tilted page to the padding', () => {
    const lone = bin(100, 300, [[10, 90, 100, 150]])
    const [plain] = cutRects(lone, [{ top: 100, bottom: 150 }], 50)
    const [tilted] = cutRects(lone, [{ top: 100, bottom: 150 }], 50, 10)
    expect(tilted.y).toBe(plain.y - 10)
    expect(tilted.y + tilted.height).toBe(plain.y + plain.height + 10)
  })

  it('gives the first and last box room for a high and a low note, even on an otherwise empty page', () => {
    const lone = bin(100, 300, [[10, 90, 100, 150]])
    const [rect] = cutRects(lone, [{ top: 100, bottom: 150 }], 40)
    // Four staff spacings (10 px each) above and below.
    expect(rect.y).toBeLessThanOrEqual(60)
    expect(rect.y + rect.height).toBeGreaterThanOrEqual(190)
  })

  it('grows the first box up over ink that is less than a spacing away from more ink', () => {
    const marks = bin(100, 400, [
      [10, 90, 200, 250],
      [40, 60, 150, 195], // a tall mark 5 px above the stave
      [40, 60, 100, 146] // and more, 4 px further up
    ])
    const [rect] = cutRects(marks, [{ top: 200, bottom: 250 }], 40)
    expect(rect.y).toBeLessThanOrEqual(100)
  })

  it('cuts in the middle of the empty rows between systems, not the middle of the staves', () => {
    // Words under the upper system (rows 70 to 90) and nothing else until the lower system.
    const gap = bin(100, 300, [
      [10, 90, 40, 62],
      [10, 40, 70, 90],
      [10, 90, 200, 222]
    ])
    const rects = cutRects(
      gap,
      [
        { top: 44, bottom: 56 },
        { top: 204, bottom: 216 }
      ],
      12
    )
    expect(rects[0].y + rects[0].height).toBe(145)
    expect(rects[1].y).toBe(145)
  })

  it('never lets padding make two boxes overlap', () => {
    const tight = bin(100, 200, [
      [10, 90, 40, 60],
      [10, 90, 64, 84]
    ])
    const rects = cutRects(
      tight,
      [
        { top: 44, bottom: 56 },
        { top: 68, bottom: 80 }
      ],
      40
    )
    expect(rects[1].y).toBeGreaterThanOrEqual(rects[0].y + rects[0].height)
  })

  it('gives nothing for no systems', () => {
    expect(cutRects(picture, [], 12)).toEqual([])
  })
})
