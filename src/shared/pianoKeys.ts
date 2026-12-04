// The one answer to "is this key black?" for the screens and the hand poses. Pure.
const BLACK_CLASSES = new Set([1, 3, 6, 8, 10])

/** True for C♯, D♯, F♯, G♯ and A♯ of any octave (a MIDI number). */
export const isBlack = (pitch: number): boolean => BLACK_CLASSES.has(((pitch % 12) + 12) % 12)
