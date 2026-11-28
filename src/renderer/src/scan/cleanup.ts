// Photo clean-up for scanned pages: straighten, cut away the table, even out the light.
// Everything here is plain TypeScript on pixel arrays: no screen, no canvas, no libraries. That
// keeps it testable in Node and means nothing here can touch the sound.

/** A grey picture: one byte per pixel, 0 is black and 255 is white. */
export type Gray = { width: number; height: number; data: Uint8ClampedArray }

/** A rectangle in whole pixels. */
export type Rect = { x: number; y: number; width: number; height: number }

/** A colour picture as a canvas gives it (ImageData): four bytes per pixel, red green blue alpha. */
export interface Rgba {
  width: number
  height: number
  data: Uint8ClampedArray
}

/** The final picture is never wider than this. */
export const MAX_CLEAN_WIDTH = 2400
/** The page is studied on a copy this wide (or narrower), which keeps the work fast. */
const ANALYSIS_WIDTH = 600
/** Tilts from -10 to +10 degrees are tried. */
const MAX_TILT = 10
/** The best tilt must beat the middle tilt by this factor, or the page has no clear staff lines. */
const CONFIDENCE_RATIO = 1.5
/** Space kept around the ink when cropping, as a share of the page width. */
const CROP_MARGIN = 0.03

/** Colour to grey, with the usual weights (the eye sees green brightest). */
export function toGray(rgba: Rgba): Gray {
  const { width, height, data } = rgba
  const out = new Uint8ClampedArray(width * height)
  for (let i = 0, p = 0; i < out.length; i++, p += 4) {
    out[i] = (data[p] * 299 + data[p + 1] * 587 + data[p + 2] * 114 + 500) / 1000
  }
  return { width, height, data: out }
}

/** Makes a picture smaller (or the same size) by averaging the pixels that fall in each new pixel. */
function resize(g: Gray, width: number, height: number): Gray {
  if (width === g.width && height === g.height) return g
  const out = new Uint8ClampedArray(width * height)
  const sx = g.width / width
  const sy = g.height / height
  for (let y = 0; y < height; y++) {
    const y0 = Math.floor(y * sy)
    const y1 = Math.max(y0 + 1, Math.min(g.height, Math.ceil((y + 1) * sy)))
    for (let x = 0; x < width; x++) {
      const x0 = Math.floor(x * sx)
      const x1 = Math.max(x0 + 1, Math.min(g.width, Math.ceil((x + 1) * sx)))
      let sum = 0
      for (let yy = y0; yy < y1; yy++) {
        const row = yy * g.width
        for (let xx = x0; xx < x1; xx++) sum += g.data[row + xx]
      }
      out[y * width + x] = sum / ((y1 - y0) * (x1 - x0))
    }
  }
  return { width, height, data: out }
}

/** A copy no wider than the analysis width. Also gives back how much smaller it is. */
function smallCopy(g: Gray, maxWidth = ANALYSIS_WIDTH): { small: Gray; scale: number } {
  if (g.width <= maxWidth) return { small: g, scale: 1 }
  const width = maxWidth
  const height = Math.max(1, Math.round((g.height * width) / g.width))
  return { small: resize(g, width, height), scale: g.width / width }
}

/** Blurs with a square window of the given radius (the window shrinks at the edges). */
function boxBlur(g: Gray, radius: number): Float32Array {
  const { width: w, height: h, data } = g
  const stride = w + 1
  const sum = new Float64Array(stride * (h + 1))
  for (let y = 0; y < h; y++) {
    let row = 0
    for (let x = 0; x < w; x++) {
      row += data[y * w + x]
      sum[(y + 1) * stride + x + 1] = sum[y * stride + x + 1] + row
    }
  }
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - radius)
    const y1 = Math.min(h, y + radius + 1)
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - radius)
      const x1 = Math.min(w, x + radius + 1)
      const total =
        sum[y1 * stride + x1] -
        sum[y0 * stride + x1] -
        sum[y1 * stride + x0] +
        sum[y0 * stride + x0]
      out[y * w + x] = total / ((y1 - y0) * (x1 - x0))
    }
  }
  return out
}

/** The value below which the given share (0 to 1) of the numbers lies. */
function percentile(values: ArrayLike<number>, share: number): number {
  const sorted = Float32Array.from(values as ArrayLike<number>).sort()
  if (sorted.length === 0) return 0
  return sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))]
}

/**
 * Turns a picture by `angle` degrees about its centre. Positive turns the page clockwise on the
 * screen, so a line with slope tan(a) gets the slope tan(a + angle). The size stays the same and the
 * corners that have nothing behind them copy the nearest edge pixel.
 */
export function rotate(g: Gray, angle: number): Gray {
  if (angle === 0) return { width: g.width, height: g.height, data: g.data.slice() }
  const { width: w, height: h, data } = g
  const rad = (angle * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  const cx = (w - 1) / 2
  const cy = (h - 1) / 2
  const out = new Uint8ClampedArray(w * h)
  for (let y = 0; y < h; y++) {
    const dy = y - cy
    for (let x = 0; x < w; x++) {
      const dx = x - cx
      // Where this output pixel came from (the turn undone).
      let sx = dx * cos + dy * sin + cx
      let sy = -dx * sin + dy * cos + cy
      if (sx < 0) sx = 0
      else if (sx > w - 1) sx = w - 1
      if (sy < 0) sy = 0
      else if (sy > h - 1) sy = h - 1
      const x0 = Math.floor(sx)
      const y0 = Math.floor(sy)
      const x1 = Math.min(w - 1, x0 + 1)
      const y1 = Math.min(h - 1, y0 + 1)
      const fx = sx - x0
      const fy = sy - y0
      const top = data[y0 * w + x0] * (1 - fx) + data[y0 * w + x1] * fx
      const bottom = data[y1 * w + x0] * (1 - fx) + data[y1 * w + x1] * fx
      out[y * w + x] = top * (1 - fy) + bottom * fy
    }
  }
  return { width: w, height: h, data: out }
}

/**
 * Looks for the angle that makes the staff lines lie flat. The answer is what to hand to `rotate`.
 * Without a clear winner the page is left alone: angle 0 and `confident` false.
 */
export function findTilt(g: Gray): { angle: number; confident: boolean } {
  const { small } = smallCopy(g)
  const { width: w, height: h } = small
  // Ink weight: how much darker a pixel is than its surroundings. Thin lines show up, even light.
  const blurred = boxBlur(small, 6)
  const xs: number[] = []
  const ys: number[] = []
  const weights: number[] = []
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const weight = blurred[y * w + x] - small.data[y * w + x]
      if (weight >= 4) {
        xs.push(x - w / 2)
        ys.push(y - h / 2)
        weights.push(weight)
      }
    }
  }
  const bins = new Float64Array(w + h + 4)
  const offset = bins.length / 2
  // How spiky the row sums are at this angle (the sum of squares: the total ink is always the same).
  const score = (angle: number): number => {
    const rad = (angle * Math.PI) / 180
    const sin = Math.sin(rad)
    const cos = Math.cos(rad)
    bins.fill(0)
    for (let i = 0; i < weights.length; i++) {
      bins[Math.round(xs[i] * sin + ys[i] * cos + offset)] += weights[i]
    }
    let total = 0
    for (let i = 0; i < bins.length; i++) total += bins[i] * bins[i]
    return total
  }

  const coarse: number[] = []
  let best = 0
  let bestScore = -1
  for (let a = -MAX_TILT; a <= MAX_TILT; a++) {
    const s = score(a)
    coarse.push(s)
    if (s > bestScore) {
      bestScore = s
      best = a
    }
  }
  if (bestScore <= 0 || bestScore < CONFIDENCE_RATIO * percentile(coarse, 0.5)) {
    return { angle: 0, confident: false }
  }
  // Fine search near the best coarse angle, in steps of 0.1 degree.
  let angle = best
  for (let k = -10; k <= 10; k++) {
    const a = Math.round((best + k / 10) * 10) / 10
    if (a < -MAX_TILT || a > MAX_TILT) continue
    const s = score(a)
    if (s > bestScore) {
      bestScore = s
      angle = a
    }
  }
  return { angle, confident: true }
}

/** The longest stretch of indexes where the count is at least `limit`. Gives [first, last + 1). */
function longestRun(counts: ArrayLike<number>, limit: number): [number, number] {
  let bestStart = 0
  let bestEnd = 0
  let start = -1
  for (let i = 0; i <= counts.length; i++) {
    const on = i < counts.length && counts[i] >= limit
    if (on && start < 0) start = i
    if (!on && start >= 0) {
      if (i - start > bestEnd - bestStart) {
        bestStart = start
        bestEnd = i
      }
      start = -1
    }
  }
  return [bestStart, bestEnd]
}

/**
 * Looks at one side of the picture. Gives the grey level of the table there, or null when this side
 * does not show a table: it must be clearly darker than the paper, and the brightness must make a
 * sharp step going inwards (the median over the middle of the side, so a few dark things do not count).
 */
function tableLevelOfSide(
  small: Gray,
  side: 'left' | 'right' | 'top' | 'bottom',
  paperLevel: number
): number | null {
  const { width: w, height: h, data } = small
  const sideways = side === 'left' || side === 'right'
  const depthSize = sideways ? w : h
  const spanSize = sideways ? h : w
  const depth = Math.max(4, Math.floor(depthSize * 0.4))
  const from = Math.floor(spanSize * 0.2)
  const to = Math.max(from + 1, Math.floor(spanSize * 0.8))
  const profile = new Float32Array(depth)
  const line = new Float32Array(to - from)
  for (let d = 0; d < depth; d++) {
    for (let i = from; i < to; i++) {
      let x = i
      let y = i
      if (side === 'left') x = d
      else if (side === 'right') x = w - 1 - d
      else if (side === 'top') y = d
      else y = h - 1 - d
      line[i - from] = data[y * w + x]
    }
    profile[d] = percentile(line, 0.5)
  }
  const outer = percentile(profile.subarray(0, Math.max(1, Math.round(depthSize * 0.015))), 0.5)
  const k = Math.max(2, Math.round(depthSize * 0.05))
  let step = 0
  for (let d = 0; d + 2 * k <= depth; d++) {
    let before = 0
    let after = 0
    for (let i = 0; i < k; i++) {
      before += profile[d + i]
      after += profile[d + k + i]
    }
    step = Math.max(step, (after - before) / k)
  }
  return outer < 0.85 * paperLevel && step >= 0.1 * paperLevel ? outer : null
}

/**
 * Finds the sheet of paper (the big bright area) and then trims it to the ink plus a margin of 3% of
 * the width. A blank or already clean page gives (nearly) the whole picture.
 */
export function cropToPaper(g: Gray): Rect {
  const whole: Rect = { x: 0, y: 0, width: g.width, height: g.height }
  const { small, scale } = smallCopy(g)
  const { width: w, height: h } = small

  // 1. Is there a table? A side of the picture shows table when it is clearly darker than the paper
  // AND there is a sharp step (the paper's edge) a little way in. Smooth uneven light has no step,
  // and one dark corner (a hand shadow) cannot show on three sides, so a page with uneven light
  // and no table is never cropped by mistake. With a table, the paper is what is brighter than the
  // middle of the two levels. Sides without a table run to the picture's edge.
  const blurred = boxBlur(small, Math.max(2, Math.round(w * 0.02)))
  const paperLevel = percentile(blurred, 0.9)
  if (paperLevel <= 0) return whole
  const levels = (['left', 'right', 'top', 'bottom'] as const).map((side) =>
    tableLevelOfSide(small, side, paperLevel)
  )
  const tableSides = levels.map((level) => level !== null)
  const found = levels.filter((level): level is number => level !== null)
  const hasTable = found.length >= 3
  const tableLevel = hasTable ? percentile(found, 0.5) : paperLevel
  const threshold = hasTable ? (tableLevel + paperLevel) / 2 : -1

  // The bright area, with the holes closed: dense music blurs darker than bare paper, but it is still
  // paper. Closing = grow by a wide step, then shrink back by the same step.
  const mask: Gray = {
    width: w,
    height: h,
    data: new Uint8ClampedArray(w * h)
  }
  for (let i = 0; i < mask.data.length; i++) mask.data[i] = blurred[i] > threshold ? 255 : 0
  let paper = mask
  if (hasTable) {
    // Padded with "not paper", so the shrinking does not treat the picture's edge as paper.
    const step = Math.max(2, Math.round(w * 0.1))
    const pw = w + 2 * step
    const padded: Gray = {
      width: pw,
      height: h + 2 * step,
      data: new Uint8ClampedArray(pw * (h + 2 * step))
    }
    for (let y = 0; y < h; y++)
      padded.data.set(mask.data.subarray(y * w, (y + 1) * w), (y + step) * pw + step)
    const grown = boxBlur(padded, step)
    const grownMask: Gray = {
      ...padded,
      data: new Uint8ClampedArray(grown.length)
    }
    for (let i = 0; i < grown.length; i++) grownMask.data[i] = grown[i] > 0 ? 255 : 0
    const shrunk = boxBlur(grownMask, step)
    paper = { width: w, height: h, data: new Uint8ClampedArray(w * h) }
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++)
        paper.data[y * w + x] = shrunk[(y + step) * pw + x + step] >= 254.9 ? 255 : 0
    }
  }
  const colCounts = new Float64Array(w)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (paper.data[y * w + x]) colCounts[x]++
  let colMax = 0
  for (const c of colCounts) colMax = Math.max(colMax, c)
  if (colMax === 0) return whole
  let [px0, px1] = longestRun(colCounts, colMax * 0.5)
  const rowCounts = new Float64Array(h)
  let rowMax = 0
  for (let y = 0; y < h; y++) {
    let c = 0
    for (let x = px0; x < px1; x++) if (paper.data[y * w + x]) c++
    rowCounts[y] = c
    rowMax = Math.max(rowMax, c)
  }
  if (rowMax === 0) return whole
  let [py0, py1] = longestRun(rowCounts, rowMax * 0.5)
  // A side with no table: the paper goes right to the edge of the picture.
  const [tableLeft, tableRight, tableTop, tableBottom] = tableSides
  if (!hasTable || !tableLeft) px0 = 0
  if (!hasTable || !tableRight) px1 = w
  if (!hasTable || !tableTop) py0 = 0
  if (!hasTable || !tableBottom) py1 = h

  // 2. Ink: clearly darker than the light around it. Only inside the paper (not on the table), and
  // not on the very edge of the paper where the table's shadow looks like ink.
  const inside = hasTable ? boxBlur(paper, Math.max(1, Math.round(w * 0.005))) : null
  const edge = Math.round(w * 0.03)
  const nearTableEdge = (x: number, y: number): boolean =>
    (tableLeft && x < px0 + edge) ||
    (tableRight && x >= px1 - edge) ||
    (tableTop && y < py0 + edge) ||
    (tableBottom && y >= py1 - edge)
  const background = boxBlur(small, Math.max(2, Math.round(w * 0.08)))
  const inkCols = new Float64Array(w)
  const inkRows = new Float64Array(h)
  for (let y = py0; y < py1; y++) {
    for (let x = px0; x < px1; x++) {
      if (inside && inside[y * w + x] < 254.9 && nearTableEdge(x, y)) continue
      if (small.data[y * w + x] < 0.7 * background[y * w + x]) {
        inkCols[x]++
        inkRows[y]++
      }
    }
  }
  const [ix0, ix1] = longestSpan(inkCols, px0, px1)
  const [iy0, iy1] = longestSpan(inkRows, py0, py1)

  // 3. Back to the real size, with the margin, but never outside the paper.
  const toFull = (v: number, max: number): number =>
    Math.max(0, Math.min(max, Math.round(v * scale)))
  const paperX0 = toFull(px0, g.width)
  const paperX1 = toFull(px1, g.width)
  const paperY0 = toFull(py0, g.height)
  const paperY1 = toFull(py1, g.height)
  const margin = Math.round(g.width * CROP_MARGIN)
  const x0 = Math.max(paperX0, toFull(ix0, g.width) - margin)
  const x1 = Math.min(paperX1, toFull(ix1, g.width) + margin)
  const y0 = Math.max(paperY0, toFull(iy0, g.height) - margin)
  const y1 = Math.min(paperY1, toFull(iy1, g.height) + margin)
  if (x1 <= x0 || y1 <= y0) return whole
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}

/** First and last (+1) index in [from, to) with at least 2 ink pixels. No ink gives the whole range. */
function longestSpan(counts: ArrayLike<number>, from: number, to: number): [number, number] {
  let first = -1
  let last = -1
  for (let i = from; i < to; i++) {
    if (counts[i] >= 2) {
      if (first < 0) first = i
      last = i
    }
  }
  return first < 0 ? [from, to] : [first, last + 1]
}

/**
 * Evens out the light (divides by a very blurry copy) and then stretches the levels, so the paper
 * is near white and the ink near black.
 */
export function flattenAndStretch(g: Gray): Gray {
  const { width: w, height: h, data } = g
  // The light is worked out on a tiny copy and then spread smoothly over the real size.
  const factor = Math.max(1, Math.floor(w / 150))
  const tinyW = Math.max(1, Math.ceil(w / factor))
  const tinyH = Math.max(1, Math.ceil(h / factor))
  const tiny = resize(g, tinyW, tinyH)
  const light = boxBlur(tiny, Math.max(2, Math.round(tinyW * 0.08)))

  const ratio = new Float32Array(w * h)
  const histogram = new Uint32Array(1024)
  for (let y = 0; y < h; y++) {
    const ty = Math.min(tinyH - 1, Math.max(0, (y + 0.5) / factor - 0.5))
    const y0 = Math.floor(ty)
    const y1 = Math.min(tinyH - 1, y0 + 1)
    const fy = ty - y0
    for (let x = 0; x < w; x++) {
      const tx = Math.min(tinyW - 1, Math.max(0, (x + 0.5) / factor - 0.5))
      const x0 = Math.floor(tx)
      const x1 = Math.min(tinyW - 1, x0 + 1)
      const fx = tx - x0
      const top = light[y0 * tinyW + x0] * (1 - fx) + light[y0 * tinyW + x1] * fx
      const bottom = light[y1 * tinyW + x0] * (1 - fx) + light[y1 * tinyW + x1] * fx
      const bg = Math.max(1, top * (1 - fy) + bottom * fy)
      const r = data[y * w + x] / bg
      ratio[y * w + x] = r
      histogram[Math.min(1023, Math.floor(r * 256))]++
    }
  }
  const total = w * h
  const at = (share: number): number => {
    let seen = 0
    for (let i = 0; i < histogram.length; i++) {
      seen += histogram[i]
      if (seen > share * total) return (i + 0.5) / 256
    }
    return 4
  }
  // Paper is most of the page, so the middle value is paper. A little under it counts as white.
  const white = Math.max(0.001, 0.8 * at(0.5))
  const black = Math.min(at(0.01), 0.6 * white)
  const out = new Uint8ClampedArray(w * h)
  const span = white - black
  for (let i = 0; i < out.length; i++) out[i] = ((ratio[i] - black) / span) * 255
  return { width: w, height: h, data: out }
}

export interface CleanResult {
  gray: Gray
  /** The turn that was used (degrees, positive is clockwise). */
  angle: number
  /** False when no staff lines were found, so the page was not straightened. */
  confident: boolean
  /** The part of the (straightened) picture that was kept. */
  crop: Rect
}

/**
 * The whole clean-up in order: grey, straighten, crop, contrast. `tiltOverride` is the angle Bar
 * chose: it is used instead of looking for one, and counts as confident. It is kept to a real number
 * between -10 and +10 degrees (anything that is not a number becomes 0).
 */
export function cleanPage(rgba: Rgba, options: { tiltOverride?: number } = {}): CleanResult {
  let gray = toGray(rgba)
  if (gray.width > MAX_CLEAN_WIDTH) {
    gray = resize(
      gray,
      MAX_CLEAN_WIDTH,
      Math.max(1, Math.round((gray.height * MAX_CLEAN_WIDTH) / gray.width))
    )
  }
  let angle: number
  let confident: boolean
  if (options.tiltOverride !== undefined) {
    // Whatever comes in, the turn stays a real number between -10 and +10 degrees.
    const given = Number.isFinite(options.tiltOverride) ? options.tiltOverride : 0
    angle = Math.max(-MAX_TILT, Math.min(MAX_TILT, given))
    confident = true
  } else {
    ;({ angle, confident } = findTilt(gray))
  }
  const straight = angle === 0 ? gray : rotate(gray, angle)
  const crop = cropToPaper(straight)
  const cropped = new Uint8ClampedArray(crop.width * crop.height)
  for (let y = 0; y < crop.height; y++) {
    const from = (crop.y + y) * straight.width + crop.x
    cropped.set(straight.data.subarray(from, from + crop.width), y * crop.width)
  }
  return {
    gray: flattenAndStretch({
      width: crop.width,
      height: crop.height,
      data: cropped
    }),
    angle,
    confident,
    crop
  }
}
