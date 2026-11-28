// Splits a cleaned page into lines of music ("systems": for piano, the two staves joined by the
// brace). Everything here is plain TypeScript on pixel arrays: no screen, no canvas, no libraries.
// The steps: black and white (adaptive), find the ruled staff lines, group them into staves of five,
// group staves into systems, cut one box per system.
import type { Gray, Rect } from './cleanup'

/** A black and white picture: one byte per pixel, 1 is ink and 0 is paper. */
export type Binary = { width: number; height: number; data: Uint8Array }

/** One ruled line found on the page. `y` is the row at the middle of the page (the page may tilt). */
export interface StaffLine {
  y: number
  /** First and last (+1) column of the ruled line. */
  left: number
  right: number
}

/** Five ruled lines (or four, see `partial`) and the space they take. */
export interface Stave {
  top: number
  bottom: number
  lines: StaffLine[]
  left: number
  right: number
  /** Only four lines were found, so the top and bottom are a guess (half a spacing further out). */
  partial: boolean
}

export interface StaffLines {
  lines: StaffLine[]
  /** The distance between two lines of a stave. 0 when nothing was found. */
  spacing: number
  /** The slope of the lines, in degrees (positive is down to the right). */
  tilt: number
  /** The picture with the tilt taken out: rows of the lines are flat. Row numbers match `lines`. */
  sheared: Binary
}

/** Pixels count as ink when this much (or 12% of the local brightness) darker than their surroundings. */
const MIN_CONTRAST = 16
const CONTRAST_SHARE = 0.12
/** ... and also at least this many times the grain of the picture (see `grain`). */
const NOISE_FACTOR = 3
/** The window for the local brightness is this share of the page width (each side). */
const WINDOW_SHARE = 1 / 40
/** Tilts up to this many degrees either way are tried. */
const MAX_TILT = 2
/** At most this many ink pixels are used to look for the tilt. */
const TILT_SAMPLES = 300000
/** A tilt must make the row sums this much spikier than no tilt, or the page is taken as flat. */
const TILT_GAIN = 1.03
/** A ruled line is a run of ink at least this share of the page wide (then a smaller share). */
const RUN_SHARES = [0.15, 0.06]
/** Finding the lines looks at a copy where each pixel is averaged with this many on each side. */
const LINE_SMOOTH = 2
const MIN_RUN = 8
/** Up to this many paper pixels inside a ruled line (a break, a speck of dirt) are bridged. */
const RUN_GAP = 3
/** Ruled lines are thinner than this share of the page width (with a least of 4 px). */
const THICK_SHARE = 0.006
const MIN_THICK = 4
/** Gaps between lines smaller than this are not staff spacings. */
const MIN_SPACING = 3
/** Two staves are one system only when they are closer than this many staff heights. */
const MAX_JOIN_GAP = 3
/** The first and last box grow over ink until there is a gap this many staff spacings tall. */
const ATTACH = 3
/** Marks closer than this many staff spacings are one group when cutting between systems. */
const MERGE = 0.6
/** Padding above and below a system, as a share of the staff height. */
const PAD_SHARE = 0.12
/** Ink columns and rows are only trusted when this many pixels are dark (and 3 in a row are). */
const MIN_INK_COLUMN = 4

const emptyBinary = (width: number, height: number): Binary => ({
  width,
  height,
  data: new Uint8Array(Math.max(0, width * height))
})

/**
 * How strong the grain (noise) of the picture is: the typical size of the step between two pixels
 * that sit side by side. The median shrugs off the edges of lines and notes, which are few.
 */
function grain(g: Gray): number {
  const { width: w, height: h, data } = g
  const counts = new Uint32Array(256)
  let total = 0
  for (let y = 0; y < h; y++) {
    for (let x = 1; x < w; x++) {
      counts[Math.abs(data[y * w + x] - data[y * w + x - 1])]++
      total++
    }
  }
  let seen = 0
  for (let d = 0; d < 256; d++) {
    seen += counts[d]
    // For a bell curve of sigma the median step between two pixels is 0.954 sigma.
    if (seen * 2 >= total) return (d + 0.5) / 0.954
  }
  return 0
}

/**
 * Black and white with a local threshold: a pixel is ink when it is clearly darker than the average
 * of the pixels around it. Uneven light, shadows and faint pencil lines all work, which a single
 * grey level for the whole page cannot do. With `smooth` above 0 each pixel is first averaged with
 * that many neighbours to its left and right: grain fades while level lines stay (thin upright marks
 * fade too), which is what finding staff lines needs.
 */
export function binarize(g: Gray, smooth = 0): Binary {
  const { width: w, height: h, data } = g
  const out = emptyBinary(w, h)
  if (w === 0 || h === 0) return out
  const stride = w + 1
  const sum = new Float64Array(stride * (h + 1))
  for (let y = 0; y < h; y++) {
    let row = 0
    for (let x = 0; x < w; x++) {
      row += data[y * w + x]
      sum[(y + 1) * stride + x + 1] = sum[y * stride + x + 1] + row
    }
  }
  const radius = Math.max(6, Math.round(w * WINDOW_SHARE))
  const least = Math.max(MIN_CONTRAST, (NOISE_FACTOR * grain(g)) / Math.sqrt(2 * smooth + 1))
  const level = new Float32Array(w)
  for (let y = 0; y < h; y++) {
    // The (smoothed) brightness along this row.
    if (smooth > 0) {
      for (let x = 0; x < w; x++) {
        const a = Math.max(0, x - smooth)
        const b = Math.min(w, x + smooth + 1)
        level[x] =
          (sum[(y + 1) * stride + b] -
            sum[y * stride + b] -
            sum[(y + 1) * stride + a] +
            sum[y * stride + a]) /
          (b - a)
      }
    } else {
      for (let x = 0; x < w; x++) level[x] = data[y * w + x]
    }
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
      const mean = total / ((y1 - y0) * (x1 - x0))
      if (mean - level[x] >= Math.max(least, CONTRAST_SHARE * mean)) out.data[y * w + x] = 1
    }
  }
  return out
}

/**
 * The slope of the staff lines in degrees: the angle that makes the row sums of the ink spikiest.
 * Sums of squares, because the total ink is the same at every angle. 0 when no angle is clearly better.
 */
function estimateTilt(bin: Binary): number {
  const { width: w, height: h, data } = bin
  let count = 0
  for (let i = 0; i < data.length; i++) count += data[i]
  if (count === 0) return 0
  const step = Math.max(1, Math.ceil(count / TILT_SAMPLES))
  const xs = new Float32Array(Math.ceil(count / step))
  const ys = new Float32Array(xs.length)
  let n = 0
  let seen = 0
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!data[y * w + x]) continue
      if (seen++ % step === 0) {
        xs[n] = x - w / 2
        ys[n] = y
        n++
      }
    }
  }
  const reach = Math.ceil(w * Math.tan((MAX_TILT * Math.PI) / 180)) + 4
  const bins = new Float64Array(h + 2 * reach + 4)
  const score = (angle: number): number => {
    const t = Math.tan((angle * Math.PI) / 180)
    bins.fill(0)
    for (let i = 0; i < n; i++) bins[Math.round(ys[i] - xs[i] * t) + reach]++
    let total = 0
    for (let i = 0; i < bins.length; i++) total += bins[i] * bins[i]
    return total
  }
  const flat = score(0)
  let best = 0
  let bestScore = flat
  for (let a = -MAX_TILT; a <= MAX_TILT + 1e-9; a += 0.25) {
    const s = score(a)
    if (s > bestScore) {
      bestScore = s
      best = a
    }
  }
  let angle = best
  for (let k = -5; k <= 5; k++) {
    const a = best + k * 0.05
    if (Math.abs(a) > MAX_TILT) continue
    const s = score(a)
    if (s > bestScore) {
      bestScore = s
      angle = a
    }
  }
  return bestScore > TILT_GAIN * flat ? angle : 0
}

/** The picture with each column moved up or down so that lines of this slope lie flat. */
function shear(bin: Binary, tilt: number): Binary {
  if (tilt === 0) return bin
  const { width: w, height: h, data } = bin
  const t = Math.tan((tilt * Math.PI) / 180)
  const out = emptyBinary(w, h)
  const offsets = new Int32Array(w)
  for (let x = 0; x < w; x++) offsets[x] = Math.round((x - w / 2) * t)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const from = y + offsets[x]
      if (from >= 0 && from < h) out.data[y * w + x] = data[from * w + x]
    }
  }
  return out
}

/** The rows that hold long runs of ink, as thin horizontal bands: [{y, left, right}]. */
function rowBands(bin: Binary, minRun: number): StaffLine[] {
  const { width: w, height: h, data } = bin
  const score = new Float64Array(h)
  const lefts = new Int32Array(h).fill(w)
  const rights = new Int32Array(h)
  for (let y = 0; y < h; y++) {
    const base = y * w
    let start = -1
    let last = -1
    const close = (): void => {
      if (start >= 0 && last - start + 1 >= minRun) {
        score[y] += last - start + 1
        lefts[y] = Math.min(lefts[y], start)
        rights[y] = Math.max(rights[y], last + 1)
      }
      start = -1
    }
    for (let x = 0; x < w; x++) {
      if (data[base + x]) {
        if (start < 0) start = x
        last = x
      } else if (start >= 0 && x - last > RUN_GAP) {
        close()
      }
    }
    close()
  }
  const maxThick = Math.max(MIN_THICK, Math.round(w * THICK_SHARE))
  const bands: StaffLine[] = []
  let first = -1
  let last = -1
  const finish = (): void => {
    if (first < 0) return
    if (last - first + 1 <= maxThick) {
      let weight = 0
      let moment = 0
      let left = w
      let right = 0
      for (let y = first; y <= last; y++) {
        weight += score[y]
        moment += score[y] * y
        if (score[y] > 0) {
          left = Math.min(left, lefts[y])
          right = Math.max(right, rights[y])
        }
      }
      bands.push({ y: moment / weight, left, right })
    }
    first = -1
  }
  for (let y = 0; y < h; y++) {
    if (score[y] <= 0) continue
    // One empty row inside a band is bridged; two empty rows end it.
    if (first >= 0 && y - last > 2) finish()
    if (first < 0) first = y
    last = y
  }
  finish()
  return bands
}

/**
 * The staff spacing: the gap between neighbouring lines that is found most often (every stave has
 * four of them, while text lines and stave-to-stave gaps are all different). 0 for nothing.
 */
function estimateSpacing(ys: number[]): number {
  const gaps: number[] = []
  for (let i = 0; i + 1 < ys.length; i++) {
    if (ys[i + 1] - ys[i] >= MIN_SPACING) gaps.push(ys[i + 1] - ys[i])
  }
  let best = 0
  let bestSupport = 0
  for (const g of gaps) {
    const tol = Math.max(1.2, 0.12 * g)
    const near = gaps.filter((o) => Math.abs(o - g) <= tol)
    if (near.length > bestSupport || (near.length === bestSupport && g < best)) {
      bestSupport = near.length
      best = near.reduce((a, b) => a + b, 0) / near.length
    }
  }
  return best
}

/** Finds the ruled lines on a black and white page, whatever the tilt (up to 2 degrees). */
export function findStaffLines(bin: Binary, forLines: Binary = bin): StaffLines {
  const tilt = estimateTilt(forLines)
  const sheared = shear(bin, tilt)
  const levelled = forLines === bin ? sheared : shear(forLines, tilt)
  let found: StaffLines = { lines: [], spacing: 0, tilt, sheared }
  for (const share of RUN_SHARES) {
    const lines = rowBands(levelled, Math.max(MIN_RUN, Math.round(bin.width * share)))
    const spacing = estimateSpacing(lines.map((l) => l.y))
    found = { lines, spacing, tilt, sheared }
    if (spacing > 0 && groupStaves(lines, spacing).length > 0) return found
  }
  return found
}

/**
 * Groups ruled lines into staves of five, one line at a time from the top. A line can be missing
 * inside the stave. Four lines in a row also count, as a partial stave. Other lines are dropped.
 */
export function groupStaves(lines: StaffLine[], spacing: number): Stave[] {
  const sorted = [...lines].sort((a, b) => a.y - b.y)
  const tol = Math.max(1.5, 0.15 * spacing)
  const used = new Set<number>()
  // The lines of one stave start and end at the same place (give or take a few spacings), which
  // keeps rows of text from being taken for part of a stave.
  const reach = 3 * spacing
  const near = (from: number, target: number, first: StaffLine): number => {
    let best = -1
    for (let j = from + 1; j < sorted.length; j++) {
      if (sorted[j].y > target + tol) break
      if (used.has(j) || Math.abs(sorted[j].y - target) > tol) continue
      if (Math.abs(sorted[j].left - first.left) > reach) continue
      if (Math.abs(sorted[j].right - first.right) > reach) continue
      if (best < 0 || Math.abs(sorted[j].y - target) < Math.abs(sorted[best].y - target)) best = j
    }
    return best
  }
  const staves: Stave[] = []
  for (let i = 0; i < sorted.length; i++) {
    if (used.has(i) || spacing <= 0) continue
    const picked = [i]
    let at = i
    let position = 0
    let missed = false
    while (position < 4) {
      const next = near(at, sorted[at].y + spacing, sorted[i])
      if (next >= 0) {
        picked.push(next)
        at = next
        position += 1
        continue
      }
      const skip = !missed && position <= 2 ? near(at, sorted[at].y + 2 * spacing, sorted[i]) : -1
      if (skip < 0) break
      picked.push(skip)
      at = skip
      position += 2
      missed = true
    }
    const full = position === 4
    const partial = !full && position === 3 && !missed
    if (!full && !partial) continue
    const found = picked.map((j) => sorted[j])
    picked.forEach((j) => used.add(j))
    const half = partial ? spacing / 2 : 0
    staves.push({
      top: found[0].y - half,
      bottom: found[found.length - 1].y + half,
      lines: found,
      left: Math.min(...found.map((l) => l.left)),
      right: Math.max(...found.map((l) => l.right)),
      partial
    })
  }
  return staves.sort((a, b) => a.top - b.top)
}

/** How many rows of [y0, y1) have two ink pixels side by side in the columns [x0, x1). */
function rowsWithInk(bin: Binary, x0: number, x1: number, y0: number, y1: number): number {
  const { width: w, data } = bin
  let rows = 0
  for (let y = y0; y < y1; y++) {
    for (let x = x0 + 1; x < x1; x++) {
      if (data[y * w + x] && data[y * w + x - 1]) {
        rows++
        break
      }
    }
  }
  return rows
}

/**
 * Does something join these two staves at the left? Either a bar that runs the whole way between
 * them, or a continuous brace in the band to the left of the lines.
 */
function joinedAtLeft(bin: Binary, upper: Stave, lower: Stave, spacing: number): boolean {
  const { width: w, height: h, data } = bin
  const y0 = Math.max(0, Math.ceil(upper.bottom + 0.6 * spacing))
  const y1 = Math.min(h, Math.floor(lower.top - 0.6 * spacing))
  const rows = y1 - y0
  if (rows < 2) return true
  const left = Math.min(upper.left, lower.left)
  const barFrom = Math.max(0, left - 3)
  const barTo = Math.min(w, left + Math.ceil(0.4 * spacing) + 3)
  for (let x = barFrom; x < barTo; x++) {
    let ink = 0
    for (let y = y0; y < y1; y++) ink += data[y * w + x]
    if (ink >= 0.65 * rows) return true
  }
  const braceFrom = Math.max(0, left - Math.ceil(4 * spacing))
  const braceTo = Math.max(braceFrom, left - Math.ceil(0.3 * spacing))
  return braceTo > braceFrom && rowsWithInk(bin, braceFrom, braceTo, y0, y1) >= 0.8 * rows
}

/**
 * Groups neighbouring staves into systems. Two staves are one system when they are close (under
 * three staff heights) and something joins them at the left (a bar or a brace). `clean` is false when
 * that evidence disagrees with the gaps (the gaps fall into a small and a big group, and the groups
 * do not match the joins), so the caller can tell Bar the result is a guess.
 */
export function groupSystems(
  bin: Binary,
  staves: Stave[],
  spacing: number
): { systems: Stave[][]; clean: boolean } {
  if (staves.length === 0) return { systems: [], clean: true }
  const heights = staves.map((s) => s.bottom - s.top).sort((a, b) => a - b)
  const staffHeight = heights[Math.floor(heights.length / 2)]
  const gaps = staves.slice(1).map((s, i) => s.top - staves[i].bottom)

  // Is each gap in the small group or the big group? Cut at the biggest jump between sorted gaps.
  let smallest: boolean[] | null = null
  if (gaps.length >= 2) {
    const sorted = [...gaps].sort((a, b) => a - b)
    let jump = 1
    let cut = -1
    for (let i = 0; i + 1 < sorted.length; i++) {
      const ratio = sorted[i + 1] / Math.max(1, sorted[i])
      if (ratio > jump) {
        jump = ratio
        cut = i
      }
    }
    if (cut >= 0 && jump >= 1.3) smallest = gaps.map((g) => g <= sorted[cut])
  }

  const systems: Stave[][] = [[staves[0]]]
  let clean = true
  for (let i = 1; i < staves.length; i++) {
    const close = gaps[i - 1] <= MAX_JOIN_GAP * staffHeight
    const evidence = joinedAtLeft(bin, staves[i - 1], staves[i], spacing)
    const join = close && evidence
    if (smallest && smallest[i - 1] !== evidence) clean = false
    if (evidence && !close) clean = false
    if (join) systems[systems.length - 1].push(staves[i])
    else systems.push([staves[i]])
  }
  return { systems, clean }
}

/** The first and the last (+1) of the indexes where `on` holds for three in a row. */
function threeInARow(
  on: (i: number) => boolean,
  from: number,
  to: number
): [number, number] | null {
  let first = -1
  let last = -1
  for (let i = from; i + 2 < to; i++) {
    if (on(i) && on(i + 1) && on(i + 2)) {
      if (first < 0) first = i
      last = i + 2
    }
  }
  return first < 0 ? null : [first, last + 1]
}

/**
 * One box per system, and the boxes never overlap. Between two systems the cut goes through the
 * middle of the widest stretch of empty rows (so words under one system and chords over the next
 * both stay with their own system, even on a tilted page). Above the first and below the last the
 * box grows over everything that is less than a staff spacing from other ink, so a high or low note
 * with ledger lines is kept, and gets at least four staff spacings of room (clipped to the page).
 * Every box has at least 12% of the staff height as padding. `drift` is the room a tilted page needs
 * on top of that: the lines of a page that slopes lie that much higher or lower at the far side.
 * Sideways the box is the full width trimmed to the ink. `extents` are the top and bottom staff lines
 * of each system, top to bottom.
 */
export function cutRects(
  bin: Binary,
  extents: { top: number; bottom: number }[],
  staffHeight: number,
  drift = 0
): Rect[] {
  const { width: w, height: h, data } = bin
  // A row has ink when two pixels side by side are dark (a lone speck is not a mark).
  const inked = new Uint8Array(h)
  for (let y = 0; y < h; y++) {
    for (let x = 1; x < w; x++) {
      if (data[y * w + x] && data[y * w + x - 1]) {
        inked[y] = 1
        break
      }
    }
  }
  const spacing = staffHeight / 4
  const clear = Math.max(2, Math.ceil(ATTACH * spacing))
  const pad = Math.ceil(PAD_SHARE * staffHeight + drift)
  const room = Math.ceil(4 * spacing + drift)
  const rects: Rect[] = []
  let previousEnd = 0
  extents.forEach((ext, i) => {
    const top = Math.round(ext.top)
    const bottom = Math.round(ext.bottom)
    let upper: number
    if (i > 0) {
      upper = cutBetween(inked, Math.round(extents[i - 1].bottom), top, spacing)
    } else {
      // Walk up while ink keeps turning up less than a spacing away.
      upper = top
      for (let y = top - 1; y >= 0 && upper - y <= clear; y--) if (inked[y]) upper = y
      upper = Math.min(upper - Math.ceil(drift) - 1, top - room)
    }
    let lower: number
    if (i < extents.length - 1) {
      lower = cutBetween(inked, bottom, Math.round(extents[i + 1].top), spacing)
    } else {
      lower = bottom + 1
      for (let y = bottom + 1; y < h && y - lower < clear; y++) if (inked[y]) lower = y + 1
      lower = Math.max(lower + Math.ceil(drift) + 1, bottom + room)
    }
    const y0 = Math.max(previousEnd, 0, Math.min(upper, top - pad))
    const y1 = Math.min(h, Math.max(lower, bottom + pad))
    if (y1 <= y0) return
    previousEnd = y1
    const columns = new Int32Array(w)
    for (let y = y0; y < y1; y++) for (let x = 0; x < w; x++) columns[x] += data[y * w + x]
    const span = threeInARow((x) => columns[x] >= MIN_INK_COLUMN, 0, w)
    const [x0, x1] = span ?? [0, w]
    rects.push({ x: x0, y: y0, width: x1 - x0, height: y1 - y0 })
  })
  return rects
}

/**
 * Where to cut between two systems, from the lower staff line of the upper one (`from`) to the top
 * staff line of the lower one (`to`). The ink in between is split into groups (marks closer than
 * 0.6 of a spacing stay together, so two verses of words are one group). The cut is the middle of
 * the widest empty stretch between two neighbouring groups; on a tie, the one nearest the lower
 * system. Marks over a system (8va, tempo) sit close to it, so they stay with it.
 */
function cutBetween(inked: Uint8Array, from: number, to: number, spacing: number): number {
  const merge = Math.max(2, Math.ceil(MERGE * spacing))
  const groups: [number, number][] = [] // first and last row of each group
  for (let y = from; y <= to; y++) {
    if (!inked[y] && y !== from && y !== to) continue
    const last = groups[groups.length - 1]
    if (last && y - last[1] <= merge) last[1] = y
    else groups.push([y, y])
  }
  if (groups.length < 2) return Math.round((from + to) / 2)
  let best = { start: 0, end: 0, size: -1 }
  groups.slice(1).forEach((g, i) => {
    const start = groups[i][1] + 1
    // `>=` so that on a tie the later gap, the one nearest the lower system, wins.
    if (g[0] - start >= best.size) best = { start, end: g[0], size: g[0] - start }
  })
  return Math.floor((best.start + best.end) / 2)
}

/**
 * Finds every line of music on a page. `staves` is how many staves were found, `confident` is false
 * when something looks off (no staves, a stave with a guessed line, systems of different sizes, or
 * brace evidence that disagrees with the gaps), so the screen can ask Bar to check.
 */
export function findLines(g: Gray): { lines: Rect[]; staves: number; confident: boolean } {
  const none = { lines: [], staves: 0, confident: false }
  if (g.width < MIN_RUN || g.height < MIN_RUN) return none
  const found = findStaffLines(binarize(g), binarize(g, LINE_SMOOTH))
  if (found.spacing <= 0) return none
  const staves = groupStaves(found.lines, found.spacing)
  if (staves.length === 0) return none
  const { systems, clean } = groupSystems(found.sheared, staves, found.spacing)
  const heights = staves.map((s) => s.bottom - s.top).sort((a, b) => a - b)
  const staffHeight = heights[Math.floor(heights.length / 2)]
  const drift = (Math.abs(Math.tan((found.tilt * Math.PI) / 180)) * g.width) / 2
  const extents = systems.map((system) => ({
    top: system[0].top,
    bottom: system[system.length - 1].bottom
  }))
  const lines = cutRects(found.sheared, extents, staffHeight, drift)
  const sameSize = systems.every((s) => s.length === systems[0].length)
  const guessed = staves.some((s) => s.partial)
  return { lines, staves: staves.length, confident: clean && sameSize && !guessed }
}
