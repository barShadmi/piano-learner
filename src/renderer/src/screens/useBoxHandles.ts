// The keyboard box on the calibration picture: its edge handles (keys and drag), a click that moves the nearest edge, and Undo.
import { useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'
import { moveEdge, nearestEdge, type Box, type Edge } from './videoCalibration'
import type { Frame } from './useVideoFrame'

const BIG_STEP = 10
const EVERYWHERE = 1_000_000

export const EDGE_WORD: Record<Edge, string> = { left: 'Left', right: 'Right', top: 'Top', bottom: 'Bottom' }

interface Options {
  frame: Frame | undefined
  /** The box the screen starts with (the saved marks or the first guess). */
  firstBox: Box | undefined
  stage: RefObject<HTMLDivElement | null>
  setMessage: (words: string) => void
}

export interface BoxHandles {
  box: Box | undefined
  handleRefs: RefObject<Partial<Record<Edge, HTMLDivElement | null>>>
  undo: { box: Box | undefined; edge: Edge } | undefined
  /** Clears Undo (something else was started). */
  forgetUndo: () => void
  /** Picture pixels under a screen point. */
  pointInPicture: (clientX: number, clientY: number) => { x: number; y: number } | undefined
  onHandleKey: (edge: Edge) => (event: ReactKeyboardEvent<HTMLElement>) => void
  onHandleDrag: (edge: Edge) => (event: ReactPointerEvent<HTMLElement>) => void
  /** A click with no hand button pressed moves the nearest edge there. */
  moveNearestEdgeTo: (at: { x: number; y: number }) => void
  undoMove: () => void
}

export function useBoxHandles({ frame, firstBox, stage, setMessage }: Options): BoxHandles {
  // The box Bar has moved. Until he moves it, the box is the first guess.
  const [movedBox, setMovedBox] = useState<Box | undefined>(undefined)
  // The box before the last click-move of an edge (undefined: the first guess), so Undo can put it back.
  const [undo, setUndo] = useState<{ box: Box | undefined; edge: Edge } | undefined>(undefined)
  const handleRefs = useRef<Partial<Record<Edge, HTMLDivElement | null>>>({})
  const box = movedBox ?? firstBox

  const nudge = (edge: Edge, delta: number): void => {
    if (!frame) return
    setUndo(undefined)
    if (box) setMovedBox(moveEdge(box, edge, delta, frame))
  }

  const pointInPicture = (clientX: number, clientY: number): { x: number; y: number } | undefined => {
    const rect = stage.current?.getBoundingClientRect()
    if (!frame || !rect || rect.width === 0 || rect.height === 0) return undefined
    return { x: ((clientX - rect.left) / rect.width) * frame.width, y: ((clientY - rect.top) / rect.height) * frame.height }
  }

  const onHandleKey = (edge: Edge) => (event: ReactKeyboardEvent<HTMLElement>) => {
    const step = event.shiftKey ? BIG_STEP : 1
    const horizontal = edge === 'left' || edge === 'right'
    let delta = 0
    if (event.key === 'Home') delta = -EVERYWHERE
    else if (event.key === 'End') delta = EVERYWHERE
    else if (horizontal && event.key === 'ArrowLeft') delta = -step
    else if (horizontal && event.key === 'ArrowRight') delta = step
    else if (!horizontal && event.key === 'ArrowUp') delta = -step
    else if (!horizontal && event.key === 'ArrowDown') delta = step
    if (delta === 0) return
    event.preventDefault()
    nudge(edge, delta)
  }

  const onHandleDrag = (edge: Edge) => (event: ReactPointerEvent<HTMLElement>) => {
    if (event.buttons === 0 || !box) return
    const at = pointInPicture(event.clientX, event.clientY)
    if (at) nudge(edge, (edge === 'left' || edge === 'right' ? at.x : at.y) - box[edge])
  }

  const moveNearestEdgeTo = (at: { x: number; y: number }): void => {
    if (!box) return
    const edge = nearestEdge(box, at.x, at.y)
    const before = movedBox
    nudge(edge, (edge === 'left' || edge === 'right' ? at.x : at.y) - box[edge])
    setUndo({ box: before, edge })
    setMessage(`${EDGE_WORD[edge]} edge moved to where you clicked. Press Undo to put it back.`)
  }

  const undoMove = (): void => {
    if (!undo) return
    setMovedBox(undo.box)
    setUndo(undefined)
    // Said in the status line, so a screen reader hears that the edge is back.
    setMessage(`${EDGE_WORD[undo.edge]} edge put back.`)
    // The handle stays on the screen (it only moves), so it can take the focus at once.
    handleRefs.current[undo.edge]?.focus()
  }

  return { box, handleRefs, undo, forgetUndo: () => setUndo(undefined), pointInPicture, onHandleKey, onHandleDrag, moveNearestEdgeTo, undoMove }
}
