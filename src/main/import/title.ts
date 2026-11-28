// Works out the name shown in the library for an imported file.
// Files often carry a useless name inside ("Untitled score", "Track 1", "Piano"), so those are
// skipped and the file name is used instead, tidied up ("Fur_Elise (1).mid" becomes "Fur Elise").

const MAX_TITLE = 200

// Names that programs put in a file when nobody typed a real one. Compared in lower case.
const PLACEHOLDER = /^(untitled([ -]?(score|song|track))?([ -]?\d+)?|unnamed|no title|title|new (song|score)|track ?\d*|piano( \d+)?|midi( file)?|sequence ?\d*|score|song|music|instrument ?\d*|acoustic grand piano|(grand |electric )?piano|(right|left)[ -]hand|piano (rh|lh|right|left)|staff ?\d+|part ?\d+|voice ?\d*|composer)$/i

// Removes control characters, squeezes spaces and cuts a very long name.
function tidy(text: string): string {
  const clean = text.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()
  return clean.length > MAX_TITLE ? clean.slice(0, MAX_TITLE - 1).trimEnd() + '…' : clean
}

/** True when the text is empty or a name a program made up. */
export function isPlaceholderTitle(text: string): boolean {
  const clean = tidy(text)
  return clean === '' || PLACEHOLDER.test(clean)
}

/** A readable name from a file name: no folder, no extension, no "(1)" copy mark, no underscores. */
export function titleFromFileName(filePath: string): string {
  const name = filePath.split(/[\\/]/).pop() ?? filePath
  let base = name.replace(/\.(musicxml|mxl|xml|midi|mid|kar)$/i, '')
  if (base === name) {
    const dot = name.lastIndexOf('.')
    base = dot > 0 ? name.slice(0, dot) : name
  }
  // "Song.musicxml.xml" style double endings
  base = base.replace(/\.(musicxml|mxl|xml|midi|mid)$/i, '')
  base = base
    .replace(/[_]+/g, ' ')
    .replace(/\s*\((\d+|copy)\)\s*$/i, '')
    .replace(/\s+-\s+copy$/i, '')
  const clean = tidy(base)
  return clean === '' ? 'Imported song' : clean
}

/** The first real name from the file, else the tidied file name. */
export function chooseTitle(candidates: (string | undefined)[], filePath: string): string {
  for (const candidate of candidates) {
    if (candidate !== undefined && !isPlaceholderTitle(candidate)) return tidy(candidate)
  }
  return titleFromFileName(filePath)
}
