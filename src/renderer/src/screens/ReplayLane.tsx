// One lane of the replay: notes falling to a hit line over a small keyboard. A plain 2D canvas, drawn only here and only
// from the numbers it is given. It makes no sound. The colours are the tokens, read from the page each time it draws, so
// light and dark need nothing more. The canvas is a picture; the list of mistakes under the lanes says the same in words.
import { useEffect, useRef, type MutableRefObject } from 'react'
import type { LaneNote, Mark } from '../../../shared/replay'
import { laneMinWidth, noteBox, noteColumn, syncScroll } from './replayView'
import styles from './Replay.module.css'

/** The replay's clock, shared by both lanes: the time now, and the lanes to redraw each frame while it moves. */
export interface ReplayTime {
  nowS: number
  listeners: Set<() => void>
  /** The scrolling boxes of the lanes, kept at the same sideways place. */
  scrollers: Set<HTMLElement>
}

export interface ReplayLaneProps {
  kind: 'song' | 'played'
  notes: readonly LaneNote[]
  /** Missed notes of the song, drawn as hollow outlines in the played lane. */
  ghosts?: readonly LaneNote[]
  marks?: readonly Mark[]
  span: { low: number; high: number }
  /** The hand that was not asked for in this run: its notes are drawn dim and without a label. */
  fadedHand?: LaneNote['hand']
  time: MutableRefObject<ReplayTime>
  label: string
}

export const LOOKAHEAD_S = 3
// Pixel sizes of the picture (a canvas cannot read the spacing tokens; these are the 4, 8 and 12 steps and the small type).
const STEP_1 = 4
const STEP_2 = 8
const STEP_3 = 12
const BLACK_KEYS = new Set([1, 3, 6, 8, 10])
const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']

export default function ReplayLane({ kind, notes, ghosts, marks, span, fadedHand, time, label }: ReplayLaneProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const latest = useRef({ notes, ghosts, marks, span, fadedHand })
  const draw = useRef<() => void>(() => undefined)
  // New notes or marks: draw them at once.
  useEffect(() => {
    latest.current = { notes, ghosts, marks, span, fadedHand }
    draw.current()
  })

  useEffect(() => {
    const el = canvas.current
    if (!el) return
    const redraw = (): void => drawLane(el, latest.current, time.current.nowS)
    draw.current = redraw
    const t = time.current
    t.listeners.add(redraw)
    const scroller = box.current
    const onScroll = (): void => syncScroll(scroller!, t.scrollers)
    if (scroller) {
      t.scrollers.add(scroller)
      scroller.addEventListener('scroll', onScroll)
    }
    const resize = new ResizeObserver(redraw)
    resize.observe(el)
    // A change of theme changes the token colours: draw again.
    const theme = new MutationObserver(redraw)
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    redraw()
    return () => {
      t.listeners.delete(redraw)
      if (scroller) {
        t.scrollers.delete(scroller)
        scroller.removeEventListener('scroll', onScroll)
      }
      resize.disconnect()
      theme.disconnect()
      draw.current = () => undefined
    }
  }, [time])

  return (
    <div ref={box} className={styles.lane} role="img" aria-label={label} data-lane={kind} tabIndex={0}>
      {/* A column is never narrower than a label needs: a wide span makes the lane scroll sideways instead of squeezing the notes. */}
      <canvas ref={canvas} className={styles.canvas} style={{ minWidth: laneMinWidth(span.high - span.low + 1) }} />
    </div>
  )
}

interface Picture {
  notes: readonly LaneNote[]
  ghosts?: readonly LaneNote[]
  marks?: readonly Mark[]
  span: { low: number; high: number }
  fadedHand?: LaneNote['hand']
}

const MARK_WORDS: Record<Mark['kind'], string> = { missed: 'Missed', early: 'Early', late: 'Late', wrong: 'Wrong key' }

function drawLane(el: HTMLCanvasElement, pic: Picture, nowS: number): void {
  const ctx = el.getContext('2d')
  if (!ctx) return
  const w = el.clientWidth
  const h = el.clientHeight
  if (w === 0 || h === 0) return
  const dpr = window.devicePixelRatio || 1
  if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
    el.width = Math.round(w * dpr)
    el.height = Math.round(h * dpr)
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  const css = getComputedStyle(document.documentElement)
  const colour = (name: string): string => css.getPropertyValue(name).trim()
  // One text size for everything drawn here: the small size token.
  const textPx = Number.parseFloat(colour('--text-sm')) || STEP_3
  const font = `${textPx}px ${colour('--font-sans')}`
  const handColour = { right: colour('--hand-right'), left: colour('--hand-left') }
  const wrong = colour('--wrong')

  ctx.clearRect(0, 0, w, h)
  ctx.fillStyle = colour('--surface')
  ctx.fillRect(0, 0, w, h)

  const { low, high } = pic.span
  const cols = high - low + 1
  const cw = w / cols
  const keyH = Math.min(STEP_3 * 5, Math.max(STEP_3 * 3, h * 0.18))
  const hitY = h - keyH
  const pxPerS = hitY / LOOKAHEAD_S
  const xOf = (pitch: number): number => (pitch - low) * cw

  // A faint line before each C, so Bar can find his place.
  ctx.strokeStyle = colour('--border')
  ctx.lineWidth = 1
  for (let p = low; p <= high; p++) {
    if (p % 12 !== 0) continue
    ctx.beginPath()
    ctx.moveTo(Math.round(xOf(p)) + 0.5, 0)
    ctx.lineTo(Math.round(xOf(p)) + 0.5, hitY)
    ctx.stroke()
  }

  // The keys sounding now: the notes that are on the hit line.
  const sounding = new Map<number, string>()
  const noteColour = (n: LaneNote): string => (n.wrong ? wrong : handColour[n.hand])

  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = font
  for (const n of pic.notes) {
    if (n.startS <= nowS && nowS < n.endS) sounding.set(n.pitch, noteColour(n))
    const box = noteBox(n.startS, n.endS, nowS, hitY, pxPerS)
    if (!box) continue
    const { x, width } = noteColumn(n.pitch, low, cw)
    const height = box.bottom - box.top
    if (n.wrong) {
      // A wrong key: a pale block with a strong outline and a cross, so it is not told by colour alone.
      ctx.fillStyle = colour('--wrong-soft')
      ctx.fillRect(x, box.top, width, height)
      ctx.strokeStyle = wrong
      ctx.lineWidth = 2
      ctx.strokeRect(x + 1, box.top + 1, width - 2, height - 2)
      const cx = x + width / 2
      const cy = box.bottom - Math.min(height, STEP_3 + STEP_2) / 2
      const r = Math.min(width / 2 - STEP_1 / 2, STEP_2)
      if (r > 1) {
        ctx.beginPath()
        ctx.moveTo(cx - r, cy - r)
        ctx.lineTo(cx + r, cy + r)
        ctx.moveTo(cx + r, cy - r)
        ctx.lineTo(cx - r, cy + r)
        ctx.stroke()
      }
      continue
    }
    const faded = n.hand === pic.fadedHand
    ctx.globalAlpha = faded ? 0.3 : 1
    ctx.fillStyle = handColour[n.hand]
    ctx.fillRect(x, box.top, width, height)
    ctx.globalAlpha = 1
    // The hand letter and the finger sit at the bottom of the note, where it lands: R2, L3. The hands differ by this
    // letter as well as by colour. A note of the hand that was not asked for has none.
    const hand = n.hand === 'right' ? 'R' : 'L'
    // The hand and finger (R2) when they fit in the column, else the hand letter alone.
    const tag = [`${hand}${n.finger ?? ''}`, hand].find((t) => ctx.measureText(t).width <= width)
    if (!faded && height >= STEP_3 + STEP_2 && tag !== undefined) {
      ctx.fillStyle = colour('--surface')
      ctx.fillText(tag, x + width / 2, box.bottom - (STEP_3 + STEP_1) / 2)
    }
  }

  // Missed notes: a hollow dashed outline where the note should have been.
  ctx.lineWidth = 2
  ctx.setLineDash([STEP_1, STEP_1])
  ctx.strokeStyle = wrong
  for (const g of pic.ghosts ?? []) {
    const box = noteBox(g.startS, g.endS, nowS, hitY, pxPerS)
    if (box) {
      const col = noteColumn(g.pitch, low, cw)
      ctx.strokeRect(col.x + 1, box.top + 1, Math.max(2, col.width - 2), box.bottom - box.top - 2)
    }
  }
  ctx.setLineDash([])

  // The marks: a short word in a small box at the note, and a tick across it for a note played early or late.
  ctx.font = `600 ${font}`
  ctx.textAlign = 'left'
  for (const m of pic.marks ?? []) {
    const y = hitY - (m.atS - nowS) * pxPerS
    if (y < STEP_3 || y > hitY + STEP_3) continue
    const x = xOf(m.pitch)
    if (m.kind === 'early' || m.kind === 'late') {
      ctx.strokeStyle = wrong
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.moveTo(x - STEP_1, Math.min(y, hitY))
      ctx.lineTo(x + cw + STEP_1, Math.min(y, hitY))
      ctx.stroke()
    }
    const word = MARK_WORDS[m.kind]
    const chipW = ctx.measureText(word).width + STEP_2 * 2
    const chipH = textPx + STEP_2
    // The word sits beside the note (to its right, or to its left at the edge), so it does not hide the note.
    const cx = x + cw + STEP_1 + chipW <= w ? x + cw + STEP_1 : Math.max(STEP_1, x - chipW - STEP_1)
    const cy = Math.min(y, hitY) - chipH - STEP_1
    ctx.fillStyle = colour('--surface')
    ctx.fillRect(cx, cy, chipW, chipH)
    ctx.strokeStyle = wrong
    ctx.lineWidth = 2
    ctx.strokeRect(cx, cy, chipW, chipH)
    ctx.fillStyle = colour('--text')
    ctx.fillText(word, cx + STEP_2, cy + chipH / 2)
  }

  // The hit line.
  ctx.fillStyle = colour('--text')
  ctx.fillRect(0, hitY - 1, w, 2)

  // The keys, one cell for each semitone: white cells with a short dark cell for the black keys.
  ctx.font = font
  ctx.textAlign = 'center'
  for (let p = low; p <= high; p++) {
    const x = xOf(p)
    const black = BLACK_KEYS.has(p % 12)
    const lit = sounding.get(p)
    ctx.fillStyle = colour('--key-white')
    ctx.fillRect(x, hitY, cw, keyH)
    if (black) {
      ctx.fillStyle = colour('--key-black')
      ctx.fillRect(x, hitY, cw, keyH * 0.6)
    }
    if (lit !== undefined) {
      ctx.fillStyle = lit
      ctx.fillRect(x, hitY, cw, black ? keyH * 0.6 : keyH)
    }
    ctx.strokeStyle = colour('--key-border')
    ctx.lineWidth = 1
    ctx.strokeRect(Math.round(x) + 0.5, hitY + 0.5, Math.max(1, cw - 1), keyH - 1)
    if (p % 12 === 0 && ctx.measureText(`C${Math.floor(p / 12) - 1}`).width <= cw) {
      ctx.fillStyle = colour('--key-black')
      ctx.fillText(`${NAMES[0]}${Math.floor(p / 12) - 1}`, x + cw / 2, h - STEP_2)
    }
  }
}
