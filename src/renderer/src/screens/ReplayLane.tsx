// One lane of the replay: notes falling to a hit line over a small keyboard. A plain 2D canvas, drawn only here and only
// from the numbers it is given. It makes no sound. The colours are the tokens, read from the page once and again when the
// theme changes. The canvas is a picture (hidden from screen readers); the list of mistakes under the lanes says the same in words.
import { useEffect, useMemo, useRef, type MutableRefObject } from 'react'
import { MARK_GLYPH, MARK_WORDS, type LaneNote, type Mark } from '../../../shared/replay'
import { isBlack } from '../../../shared/pianoKeys'
import { keyboardLayout, type KeyLayout } from '../keyboard/layout'
import { DIGIT_STRIPE_PX, fitSpan, noteBox, noteColumn, noteLabel, overlaps, placeChip, syncScroll, whiteKeyCount, windowOf, type Box } from './replayView'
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
  /** Missed notes of the song, drawn as hollow dashed boxes in the played lane. */
  ghosts?: readonly LaneNote[]
  marks?: readonly Mark[]
  /** The keys of the run, whole octaves (see pitchSpan). The lane adds an octave each side when there is room. */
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

/** The notes of a lane in start order, with the longest one: enough to find the notes in view by halving. */
interface Prepared {
  sorted: LaneNote[]
  longest: number
}
const prepare = (notes: readonly LaneNote[]): Prepared => {
  const sorted = [...notes].sort((a, b) => a.startS - b.startS)
  let longest = 0
  for (const n of sorted) longest = Math.max(longest, n.endS - n.startS)
  return { sorted, longest }
}

/** The colours and the type of the page's tokens. Read again only when the theme changes. */
interface Theme {
  font: string
  boldFont: string
  textPx: number
  surface: string
  border: string
  text: string
  handRight: string
  handLeft: string
  wrong: string
  wrongSoft: string
  keyWhite: string
  keyBlack: string
  keyBorder: string
}
function readTheme(): Theme {
  const css = getComputedStyle(document.documentElement)
  const token = (name: string): string => css.getPropertyValue(name).trim()
  const textPx = Number.parseFloat(token('--text-sm')) || STEP_3
  const font = `${textPx}px ${token('--font-sans')}`
  return {
    font,
    boldFont: `600 ${font}`,
    textPx,
    surface: token('--surface'),
    border: token('--border'),
    text: token('--text'),
    handRight: token('--hand-right'),
    handLeft: token('--hand-left'),
    wrong: token('--wrong'),
    wrongSoft: token('--wrong-soft'),
    keyWhite: token('--key-white'),
    keyBlack: token('--key-black'),
    keyBorder: token('--key-border')
  }
}

/** The size of the lane and the keys it shows, kept between frames: `fit` is undefined while the lane has no width. */
interface View {
  w: number
  h: number
  dpr: number
  fit: ReturnType<typeof fitSpan> | undefined
}

interface Picture {
  notes: Prepared
  ghosts: Prepared
  marks: readonly Mark[]
  span: { low: number; high: number }
  fadedHand?: LaneNote['hand']
}

// The key layout of a span, found once for each span.
interface Keys {
  list: KeyLayout[]
  byNote: Map<number, KeyLayout>
  whites: number
}
const keyCache = new Map<string, Keys>()
function keysOf(low: number, high: number): Keys {
  const id = `${low}-${high}`
  let keys = keyCache.get(id)
  if (!keys) {
    const list = keyboardLayout(low, high)
    keys = { list, byNote: new Map(list.map((k) => [k.note, k])), whites: whiteKeyCount(low, high) }
    keyCache.set(id, keys)
  }
  return keys
}

export default function ReplayLane({ kind, notes, ghosts, marks, span, fadedHand, time, label }: ReplayLaneProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const preparedNotes = useMemo(() => prepare(notes), [notes])
  const preparedGhosts = useMemo(() => prepare(ghosts ?? []), [ghosts])
  const latest = useRef<Picture>({ notes: preparedNotes, ghosts: preparedGhosts, marks: marks ?? [], span, fadedHand })
  const draw = useRef<() => void>(() => undefined)
  // The fit of the keys to the lane, found again when the lane changes size or the keys of the picture change (never per frame).
  const layout = useRef<() => void>(() => undefined)
  // New notes or marks: draw them at once.
  useEffect(() => {
    latest.current = { notes: preparedNotes, ghosts: preparedGhosts, marks: marks ?? [], span, fadedHand }
    layout.current()
    draw.current()
  })

  useEffect(() => {
    const el = canvas.current
    const scroller = box.current
    if (!el || !scroller) return
    let theme = readTheme()
    // The widths of words, kept while the type stays the same.
    const widths = new Map<string, number>()
    // What the size of the lane allows, worked out when it changes and kept for the frames.
    const view: View = { w: 0, h: 0, dpr: 1, fit: undefined }
    let laidFor = ''
    const measureLane = (): void => {
      const span = latest.current.span
      laidFor = `${span.low}-${span.high}`
      const room = scroller.clientWidth
      if (room === 0) {
        view.fit = undefined
        return
      }
      // The keys that fit: an octave more each side when there is room. Only when even 16 px for a white key does not fit does the lane scroll.
      const fit = fitSpan(span, room)
      el.style.minWidth = fit.minWidthPx === undefined ? '' : `${fit.minWidthPx}px`
      // A lane is a tab stop only while it has a sideways scroll to use from the keyboard.
      if (fit.minWidthPx === undefined) scroller.removeAttribute('tabindex')
      else scroller.setAttribute('tabindex', '0')
      view.fit = fit
      view.w = el.clientWidth
      view.h = el.clientHeight
      view.dpr = window.devicePixelRatio || 1
      if (view.w > 0 && view.h > 0 && (el.width !== Math.round(view.w * view.dpr) || el.height !== Math.round(view.h * view.dpr))) {
        el.width = Math.round(view.w * view.dpr)
        el.height = Math.round(view.h * view.dpr)
      }
    }
    layout.current = () => {
      if (laidFor !== `${latest.current.span.low}-${latest.current.span.high}`) measureLane()
    }
    const redraw = (): void => drawLane(el, latest.current, time.current.nowS, theme, widths, view)
    draw.current = redraw
    const t = time.current
    t.listeners.add(redraw)
    const onScroll = (): void => syncScroll(scroller, t.scrollers)
    t.scrollers.add(scroller)
    scroller.addEventListener('scroll', onScroll)
    const resize = new ResizeObserver(() => {
      measureLane()
      redraw()
    })
    resize.observe(el)
    resize.observe(scroller)
    // A change of theme changes the token colours: read them again and draw.
    const observer = new MutationObserver(() => {
      theme = readTheme()
      widths.clear()
      redraw()
    })
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    measureLane()
    redraw()
    return () => {
      t.listeners.delete(redraw)
      t.scrollers.delete(scroller)
      scroller.removeEventListener('scroll', onScroll)
      resize.disconnect()
      observer.disconnect()
      draw.current = () => undefined
      layout.current = () => undefined
    }
  }, [time])

  return (
    <div ref={box} className={styles.lane} role="region" aria-label={label} data-lane={kind}>
      <canvas ref={canvas} className={styles.canvas} aria-hidden="true" />
    </div>
  )
}

function drawLane(el: HTMLCanvasElement, pic: Picture, nowS: number, theme: Theme, widths: Map<string, number>, view: View): void {
  const ctx = el.getContext('2d')
  if (!ctx) return
  const { fit, w, h, dpr } = view
  if (fit === undefined || w === 0 || h === 0) return
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  const measure = (text: string): number => {
    const id = `${ctx.font}|${text}`
    let width = widths.get(id)
    if (width === undefined) {
      width = ctx.measureText(text).width
      widths.set(id, width)
    }
    return width
  }
  const handColour = { right: theme.handRight, left: theme.handLeft }

  ctx.clearRect(0, 0, w, h)
  ctx.fillStyle = theme.surface
  ctx.fillRect(0, 0, w, h)

  const keys = keysOf(fit.low, fit.high)
  const cw = w / keys.whites
  const keyH = Math.min(STEP_3 * 5, Math.max(STEP_3 * 3, h * 0.18))
  const hitY = h - keyH
  const pxPerS = hitY / LOOKAHEAD_S
  // Boxes that a word chip must not cover: the notes, the dashed boxes and the arrows drawn so far.
  const taken: Box[] = []
  // Hand labels that do not fit in their note, placed after all the notes are known.
  const beside: { text: string; w: number; anchor: Box }[] = []
  const chipTextH = theme.textPx + STEP_1

  // A faint line before each C, so Bar can find his place.
  ctx.strokeStyle = theme.border
  ctx.lineWidth = 1
  for (const k of keys.list) {
    if (k.note % 12 !== 0) continue
    const x = Math.round(k.x * cw) + 0.5
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.lineTo(x, hitY)
    ctx.stroke()
  }

  // The keys sounding now: the notes that are on the hit line.
  const sounding = new Map<number, string>()
  const noteColour = (n: LaneNote): string => (n.wrong ? theme.wrong : handColour[n.hand])

  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = theme.font
  // Only the notes that can be in view: found by halving in the notes sorted by start.
  const [from, to] = windowOf(pic.notes.sorted, nowS - pic.notes.longest, nowS + LOOKAHEAD_S)
  for (let i = from; i < to; i++) {
    const n = pic.notes.sorted[i]!
    if (n.startS <= nowS && nowS < n.endS) sounding.set(n.pitch, noteColour(n))
    const key = keys.byNote.get(n.pitch)
    const rect = noteBox(n.startS, n.endS, nowS, hitY, pxPerS)
    if (!rect || !key) continue
    const { x, width } = noteColumn(key, cw)
    const height = rect.bottom - rect.top
    taken.push({ x, y: rect.top, w: width, h: height })
    if (n.wrong) {
      // A wrong key: a pale block with a strong outline and a cross, so it is not told by colour alone.
      ctx.fillStyle = theme.wrongSoft
      ctx.fillRect(x, rect.top, width, height)
      ctx.strokeStyle = theme.wrong
      ctx.lineWidth = 2
      ctx.strokeRect(x + 1, rect.top + 1, width - 2, height - 2)
      const cx = x + width / 2
      const cy = rect.bottom - Math.min(height, STEP_3 + STEP_2) / 2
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
    ctx.fillRect(x, rect.top, width, height)
    ctx.globalAlpha = 1
    // The hand letter and the finger sit at the bottom of the note, where it lands: R2, L3. The hands differ by this
    // letter as well as by colour. A note too short or too narrow for it gets it beside the note (drawn below, once every
    // note is placed). A note of the hand that was not asked for has none.
    if (faded) continue
    const label = noteLabel(measure, width, height, n.hand, n.finger)
    if (label.where === 'inside') {
      ctx.fillStyle = theme.surface
      // Only the finger digit fits (a black key is narrow): a thin stripe on the hand's own edge tells the hand, and the digit sits in the room left.
      const stripe = label.stripe
      if (stripe !== undefined) ctx.fillRect(stripe === 'right' ? x + width - DIGIT_STRIPE_PX : x, rect.top, DIGIT_STRIPE_PX, height)
      const shift = stripe === 'left' ? DIGIT_STRIPE_PX : 0
      const room = stripe === undefined ? width : width - DIGIT_STRIPE_PX
      ctx.fillText(label.text, x + shift + room / 2, rect.bottom - (STEP_3 + STEP_1) / 2)
    } else {
      beside.push({ text: label.text, w: measure(label.text), anchor: { x, y: rect.bottom - chipTextH, w: width, h: chipTextH } })
    }
  }

  // Missed notes: a dashed box where the note should have been.
  ctx.lineWidth = 2
  ctx.setLineDash([STEP_1, STEP_1])
  ctx.strokeStyle = theme.wrong
  const [ghostFrom, ghostTo] = windowOf(pic.ghosts.sorted, nowS - pic.ghosts.longest, nowS + LOOKAHEAD_S)
  for (let i = ghostFrom; i < ghostTo; i++) {
    const g = pic.ghosts.sorted[i]!
    const rect = noteBox(g.startS, g.endS, nowS, hitY, pxPerS)
    const key = keys.byNote.get(g.pitch)
    if (!rect || !key) continue
    const col = noteColumn(key, cw)
    const height = rect.bottom - rect.top
    ctx.strokeRect(col.x + 1, rect.top + 1, Math.max(2, col.width - 2), height - 2)
    taken.push({ x: col.x, y: rect.top, w: col.width, h: height })
  }
  ctx.setLineDash([])

  // The labels that did not fit in their notes: just beside the note on a free side, or left out when there is none.
  ctx.fillStyle = theme.text
  ctx.textAlign = 'left'
  for (const item of beside) {
    const at = placeChip({ w: item.w, h: chipTextH }, item.anchor, { width: w, top: STEP_1, bottom: hitY }, taken)
    if (!at) continue
    taken.push({ x: at.x, y: at.y, w: item.w, h: chipTextH })
    ctx.fillText(item.text, at.x, at.y + chipTextH / 2)
  }
  ctx.textAlign = 'center'

  // The marks: a small arrow beside a note played early (left) or late (right), and a word in a small box beside the note.
  ctx.font = theme.boldFont
  ctx.textAlign = 'left'
  const chipH = theme.textPx + STEP_2
  const arrow = STEP_2
  for (const m of pic.marks) {
    const y = hitY - (m.atS - nowS) * pxPerS
    if (y < STEP_3 || y > hitY + STEP_3) continue
    const key = keys.byNote.get(m.pitch)
    if (!key) continue
    const col = noteColumn(key, cw)
    const base = Math.min(y, hitY)
    if (m.kind === 'early' || m.kind === 'late') {
      // A triangle that points the way it was played: left for early, right for late. It stands outside the note's column
      // with a gap, and never over a note, a dashed box, a word or another arrow: it moves one step further out, else is left out.
      const left = m.kind === 'early'
      const mid = Math.max(arrow, base - arrow)
      for (const step of [0, arrow + STEP_1]) {
        // The tip points away from the note: left of the column for early, right of it for late.
        const tip = left ? col.x - STEP_1 - arrow - step : col.x + col.width + STEP_1 + arrow + step
        const back = left ? tip + arrow : tip - arrow
        const box = { x: Math.min(tip, back), y: mid - arrow * 0.75, w: arrow, h: arrow * 1.5 }
        if (box.x < 0 || box.x + box.w > w || taken.some((other) => overlaps(box, other))) continue
        ctx.fillStyle = theme.wrong
        ctx.beginPath()
        ctx.moveTo(tip, mid)
        ctx.lineTo(back, mid - arrow * 0.75)
        ctx.lineTo(back, mid + arrow * 0.75)
        ctx.closePath()
        ctx.fill()
        taken.push(box)
        break
      }
    }
    if (m.kind === 'again') {
      // The round arrow of the legend, in the strong colour, just right of the key's column (else left of it, else on it): seen without its word.
      const size = Math.max(arrow * 2, theme.textPx)
      const roomRight = col.x + col.width + STEP_1 + size <= w
      const gx = roomRight ? col.x + col.width + STEP_1 : Math.max(0, col.x - STEP_1 - size)
      ctx.fillStyle = theme.wrong
      ctx.font = theme.boldFont
      const gy = Math.max(size / 2, base - size / 2)
      ctx.fillText(MARK_GLYPH.again, gx, gy)
      taken.push({ x: gx, y: gy - size / 2, w: size, h: size })
    }
    const word = MARK_WORDS[m.kind]
    const chip = { w: measure(word) + STEP_2 * 2, h: chipH }
    const at = placeChip(chip, { x: col.x, y: base - chipH - STEP_1, w: col.width, h: chipH }, { width: w, top: STEP_1, bottom: hitY }, taken)
    if (!at) continue
    taken.push({ x: at.x, y: at.y, w: chip.w, h: chip.h })
    ctx.fillStyle = theme.surface
    ctx.fillRect(at.x, at.y, chip.w, chip.h)
    ctx.strokeStyle = theme.wrong
    ctx.lineWidth = 2
    ctx.strokeRect(at.x, at.y, chip.w, chip.h)
    ctx.fillStyle = theme.text
    ctx.fillText(word, at.x + STEP_2, at.y + chip.h / 2)
  }

  // The hit line.
  ctx.fillStyle = theme.text
  ctx.fillRect(0, hitY - 1, w, 2)

  // The keys: white keys one column each, the black keys shorter and narrower on the lines between them.
  ctx.font = theme.font
  ctx.textAlign = 'center'
  ctx.lineWidth = 1
  for (const pass of ['white', 'black'] as const) {
    for (const k of keys.list) {
      const black = isBlack(k.note)
      if (black !== (pass === 'black')) continue
      const x = k.x * cw
      const width = k.width * cw
      const height = black ? keyH * 0.6 : keyH
      ctx.fillStyle = black ? theme.keyBlack : theme.keyWhite
      ctx.fillRect(x, hitY, width, height)
      const lit = sounding.get(k.note)
      if (lit !== undefined) {
        ctx.fillStyle = lit
        ctx.fillRect(x, hitY, width, height)
      }
      ctx.strokeStyle = theme.keyBorder
      ctx.strokeRect(Math.round(x) + 0.5, hitY + 0.5, Math.max(1, width - 1), height - 1)
      const name = `C${Math.floor(k.note / 12) - 1}`
      if (k.note % 12 === 0 && measure(name) <= width) {
        ctx.fillStyle = theme.keyBlack
        ctx.fillText(name, x + width / 2, h - STEP_2)
      }
    }
  }
}
