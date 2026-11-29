// Tells whether a picture file can really be drawn. A damaged photo must be refused up front, not saved as a page.
interface Decoded {
  close: () => void
}

export async function canDecodeImage(
  data: Uint8Array,
  mime: string,
  decode: (blob: Blob) => Promise<Decoded> = (blob) => createImageBitmap(blob)
): Promise<boolean> {
  try {
    const picture = await decode(new Blob([data.slice()], { type: mime }))
    picture.close()
    return true
  } catch {
    return false
  }
}
