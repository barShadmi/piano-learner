/// <reference types="vite/client" />
// The screen side of splitting a page into lines: cutting a box out of the page picture, moving the
// edges of the boxes, and finding the lines on a worker. The finding itself is in lines.ts.
import { MAX_LINES_PER_PAGE } from '../../../shared/scans'
import type { Gray, Rect } from './cleanup'
import { encodePng } from './cleanPages'
import { findLines } from './lines'
import type { FindReplyMessage, FindRequest } from './linesWorker'

/** One press of an edge button moves the edge this many picture pixels. */
export const EDGE_STEP = 8
/** A line box is never thinner than this many picture pixels. */
export const MIN_LINE_HEIGHT = 16

export const LINES_NOT_FOUND = 'The lines on this page could not be found.'

export type FoundLines = ReturnType<typeof findLines>

/** The part of a grey picture inside the rectangle (kept inside the picture). */
export function cropGray(gray: Gray, rect: Rect): Gray {
  const x0 = Math.max(0, Math.min(gray.width, rect.x))
  const y0 = Math.max(0, Math.min(gray.height, rect.y))
  const x1 = Math.max(x0, Math.min(gray.width, rect.x + rect.width))
  const y1 = Math.max(y0, Math.min(gray.height, rect.y + rect.height))
  const width = x1 - x0
  const height = y1 - y0
  const data = new Uint8ClampedArray(width * height)
  for (let y = 0; y < height; y++) {
    const from = (y0 + y) * gray.width + x0
    data.set(gray.data.subarray(from, from + width), y * width)
  }
  return { width, height, data }
}

/** The part of the picture inside the box, as PNG bytes. */
export async function cutToPng(gray: Gray, rect: Rect): Promise<Uint8Array> {
  return encodePng(cropGray(gray, rect))
}

/**
 * What a move of an edge gave: the new boxes (and whether the edge was shared with the neighbouring box, so
 * both boxes moved), or no boxes when nothing could move. `tooSmall` is then the index of the line that
 * would have become too small, or null when the picture edge or the neighbour is simply in the way.
 */
export type EdgeMove = { boxes: Rect[]; shared: boolean; tooSmall?: undefined } | { boxes: null; shared: false; tooSmall: number | null }

/**
 * Moves the top or bottom edge of one box by one step (`direction` is -1 for up and 1 for down), as far as
 * allowed. An edge that touches the neighbouring box is shared: both boxes move with it. Otherwise the edge stops
 * at the neighbour so boxes never overlap. Not past the picture, and every box stays MIN_LINE_HEIGHT tall.
 */
export function moveEdge(
  boxes: Rect[],
  index: number,
  edge: 'top' | 'bottom',
  direction: -1 | 1,
  pictureHeight: number
): EdgeMove {
  const stuck = (tooSmall: number | null): EdgeMove => ({ boxes: null, shared: false, tooSmall })
  const box = boxes[index]
  if (!box) return stuck(null)
  // The line above and the line below the edge being moved (the box itself on one side).
  const neighbour = edge === 'top' ? index - 1 : index + 1
  const other = boxes[neighbour]
  const at = edge === 'top' ? box.y : box.y + box.height
  const shared = other !== undefined && (edge === 'top' ? other.y + other.height === at : other.y === at)
  const upperIndex = edge === 'top' ? neighbour : index
  const lowerIndex = edge === 'top' ? index : neighbour
  if (shared) {
    const upper = boxes[upperIndex]
    const lower = boxes[lowerIndex]
    const least = upper.y + MIN_LINE_HEIGHT
    const most = lower.y + lower.height - MIN_LINE_HEIGHT
    const to = Math.max(least, Math.min(most, at + direction * EDGE_STEP))
    if (to === at) return stuck(direction === 1 ? lowerIndex : upperIndex)
    const next = boxes.map((b, i) => {
      if (i === upperIndex) return { ...b, height: to - b.y }
      if (i === lowerIndex) return { ...b, y: to, height: b.y + b.height - to }
      return b
    })
    return { boxes: next, shared: true }
  }
  const floor = index > 0 ? boxes[index - 1].y + boxes[index - 1].height : 0
  const ceiling = index < boxes.length - 1 ? boxes[index + 1].y : pictureHeight
  let top = box.y
  let bottom = box.y + box.height
  if (edge === 'top') top = Math.max(floor, Math.min(bottom - MIN_LINE_HEIGHT, top + direction * EDGE_STEP))
  else bottom = Math.min(ceiling, Math.max(top + MIN_LINE_HEIGHT, bottom + direction * EDGE_STEP))
  if (top === box.y && bottom === box.y + box.height) {
    const shrinking = edge === 'top' ? direction === 1 : direction === -1
    return stuck(shrinking ? index : null)
  }
  return { boxes: boxes.map((b, i) => (i === index ? { ...b, y: top, height: bottom - top } : b)), shared: false }
}

export function removeBox(boxes: Rect[], index: number): Rect[] {
  return boxes.filter((_, i) => i !== index)
}

/**
 * Adds a full-width box in the biggest empty stretch from top to bottom (a sixth of the page tall, or the
 * whole stretch when that is smaller). Gives the new boxes in order, or null at the maximum or with no room.
 */
export function addBox(boxes: Rect[], pictureWidth: number, pictureHeight: number): Rect[] | null {
  if (boxes.length >= MAX_LINES_PER_PAGE) return null
  let best = { start: 0, size: 0 }
  let at = 0
  for (const b of boxes) {
    if (b.y - at > best.size) best = { start: at, size: b.y - at }
    at = b.y + b.height
  }
  if (pictureHeight - at > best.size) best = { start: at, size: pictureHeight - at }
  if (best.size < MIN_LINE_HEIGHT) return null
  const height = Math.max(MIN_LINE_HEIGHT, Math.min(best.size, Math.round(pictureHeight / 6)))
  const y = best.start + Math.floor((best.size - height) / 2)
  const added: Rect = { x: 0, y, width: pictureWidth, height }
  return [...boxes, added].sort((a, b) => a.y - b.y)
}

/** True when every box lies inside the picture, and the boxes follow one another without overlapping. */
export function boxesFit(boxes: Rect[], width: number, height: number): boolean {
  let end = 0
  for (const b of boxes) {
    if (b.x < 0 || b.width < 1 || b.x + b.width > width) return false
    if (b.y < end || b.height < 1 || b.y + b.height > height) return false
    end = b.y + b.height
  }
  return true
}

/** Allowed average difference per pixel between a saved line picture and a fresh cut (PNG decoding may shift a grey by one). */
const SAME_GRAIN = 2

/**
 * Is the saved line picture what this box cuts out of the page picture now? When Bar switches between
 * the original and the cleaned page the picture changes, and the answer is false.
 */
export function sameCut(gray: Gray, box: Rect, saved: Gray): boolean {
  if (box.x < 0 || box.y < 0 || box.x + box.width > gray.width || box.y + box.height > gray.height) return false
  if (saved.width !== box.width || saved.height !== box.height) return false
  const cut = cropGray(gray, box)
  let total = 0
  for (let i = 0; i < cut.data.length; i++) total += Math.abs(cut.data[i] - saved.data[i])
  return total / Math.max(1, cut.data.length) <= SAME_GRAIN
}

/** The line finding on this thread. Used when there is no worker (the unit tests). */
export async function findInline(gray: Gray): Promise<FoundLines> {
  return findLines(gray)
}

// One worker, made on first use. Requests wait their turn inside it, one at a time.
let worker: Worker | undefined
let nextId = 1
const waiting = new Map<number, { resolve: (r: FoundLines) => void; reject: (e: Error) => void }>()

function failAll(): void {
  for (const entry of waiting.values()) entry.reject(new Error(LINES_NOT_FOUND))
  waiting.clear()
  worker?.terminate()
  worker = undefined
}

function theWorker(): Worker {
  if (worker) return worker
  const made = new Worker(new URL('./linesWorker.ts', import.meta.url), { type: 'module' })
  made.onmessage = (event: MessageEvent<FindReplyMessage>) => {
    const entry = waiting.get(event.data.id)
    if (!entry) return
    waiting.delete(event.data.id)
    if (event.data.ok) entry.resolve(event.data.result)
    else entry.reject(new Error(LINES_NOT_FOUND))
  }
  made.onerror = () => failAll()
  worker = made
  return made
}

/** Finds the lines on a page picture on the worker. The picture is copied, so the caller keeps its own. */
export function findOnWorker(gray: Gray): Promise<FoundLines> {
  if (typeof Worker === 'undefined') return findInline(gray)
  return new Promise<FoundLines>((resolve, reject) => {
    const id = nextId++
    waiting.set(id, { resolve, reject })
    const copy: Gray = { width: gray.width, height: gray.height, data: gray.data.slice() }
    const request: FindRequest = { id, gray: copy }
    try {
      theWorker().postMessage(request, [copy.data.buffer])
    } catch (error) {
      waiting.delete(id)
      reject(error instanceof Error ? error : new Error(LINES_NOT_FOUND))
    }
  })
}

/** Stops the worker (when the screen closes). A later search makes a new one. */
export function closeLinesWorker(): void {
  failAll()
}
