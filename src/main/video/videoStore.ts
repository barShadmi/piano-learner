import { randomUUID } from 'node:crypto'
import { isAbsolute, relative, resolve, sep } from 'node:path'

// The videos the app may read. The screens only get a random id; the path stays here in the main process.
export interface VideoStore {
  /** A file Bar picked in the dialog (the caller has checked the type). */
  add(path: string): string
  /** A file the helper downloaded. Only a file inside the video folder is accepted. */
  addDownload(path: unknown): string | undefined
  get(id: unknown): string | undefined
}

export function createVideoStore(videosFolder: string): VideoStore {
  const paths = new Map<string, string>()
  const root = resolve(videosFolder)

  function add(path: string): string {
    const id = randomUUID()
    paths.set(id, path)
    return id
  }

  return {
    add,
    addDownload(path) {
      if (typeof path !== 'string' || !isAbsolute(path)) return undefined
      const rel = relative(root, resolve(path))
      if (rel === '' || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) return undefined
      return add(path)
    },
    get(id) {
      return typeof id === 'string' ? paths.get(id) : undefined
    }
  }
}
