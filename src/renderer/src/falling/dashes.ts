// The dashed edge of a faded note: Pixi has no dashed line, so the dashes are worked out here as straight segments.
// No Pixi in this file, so it is easy to test.

export type Segment = readonly [x1: number, y1: number, x2: number, y2: number]

/**
 * Dashes around the edge of a w by h box, starting at the top left corner and going clockwise.
 * `dash` is the length of a dash and `gap` the space after it. A dash that turns a corner is split in two.
 */
export function dashedRectSegments(w: number, h: number, dash: number, gap: number): Segment[] {
  const segs: Segment[] = []
  if (w <= 0 || h <= 0 || dash <= 0) return segs
  const period = dash + gap
  // The four edges as [x1, y1, x2, y2], in the order top, right, bottom, left.
  const edges: Segment[] = [
    [0, 0, w, 0],
    [w, 0, w, h],
    [w, h, 0, h],
    [0, h, 0, 0]
  ]
  let start = 0 // how far along the whole edge this edge begins
  for (const [x1, y1, x2, y2] of edges) {
    const len = Math.abs(x2 - x1) + Math.abs(y2 - y1)
    const dx = Math.sign(x2 - x1)
    const dy = Math.sign(y2 - y1)
    // The first dash that can touch this edge begins at or before `start`.
    for (let at = Math.floor(start / period) * period; at < start + len; at += period) {
      const from = Math.max(at, start) - start
      const to = Math.min(at + dash, start + len) - start
      if (to > from) segs.push([x1 + dx * from, y1 + dy * from, x1 + dx * to, y1 + dy * to])
    }
    start += len
  }
  return segs
}
