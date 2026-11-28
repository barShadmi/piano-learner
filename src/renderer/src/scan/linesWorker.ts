// Finds the lines of music on a page away from the screen, so the screen stays alive on a big page.
// It only does picture work: no sound, no files, no network.
import type { Gray } from './cleanup'
import { findLines } from './lines'

export interface FindRequest {
  id: number
  gray: Gray
}

export type FindReplyMessage =
  | { id: number; ok: true; result: ReturnType<typeof findLines> }
  | { id: number; ok: false }

// The DOM typings are used for the screen files, so name the worker side of `self` here.
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<FindRequest>) => void) | null
  postMessage(message: FindReplyMessage): void
}

scope.onmessage = (event) => {
  const { id, gray } = event.data
  try {
    scope.postMessage({ id, ok: true, result: findLines(gray) })
  } catch (error) {
    console.error('Finding the lines failed:', error)
    scope.postMessage({ id, ok: false })
  }
}
