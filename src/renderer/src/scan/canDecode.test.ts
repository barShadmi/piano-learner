import { describe, expect, it } from 'vitest'
import { PHOTO_NOT_READ, FILE_NOT_READ } from '../../../shared/scans'
import { canDecodeImage } from './canDecode'

const bytes = new Uint8Array([1, 2, 3])

describe('canDecodeImage', () => {
  it('is true when the picture decodes, and gives the decoder the right type and the bytes', async () => {
    let seen: Blob | undefined
    const closed: boolean[] = []
    const ok = await canDecodeImage(bytes, 'image/png', async (blob) => {
      seen = blob
      return { close: () => closed.push(true) }
    })
    expect(ok).toBe(true)
    expect(seen?.type).toBe('image/png')
    expect(seen?.size).toBe(3)
    expect(closed).toEqual([true])
  })

  it('is false when decoding fails', async () => {
    const ok = await canDecodeImage(bytes, 'image/jpeg', async () => {
      throw new Error('The source image could not be decoded.')
    })
    expect(ok).toBe(false)
  })

  it('has a refusal text that says what to do', () => {
    expect(PHOTO_NOT_READ).toBe(`${FILE_NOT_READ} Try another photo.`)
  })
})
