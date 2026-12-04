// Picking the colour of each hand from a falling note: with a click on the picture, or with a cross moved by the keys.
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react'
import type { Rgb } from '../../../shared/video'
import type { Hand } from './HandColourPicker'
import type { Frame } from './useVideoFrame'
import { checkHandPick, meanColour, mostCommonColour, type Box, type PickProblem } from './videoCalibration'

const BIG_STEP = 10
const CROSS_WORDS = 'click a falling note in the picture, or move the cross onto one with the arrow keys and press Enter.'

const PICK_PROBLEM: Record<PickProblem, (other: string) => string> = {
  background: () => 'That spot is the empty background behind the notes, not a note.',
  white: () => 'That spot is white, like a white key or a light background.',
  black: () => 'That spot is black, like a black key or a dark background.',
  other: (other) => `That is nearly the same colour as the ${other} hand. The two hands need two different colours.`
}

interface Options {
  frame: Frame | undefined
  box: Box | undefined
  baseCanvas: RefObject<HTMLCanvasElement | null>
  saved: { right?: Rgb; left?: Rgb } | undefined
  setMessage: (words: string) => void
  /** Called when picking starts, so a stale Undo goes away. */
  onStart: () => void
}

export function useColourPick({ frame, box, baseCanvas, saved, setMessage, onStart }: Options) {
  const [picking, setPicking] = useState<Hand | null>(null)
  // The cross-hair for picking with the keys, in picture pixels.
  const [cross, setCross] = useState<{ x: number; y: number } | undefined>(undefined)
  const [hands, setHands] = useState<{ right?: Rgb; left?: Rgb }>(saved ?? {})
  // Where the last pick landed, in picture pixels, so it can be ringed on the picture.
  const [landing, setLanding] = useState<{ x: number; y: number } | undefined>(undefined)
  const crossRef = useRef<HTMLDivElement>(null)
  const buttons = { right: useRef<HTMLButtonElement>(null), left: useRef<HTMLButtonElement>(null) }

  // The cross takes the keyboard when it appears.
  useEffect(() => {
    if (cross !== undefined) crossRef.current?.focus()
    // Only when it appears, not on every move.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cross === undefined])

  const stopPicking = (hand: Hand, words = ''): void => {
    setPicking(null)
    setCross(undefined)
    setMessage(words)
    buttons[hand].current?.focus()
  }

  const pickAt = (hand: Hand, x: number, y: number): void => {
    if (!frame) return
    const ctx = baseCanvas.current?.getContext('2d', { willReadFrequently: true })
    if (!ctx) return
    const x0 = Math.max(0, Math.min(frame.width - 5, Math.round(x) - 2))
    const y0 = Math.max(0, Math.min(frame.height - 5, Math.round(y) - 2))
    const colour = meanColour(ctx.getImageData(x0, y0, 5, 5).data, 5, 2, 2)
    const background = mostCommonColour(ctx.getImageData(0, 0, frame.width, frame.height).data)
    const other: Hand = hand === 'right' ? 'left' : 'right'
    const problem = checkHandPick(colour, background, hands[other])
    setLanding({ x, y })
    if (problem) {
      stopPicking(hand, `${PICK_PROBLEM[problem](other)} The ring on the picture shows where you clicked. Press the button and try a note again.`)
      return
    }
    setHands((current) => ({ ...current, [hand]: colour }))
    stopPicking(hand, `${hand === 'right' ? 'Right' : 'Left'} hand colour picked. The ring shows where.`)
  }

  // A hand button starts (or stops) picking. The cross starts over the picture above the keyboard.
  const startPicking = (hand: Hand): void => {
    if (picking === hand) {
      setPicking(null)
      setCross(undefined)
      setMessage('')
      return
    }
    setPicking(hand)
    onStart()
    if (frame && box) {
      setCross({ x: Math.round(frame.width / 2), y: Math.round(box.top / 2) })
      setMessage(`${hand === 'right' ? 'Right' : 'Left'} hand: ${CROSS_WORDS}`)
    }
  }

  const onCrossKey = (event: ReactKeyboardEvent<HTMLElement>): void => {
    if (!frame || !cross || picking === null) return
    const step = event.shiftKey ? BIG_STEP : 1
    let dx = 0
    let dy = 0
    if (event.key === 'ArrowLeft') dx = -step
    else if (event.key === 'ArrowRight') dx = step
    else if (event.key === 'ArrowUp') dy = -step
    else if (event.key === 'ArrowDown') dy = step
    else if (event.key === 'Enter') {
      event.preventDefault()
      pickAt(picking, cross.x, cross.y)
      return
    } else if (event.key === 'Escape') {
      event.preventDefault()
      stopPicking(picking)
      return
    } else return
    event.preventDefault()
    setCross({
      x: Math.max(0, Math.min(frame.width, cross.x + dx)),
      y: Math.max(0, Math.min(frame.height, cross.y + dy))
    })
  }

  return { picking, cross, hands, landing, crossRef, buttons, startPicking, pickAt, onCrossKey }
}
