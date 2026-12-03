import { randomUUID } from 'node:crypto'
import { readdir, rm } from 'node:fs/promises'
import { extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { VIDEO_EXTENSIONS, type VideoSource } from '../../shared/video'

// The videos the app may read. The screens only get a random id; the path stays here in the main process.
export interface VideoStore {
  /** A file Bar picked in the dialog (the caller has checked the type). `source` is what the saved song says. */
  add(path: string, source?: VideoSource): string
  /** A file the helper downloaded. Only a video file inside the video folder is accepted. */
  addDownload(path: unknown, source?: VideoSource): string | undefined
  get(id: unknown): string | undefined
  /** Where the video came from, as given when it was added. */
  sourceOf(id: unknown): VideoSource | undefined
  /** Forgets the id. A downloaded file is deleted too; a file Bar picked is never touched. */
  discard(id: unknown): Promise<void>
}

interface Entry {
  path: string
  source?: VideoSource
  downloaded: boolean
}

export function createVideoStore(videosFolder: string): VideoStore {
  const entries = new Map<string, Entry>()
  const root = resolve(videosFolder)

  function add(path: string, source: VideoSource | undefined, downloaded: boolean): string {
    const id = randomUUID()
    entries.set(id, { path, source, downloaded })
    return id
  }

  function entryOf(id: unknown): Entry | undefined {
    return typeof id === 'string' ? entries.get(id) : undefined
  }

  return {
    add: (path, source) => add(path, source, false),
    addDownload(path, source) {
      if (typeof path !== 'string' || !isAbsolute(path)) return undefined
      const rel = relative(root, resolve(path))
      if (rel === '' || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) return undefined
      if (!VIDEO_EXTENSIONS.includes(extname(path).slice(1).toLowerCase())) return undefined
      return add(path, source, true)
    },
    get: (id) => entryOf(id)?.path,
    sourceOf: (id) => entryOf(id)?.source,
    async discard(id) {
      const entry = entryOf(id)
      if (!entry || typeof id !== 'string') return
      entries.delete(id)
      if (entry.downloaded) await rm(entry.path, { force: true }).catch(() => {})
    }
  }
}

/** Deletes everything in one of the app's own folders (old downloads, half-written pictures). A missing folder is fine. */
export async function cleanFolder(folder: string): Promise<void> {
  let names: string[]
  try {
    names = await readdir(folder)
  } catch {
    return
  }
  await Promise.all(names.map((name) => rm(join(folder, name), { recursive: true, force: true }).catch(() => {})))
}
