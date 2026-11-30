// Which part of the 88 keys a small keyboard shows. Pure: no React.
import { isBlack } from './layout'

export const LOWEST_KEY = 21
export const HIGHEST_KEY = 108

// The same range, widened to white keys at both ends (a black key at an edge has no white key to sit on).
export function snapToWhite(low: number, high: number): [number, number] {
  let l = Math.max(LOWEST_KEY, Math.min(low, high))
  let h = Math.min(HIGHEST_KEY, Math.max(low, high))
  if (isBlack(l)) l -= 1
  if (isBlack(h)) h += 1
  return [l, h]
}

// About two octaves, from a C to a B, that hold every given key. A single key gets an octave on each side.
export function rangeAround(notes: readonly number[]): [number, number] {
  let low = Math.floor(Math.min(...notes) / 12) * 12
  let high = Math.floor(Math.max(...notes) / 12) * 12 + 11
  let below = true
  while (high - low + 1 < 24) {
    if (below && low - 12 >= LOWEST_KEY - 9) low -= 12
    else if (high + 12 <= HIGHEST_KEY) high += 12
    else if (low - 12 >= LOWEST_KEY - 9) low -= 12
    else break
    below = !below
  }
  return [Math.max(LOWEST_KEY, low), Math.min(HIGHEST_KEY, high)]
}
