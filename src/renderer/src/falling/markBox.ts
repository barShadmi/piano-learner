// The size and top padding of the hit check or missed cross on a falling note. Pure, so it is unit tested.
// A normal note keeps the usual inset. A short note shrinks the padding to 1 px and the mark down to the inset size,
// so even a note too short for a text label still shows its mark (the shape is the sign, never colour alone).

export type MarkSizes = {
  /** Largest mark in px (the --text-md token). */
  md: number
  /** The usual gap in px (the --space-1 token). It is also the smallest mark on a short note. */
  inset: number
}

const TINY_PAD_PX = 1

/**
 * `reserve` is the height a label takes at the bottom of the note (0 when there is none). Gives undefined when no
 * mark of at least the inset size fits.
 * `markMin` is the smallest mark worth drawing at the usual padding, in px (the --space-2 token).
 */
export function markBox(width: number, height: number, reserve: number, sizes: MarkSizes, markMin: number): { size: number; pad: number } | undefined {
  const normal = Math.min(sizes.md, width - sizes.inset, height - reserve - 2 * sizes.inset)
  if (normal >= markMin) return { size: normal, pad: sizes.inset }
  const tiny = Math.min(sizes.md, width - 2 * TINY_PAD_PX, height - reserve - 2 * TINY_PAD_PX)
  if (tiny >= sizes.inset) return { size: tiny, pad: TINY_PAD_PX }
  return undefined
}
