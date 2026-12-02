import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isVideoId } from '../../shared/video'
import { createVideoStore } from './videoStore'

const FOLDER = join('/data', 'videos')

describe('videoStore', () => {
  it('gives a random id for a path and finds the path again', () => {
    const store = createVideoStore(FOLDER)
    const id = store.add(join('/home', 'bar', 'clip.mp4'))
    expect(isVideoId(id)).toBe(true)
    expect(id).not.toContain('clip')
    expect(store.get(id)).toBe(join('/home', 'bar', 'clip.mp4'))
  })

  it('gives a different id each time, even for the same path', () => {
    const store = createVideoStore(FOLDER)
    const path = join('/home', 'bar', 'clip.mp4')
    expect(store.add(path)).not.toBe(store.add(path))
  })

  it('knows nothing about an id it never gave', () => {
    const store = createVideoStore(FOLDER)
    expect(store.get('9d8c7b6a-1111-4222-8333-444455556666')).toBeUndefined()
    expect(store.get('/etc/passwd')).toBeUndefined()
    expect(store.get(undefined)).toBeUndefined()
  })

  it('accepts a downloaded file only inside the video folder', () => {
    const store = createVideoStore(FOLDER)
    const inside = store.addDownload(join(FOLDER, 'abc123.mp4'))
    expect(inside && store.get(inside)).toBe(join(FOLDER, 'abc123.mp4'))
    expect(store.addDownload(join('/data', 'videos-other', 'x.mp4'))).toBeUndefined()
    expect(store.addDownload(join(FOLDER, '..', 'secret.mp4'))).toBeUndefined()
    expect(store.addDownload('relative.mp4')).toBeUndefined()
    expect(store.addDownload(42)).toBeUndefined()
  })
})
