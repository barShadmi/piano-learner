/** The twelve names of a pitch class, from C, written with sharps. The one table every note name is made from. */
export const PITCH_CLASS_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'] as const
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']

/** Names a MIDI number with sharps, e.g. 61 is 'C♯4'; with `flats` it is 'Db4' (for keys with flats). */
export function noteName(midi: number, flats = false): string {
  return `${(flats ? FLAT_NAMES : PITCH_CLASS_NAMES)[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`
}

/** The name for text that is only spoken: a sharp is spelled out, e.g. 66 is 'F sharp 4'. A white key is as written ('D3'). */
export function spokenNoteName(midi: number): string {
  return noteName(midi).replace('♯', ' sharp ')
}
