// Runs the page clean-up away from the screen, so the screen stays alive while a big photo is worked
// on. It only does picture work: no sound, no files, no network.
import { cleanPage, type CleanResult, type Rgba } from './cleanup'

export interface CleanRequest {
  id: number
  rgba: Rgba
  tiltOverride: number | undefined
}

export type CleanReplyMessage =
  | { id: number; ok: true; result: CleanResult }
  | { id: number; ok: false }

// The DOM typings are used for the screen files, so name the worker side of `self` here.
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<CleanRequest>) => void) | null
  postMessage(message: CleanReplyMessage, transfer: Transferable[]): void
}

scope.onmessage = (event) => {
  const { id, rgba, tiltOverride } = event.data
  try {
    const result = cleanPage(rgba, tiltOverride === undefined ? {} : { tiltOverride })
    scope.postMessage({ id, ok: true, result }, [result.gray.data.buffer])
  } catch (error) {
    console.error('Clean-up failed:', error)
    scope.postMessage({ id, ok: false }, [])
  }
}
