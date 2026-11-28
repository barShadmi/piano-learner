import { describe, expect, it } from 'vitest'
import {
  cleanPage,
  cropToPaper,
  findTilt,
  flattenAndStretch,
  rotate,
  toGray,
  type Gray,
  type Rect
} from './cleanup'

// A small, repeatable random number generator, so the "noisy page" is the same on every run.
function random(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function blank(width: number, height: number, value = 255): Gray {
  return {
    width,
    height,
    data: new Uint8ClampedArray(width * height).fill(value)
  }
}

interface StaffOptions {
  /** The page is tilted by this many degrees (the lines have the slope tan(tilt)). */
  tilt?: number
  /** Where the ruled area starts and ends across, in pixels. */
  left?: number
  right?: number
  top?: number
  bottom?: number
  ink?: number
  /** Multiplies the brightness of a pixel: lets a test make uneven light. */
  light?: (x: number, y: number) => number
}

// Draws groups of five horizontal ruled lines (2 px thick, 10 px apart) like a page of sheet music.
// The lines are drawn straight at the wanted slope, not made by rotating, so the test does not use
// the code it is testing. Returns the picture and the rows where a line starts at the page's centre.
function drawStaves(g: Gray, o: StaffOptions = {}): void {
  const { width: w, height: h } = g
  const tan = Math.tan(((o.tilt ?? 0) * Math.PI) / 180)
  const left = o.left ?? Math.round(w * 0.08)
  const right = o.right ?? Math.round(w * 0.92)
  const top = o.top ?? Math.round(h * 0.1)
  const bottom = o.bottom ?? Math.round(h * 0.9)
  const ink = o.ink ?? 30
  const cx = w / 2
  const pitch = Math.round(w / 6.6) // distance between two staves
  const gap = Math.max(4, Math.round(w / 60)) // distance between two lines
  for (let y0 = top; y0 + gap * 4 + 2 < bottom; y0 += pitch) {
    for (let k = 0; k < 5; k++) {
      for (let x = left; x < right; x++) {
        const y = Math.round(y0 + k * gap + (x - cx) * tan)
        for (let t = 0; t < 2; t++) {
          const yy = y + t
          if (yy < 0 || yy >= h) continue
          g.data[yy * w + x] = ink
        }
      }
    }
  }
  if (o.light) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) g.data[y * w + x] *= o.light(x, y)
    }
  }
}

function staffPage(w: number, h: number, o: StaffOptions = {}): Gray {
  const g = blank(w, h)
  drawStaves(g, o)
  return g
}

function toRgba(g: Gray): {
  width: number
  height: number
  data: Uint8ClampedArray
} {
  const data = new Uint8ClampedArray(g.width * g.height * 4)
  for (let i = 0; i < g.data.length; i++) {
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = g.data[i]
    data[i * 4 + 3] = 255
  }
  return { width: g.width, height: g.height, data }
}

// How spiky the row sums are: bigger means the lines lie flat along the rows.
function rowSpikiness(g: Gray): number {
  let total = 0
  for (let y = 0; y < g.height; y++) {
    let sum = 0
    for (let x = 0; x < g.width; x++) sum += 255 - g.data[y * g.width + x]
    total += sum * sum
  }
  return total
}

describe('toGray', () => {
  it('turns white to 255, black to 0 and weighs green more than blue', () => {
    const rgba = {
      width: 4,
      height: 1,
      data: new Uint8ClampedArray([
        255, 255, 255, 255, 0, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255
      ])
    }
    const g = toGray(rgba)
    expect(g.width).toBe(4)
    expect(g.height).toBe(1)
    expect(g.data[0]).toBe(255)
    expect(g.data[1]).toBe(0)
    expect(g.data[2]).toBeGreaterThan(g.data[3])
  })
})

describe('findTilt', () => {
  it.each([3, -4, 0])('finds a page tilted by %d degrees within 0.3', (tilt) => {
    const found = findTilt(staffPage(600, 800, { tilt }))
    expect(found.confident).toBe(true)
    // The answer is the angle that straightens the page, so it has the opposite sign.
    expect(Math.abs(found.angle + tilt)).toBeLessThan(0.3)
  })

  it('also works on a page wider than the 600 px working size', () => {
    const found = findTilt(staffPage(1500, 2000, { tilt: -2.5 }))
    expect(found.confident).toBe(true)
    expect(Math.abs(found.angle - 2.5)).toBeLessThan(0.3)
  })

  it('does not trust a blank page and leaves it alone', () => {
    expect(findTilt(blank(600, 800))).toEqual({ angle: 0, confident: false })
  })

  it('does not trust a noisy page and leaves it alone', () => {
    const rand = random(7)
    const g = blank(600, 800)
    for (let i = 0; i < g.data.length; i++) g.data[i] = Math.floor(rand() * 256)
    expect(findTilt(g)).toEqual({ angle: 0, confident: false })
  })
})

describe('rotate', () => {
  it('keeps the size and straightens a tilted page', () => {
    const tilted = staffPage(600, 800, { tilt: 3 })
    const fixed = rotate(tilted, -3)
    expect(fixed.width).toBe(600)
    expect(fixed.height).toBe(800)
    expect(rowSpikiness(fixed)).toBeGreaterThan(rowSpikiness(tilted) * 1.5)
  })

  it('gives back the same picture for angle 0', () => {
    const g = staffPage(200, 300)
    expect(Array.from(rotate(g, 0).data)).toEqual(Array.from(g.data))
  })
})

describe('cropToPaper', () => {
  it('cuts away the dark table around the paper and keeps the ink', () => {
    const table = blank(600, 800, 50)
    // Paper from x 100..500 and y 80..720, with ruled lines inside it.
    for (let y = 80; y < 720; y++) for (let x = 100; x < 500; x++) table.data[y * 600 + x] = 240
    drawStaves(table, { left: 140, right: 460, top: 140, bottom: 660 })
    const r = cropToPaper(table)
    expect(r.x).toBeGreaterThanOrEqual(98)
    expect(r.y).toBeGreaterThanOrEqual(78)
    expect(r.x + r.width).toBeLessThanOrEqual(502)
    expect(r.y + r.height).toBeLessThanOrEqual(722)
    // Everything that was inked is still inside.
    expect(r.x).toBeLessThanOrEqual(140)
    expect(r.x + r.width).toBeGreaterThanOrEqual(460)
    expect(r.y).toBeLessThanOrEqual(140)
    expect(r.y + r.height).toBeGreaterThanOrEqual(640)
  })

  it('leaves a page that is already clean almost unchanged', () => {
    const r = cropToPaper(staffPage(600, 800, { left: 30, right: 570, top: 40, bottom: 760 }))
    expect(r.width).toBeGreaterThanOrEqual(600 * 0.9)
    expect(r.height).toBeGreaterThanOrEqual(800 * 0.85)
    expect(r.x).toBeGreaterThanOrEqual(0)
    expect(r.x + r.width).toBeLessThanOrEqual(600)
    expect(r.y + r.height).toBeLessThanOrEqual(800)
  })

  it('gives the whole picture for a blank page', () => {
    expect(cropToPaper(blank(300, 400))).toEqual({
      x: 0,
      y: 0,
      width: 300,
      height: 400
    })
  })
})

// A dense page like piano music: pairs of five-line staves close together with many notes (blobs with
// stems). Ink is 0 or 1 at the page position (u, v). The page is pw x ph.
function denseInk(pw: number, ph: number): (u: number, v: number) => boolean {
  const rand = random(3)
  const sp = Math.max(3, (pw * 1.75) / 210)
  const th = Math.max(1, sp * 0.12)
  const margin = pw * 0.07
  const staves: number[] = []
  for (let y = ph * 0.12; y + 14 * sp < ph - margin; y += 19 * sp) staves.push(y, y + 10 * sp)
  const heads: Array<[number, number]> = []
  for (const top of staves) {
    for (let k = 0; k < 24; k++) {
      heads.push([
        margin + sp * 4 + (k * (pw - 2 * margin - sp * 6)) / 24,
        top + Math.floor(rand() * 13 - 2) * (sp / 2)
      ])
    }
  }
  return (u, v) => {
    if (u < margin || u > pw - margin) return false
    for (const t of staves)
      for (let l = 0; l < 5; l++) if (Math.abs(v - (t + l * sp)) < th) return true
    for (const [x, y] of heads) {
      const dx = (u - x) / (sp * 0.65)
      const dy = (y - v) / (sp * 0.5)
      if (dx * dx + dy * dy < 1) return true
      if (Math.abs(u - x - sp * 0.6) < th && v < y && v > y - sp * 3.5) return true
    }
    return false
  }
}

// Paper (pw x ph) with the dense music, laid on a table of grey `table` in a W x H picture.
function densePhoto(W: number, H: number, pw: number, ph: number, table: number): Gray {
  const ink = denseInk(pw, ph)
  const g = blank(W, H, table)
  const ox = Math.round((W - pw) / 2)
  const oy = Math.round((H - ph) / 2)
  for (let y = 0; y < ph; y++) {
    for (let x = 0; x < pw; x++) g.data[(y + oy) * W + x + ox] = ink(x, y) ? 40 : 235
  }
  return g
}

function inkBounds(g: Gray): Rect {
  let x0 = g.width,
    x1 = -1,
    y0 = g.height,
    y1 = -1
  for (let y = 0; y < g.height; y++) {
    for (let x = 0; x < g.width; x++) {
      if (g.data[y * g.width + x] < 55) {
        x0 = Math.min(x0, x)
        x1 = Math.max(x1, x)
        y0 = Math.min(y0, y)
        y1 = Math.max(y1, y)
      }
    }
  }
  return { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 }
}

describe('cropToPaper keeps all the music', () => {
  it.each([400, 600, 700, 800, 1000])('on a clean dense page %d px wide', (pw) => {
    const ph = Math.round(pw * 1.414)
    const g = densePhoto(pw, ph, pw, ph, 235)
    const ink = inkBounds(g)
    const r = cropToPaper(g)
    expect(r.x).toBeLessThanOrEqual(ink.x)
    expect(r.y).toBeLessThanOrEqual(ink.y)
    expect(r.x + r.width).toBeGreaterThanOrEqual(ink.x + ink.width)
    expect(r.y + r.height).toBeGreaterThanOrEqual(ink.y + ink.height)
  }, 30000)

  it.each([70, 90, 120, 150, 180])(
    'and cuts a table of grey %d around a 1600x2000 photo',
    (table) => {
      const pw = 1200
      const ph = 1700
      const g = densePhoto(1600, 2000, pw, ph, table)
      const ink = inkBounds(g) // the table is never darker than 120, so only the music counts
      const r = cropToPaper(g)
      const paperX = (1600 - pw) / 2
      const paperY = (2000 - ph) / 2
      expect(r.x).toBeGreaterThanOrEqual(paperX - 8)
      expect(r.y).toBeGreaterThanOrEqual(paperY - 8)
      expect(r.x + r.width).toBeLessThanOrEqual(paperX + pw + 8)
      expect(r.y + r.height).toBeLessThanOrEqual(paperY + ph + 8)
      expect(r.x).toBeLessThanOrEqual(ink.x)
      expect(r.y).toBeLessThanOrEqual(ink.y)
      expect(r.x + r.width).toBeGreaterThanOrEqual(ink.x + ink.width)
      expect(r.y + r.height).toBeGreaterThanOrEqual(ink.y + ink.height)
    },
    30000
  )
})

function expectKeepsInk(g: Gray, r: Rect): void {
  const ink = inkBounds(g)
  expect(r.x).toBeLessThanOrEqual(ink.x)
  expect(r.y).toBeLessThanOrEqual(ink.y)
  expect(r.x + r.width).toBeGreaterThanOrEqual(ink.x + ink.width)
  expect(r.y + r.height).toBeGreaterThanOrEqual(ink.y + ink.height)
}

describe('cropToPaper on a clean page with uneven light', () => {
  const cases: Array<[string, (x: number, y: number, w: number, h: number) => number]> = [
    ['light falling to 0.7 from left to right', (x, _y, w) => 1 - (0.3 * x) / w],
    ['light falling to 0.6 from top to bottom', (_x, y, _w, h) => 1 - (0.4 * y) / h],
    [
      'a vignette with corners at 0.6',
      (x, y, w, h) => 1 - (0.4 * (((x - w / 2) / (w / 2)) ** 2 + ((y - h / 2) / (h / 2)) ** 2)) / 2
    ],
    ['a dark hand shadow over a corner', (x, y, w, h) => (x > w * 0.7 && y > h * 0.7 ? 0.5 : 1)]
  ]
  it.each(cases)(
    'keeps all the music with %s',
    (_name, light) => {
      const w = 800
      const h = 1131
      const g = densePhoto(w, h, w, h, 235)
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) g.data[y * w + x] *= light(x, y, w, h)
      expectKeepsInk(g, cropToPaper(g))
    },
    30000
  )

  it('keeps all the music of a tilted photo on a table with a hand shadow', () => {
    const g = rotate(densePhoto(1600, 2000, 1200, 1700, 110), 4)
    for (let y = 0; y < 2000; y++) {
      for (let x = 0; x < 1600; x++) {
        if (Math.hypot(x - 1600, y - 2000) < 500) g.data[y * 1600 + x] *= 0.6
      }
    }
    const r = cropToPaper(g)
    expectKeepsInk(g, r)
    expect(r.width).toBeLessThan(1300)
  }, 30000)
})

describe('flattenAndStretch', () => {
  it('makes paper nearly white and ink dark under an uneven light', () => {
    const w = 600
    const h = 800
    const g = staffPage(w, h, { light: (x) => 1 - (0.55 * x) / w })
    const out = flattenAndStretch(g)
    expect(out.width).toBe(w)
    expect(out.height).toBe(h)
    // A strip of bare paper between the top margin and the first staff, and one line of ink.
    const gap = Math.max(4, Math.round(w / 60))
    const lineRow = Math.round(h * 0.1)
    for (const x of [60, 200, 300, 400, 540]) {
      expect(out.data[(lineRow - 5) * w + x]).toBeGreaterThan(230)
      expect(out.data[lineRow * w + x]).toBeLessThan(80)
      expect(out.data[(lineRow + gap + 5) * w + x]).toBeGreaterThan(230)
    }
  })

  it('does not crash on a blank page', () => {
    const out = flattenAndStretch(blank(100, 100))
    expect(out.data[5000]).toBe(255)
  })
})

describe('cleanPage', () => {
  it('straightens, crops and cleans a tilted photo on a table', () => {
    const w = 600
    const h = 800
    const photo = blank(w, h, 50)
    for (let y = 60; y < 740; y++) for (let x = 80; x < 520; x++) photo.data[y * w + x] = 230
    drawStaves(photo, {
      tilt: -4,
      left: 110,
      right: 490,
      top: 110,
      bottom: 700
    })
    const out = cleanPage(toRgba(photo), {})
    expect(out.confident).toBe(true)
    expect(Math.abs(out.angle - 4)).toBeLessThan(0.3)
    expect(out.crop.width).toBeLessThan(w * 0.85)
    expect(out.gray.width).toBe(out.crop.width)
    expect(out.gray.height).toBe(out.crop.height)
    // Mostly white paper now, with some dark ink.
    let white = 0
    let dark = 0
    for (const v of out.gray.data) {
      if (v > 230) white++
      if (v < 80) dark++
    }
    expect(white / out.gray.data.length).toBeGreaterThan(0.6)
    expect(dark).toBeGreaterThan(200)
  })

  it('uses the tilt Bar chose instead of looking for one', () => {
    const out = cleanPage(toRgba(staffPage(300, 400, { tilt: 3 })), {
      tiltOverride: 1.5
    })
    expect(out.angle).toBe(1.5)
  })

  it.each([
    [Number.NaN, 0],
    [Number.POSITIVE_INFINITY, 0],
    [99, 10],
    [-99, -10]
  ])('keeps a chosen tilt of %d inside what is allowed (%d)', (given, used) => {
    const out = cleanPage(toRgba(staffPage(300, 400)), { tiltOverride: given })
    expect(out.angle).toBe(used)
  })

  it('leaves a blank page alone with angle 0 and says it is not sure', () => {
    const out = cleanPage(toRgba(blank(300, 400)), {})
    expect(out.angle).toBe(0)
    expect(out.confident).toBe(false)
    expect(out.gray.width).toBe(300)
    expect(out.gray.height).toBe(400)
  })

  it('does not crash on a noisy page', () => {
    const rand = random(11)
    const g = blank(300, 400)
    for (let i = 0; i < g.data.length; i++) g.data[i] = Math.floor(rand() * 256)
    const out = cleanPage(toRgba(g), {})
    expect(out.angle).toBe(0)
    expect(out.confident).toBe(false)
    expect(out.gray.data.length).toBe(out.gray.width * out.gray.height)
  })

  it('makes the result at most 2400 px wide', () => {
    const out = cleanPage(toRgba(staffPage(3000, 400)), {})
    expect(out.gray.width).toBeLessThanOrEqual(2400)
  })

  it('cleans a page 2400 px wide in under 3 seconds', () => {
    const rgba = toRgba(staffPage(2400, 3400, { tilt: 2 }))
    const start = performance.now()
    const out = cleanPage(rgba, {})
    const seconds = (performance.now() - start) / 1000
    expect(Math.abs(out.angle + 2)).toBeLessThan(0.3)
    expect(seconds).toBeLessThan(3)
  }, 30000)
})
