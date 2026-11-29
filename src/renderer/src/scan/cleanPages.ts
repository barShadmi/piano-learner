/// <reference types="vite/client" />
// The screen side of photo clean-up: reading a page picture into pixels, running the clean-up on a
// worker, and saving the grey result as a PNG. The picture work itself is in cleanup.ts.
import { MAX_CLEAN_WIDTH, cleanPage, type CleanResult, type Gray, type Rgba } from './cleanup'
import type { CleanReplyMessage, CleanRequest } from './cleanWorker'

/** One press of "Tilt left" or "Tilt right" turns the page this many degrees. */
export const TILT_STEP = 0.5
const MAX_TILT = 10

export const PAGE_NOT_CLEANED = 'This page could not be cleaned up.'
export const NO_STAFF_LINES = 'Could not find the staff lines, so this page was not straightened.'

/** The angle to use: the one found plus Bar's nudges, to a tenth of a degree, within -10 to +10. */
export function tiltFor(found: number, offset: number): number {
  const sum = Math.round((found + offset) * 10) / 10
  return Math.max(-MAX_TILT, Math.min(MAX_TILT, sum))
}

/** Bar's nudges in words (the sign alone would be easy to miss). Positive turns to the right. */
export function tiltWords(offset: number): string {
  if (offset === 0) return 'Tilt: automatic'
  return `Tilt: ${Math.abs(offset)}° to the ${offset > 0 ? 'right' : 'left'}`
}

/** A grey picture as colour pixels (what a canvas takes). */
export function grayToRgba(gray: Gray): Rgba {
  const data = new Uint8ClampedArray(gray.width * gray.height * 4)
  for (let i = 0, p = 0; i < gray.data.length; i++, p += 4) {
    data[p] = gray.data[i]
    data[p + 1] = gray.data[i]
    data[p + 2] = gray.data[i]
    data[p + 3] = 255
  }
  return { width: gray.width, height: gray.height, data }
}

/** The clean-up on this thread. Used when there is no worker (the unit tests). */
export async function cleanInline(rgba: Rgba, tiltOverride: number | undefined): Promise<CleanResult> {
  return cleanPage(rgba, tiltOverride === undefined ? {} : { tiltOverride })
}

// One worker, made on first use. Requests wait their turn inside it, one at a time.
let worker: Worker | undefined
let nextId = 1
const waiting = new Map<number, { resolve: (r: CleanResult) => void; reject: (e: Error) => void }>()

function failAll(): void {
  for (const entry of waiting.values()) entry.reject(new Error(PAGE_NOT_CLEANED))
  waiting.clear()
  worker?.terminate()
  worker = undefined
}

function theWorker(): Worker {
  if (worker) return worker
  const made = new Worker(new URL('./cleanWorker.ts', import.meta.url), { type: 'module' })
  made.onmessage = (event: MessageEvent<CleanReplyMessage>) => {
    const entry = waiting.get(event.data.id)
    if (!entry) return
    waiting.delete(event.data.id)
    if (event.data.ok) entry.resolve(event.data.result)
    else entry.reject(new Error(PAGE_NOT_CLEANED))
  }
  made.onerror = () => failAll()
  worker = made
  return made
}

/**
 * Cleans a page on the worker. The pixels are handed over to the worker (the caller's copy is emptied),
 * so read the picture again for the next try.
 */
export function cleanOnWorker(rgba: Rgba, tiltOverride: number | undefined): Promise<CleanResult> {
  if (typeof Worker === 'undefined') return cleanInline(rgba, tiltOverride)
  return new Promise<CleanResult>((resolve, reject) => {
    const id = nextId++
    waiting.set(id, { resolve, reject })
    const request: CleanRequest = { id, rgba, tiltOverride }
    try {
      theWorker().postMessage(request, [rgba.data.buffer])
    } catch (error) {
      waiting.delete(id)
      reject(error instanceof Error ? error : new Error(PAGE_NOT_CLEANED))
    }
  })
}

/** Stops the worker (when the screen closes). A later clean-up makes a new one. */
export function closeCleanWorker(): void {
  failAll()
}

/** Reads a picture file into pixels with an off-screen canvas, no wider than the clean-up works at. */
export async function loadRgba(data: Uint8Array, mime: string): Promise<Rgba> {
  const bitmap = await createImageBitmap(new Blob([new Uint8Array(data)], { type: mime }))
  try {
    const scale = Math.min(1, MAX_CLEAN_WIDTH / bitmap.width)
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error(PAGE_NOT_CLEANED)
    context.drawImage(bitmap, 0, 0, width, height)
    const image = context.getImageData(0, 0, width, height)
    canvas.width = 0
    canvas.height = 0
    return { width, height, data: image.data }
  } finally {
    bitmap.close()
  }
}

/** The grey picture as PNG bytes. */
export async function encodePng(gray: Gray): Promise<Uint8Array> {
  const canvas = document.createElement('canvas')
  canvas.width = gray.width
  canvas.height = gray.height
  try {
    const context = canvas.getContext('2d')
    if (!context) throw new Error(PAGE_NOT_CLEANED)
    const rgba = grayToRgba(gray)
    context.putImageData(new ImageData(rgba.data as Uint8ClampedArray<ArrayBuffer>, rgba.width, rgba.height), 0, 0)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error(PAGE_NOT_CLEANED)
    return new Uint8Array(await blob.arrayBuffer())
  } finally {
    canvas.width = 0
    canvas.height = 0
  }
}
