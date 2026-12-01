// One falling note's picture: the rectangle, its label or edge stripe and its hit or missed mark, drawn into a pooled
// slot. It only draws when the frame loop sees that something about the note changed. It never makes sound.
import { BitmapText, Container, Graphics } from 'pixi.js'
import type { NoteTiming } from '../../../shared/timedNotes'
import { dashedRectSegments } from './dashes'
import { DIGIT_STRIPE_PX, chooseLabel, stripeBand } from './label'
import { markBox } from './markBox'
import type { NoteMark } from './noteMarks'
import { FONT_BASE_PX, FONT_NAME, type Theme } from './pixiSetup'

// The hit check and missed cross: line width and how faded a missed note is (no tokens for these).
const MARK_LINE_PX = 2
const MISSED_ALPHA = 0.55
// A note of the hand Bar does not practise: its fill is this faint, with a dashed edge and no label, stripe or mark
// (no token for an alpha or a dash length).
const FADED_ALPHA = 0.4
const DASH_PX = 4
const DASH_GAP_PX = 3

export type Slot = {
  box: Container
  g: Graphics
  label: BitmapText
  note: NoteTiming | null
  seen: boolean
  // What the Graphics shows now, so it is redrawn only when one of these changes.
  w: number
  h: number
  version: number
  black: number
  mark: NoteMark | undefined
  faded: boolean
}

/** A new, hidden slot for the pool. The caller puts `box` into a layer. */
export function makeSlot(): Slot {
  const box = new Container()
  const g = new Graphics()
  const label = new BitmapText({
    text: '',
    style: { fontFamily: FONT_NAME, fontSize: FONT_BASE_PX }
  })
  label.anchor.set(0.5, 1)
  box.addChild(g, label)
  box.visible = false
  return { box, g, label, note: null, seen: false, w: -1, h: -1, version: -1, black: 0, mark: undefined, faded: false }
}

// Draw one note's rectangle (and its label) into its slot. Only when something about it changed.
export function drawNote(s: Slot, n: NoteTiming, w: number, h: number, mark: NoteMark | undefined, faded: boolean, t: Theme, themeVersion: number, roomAbove: number = Number.POSITIVE_INFINITY): void {
  s.w = w
  s.h = h
  s.version = themeVersion
  s.mark = mark
  s.faded = faded
  const colour = n.hand === 'right' ? t.right : t.left
  const r = Math.max(0, Math.min(t.radius, w / 2, h / 2))
  s.g.clear()
  if (faded) {
    // A faded note: a faint fill and a dashed edge in its hand's colour. The dashes are a shape cue (the left zone on the
    // keyboard is dashed too), so the fade is not shown by lightness alone.
    s.g.roundRect(0, 0, w, h, r).fill({ color: colour, alpha: FADED_ALPHA })
    for (const [x1, y1, x2, y2] of dashedRectSegments(w, h, DASH_PX, DASH_GAP_PX)) s.g.moveTo(x1, y1).lineTo(x2, y2)
    s.g.stroke({ width: 1, color: colour })
  } else {
    s.g.roundRect(0, 0, w, h, r).fill(colour).stroke({ width: 1, color: t.edge, alignment: 1 })
  }
  const choice = chooseLabel(n.hand, n.finger, w, h, t.labels, roomAbove)
  const textColour = n.hand === 'right' ? t.rightText : t.leftText
  s.label.visible = !faded && (choice.kind === 'label' || choice.digit !== undefined)
  // The hand's edge stripe: always on a stripe note, and beside a digit-alone label. The mark and that digit keep to the room beside it.
  const stripeSide = choice.kind === 'stripe' ? choice.side : choice.stripe
  const band = stripeSide === undefined ? 0 : choice.kind === 'stripe' ? stripeBand(w, t.labels.inset) : DIGIT_STRIPE_PX
  const freeX = stripeSide === 'left' ? band : 0
  const freeW = w - band
  // A faded note (not asked of Bar) is a plain faint block: the label, stripe and mark go too, so colour is never the only sign.
  if (faded) {
    s.label.text = ''
  } else if (choice.kind === 'stripe') {
    // No room for text: a full-height stripe on the hand's own edge (right hand right, left hand left).
    // It sits half a stripe in from the edge, so the note's own colour shows on both sides of it.
    const sw = Math.min(t.labels.inset, w / 3)
    const gap = sw / 2
    s.g.rect(choice.side === 'right' ? w - gap - sw : gap, 0, sw, h).fill(textColour)
    if (choice.digit !== undefined) {
      // The finger digit sits just above the box, in the hand's own colour (it is on the lane, not on the note).
      s.label.text = choice.digit.text
      s.label.style.fontSize = choice.digit.size
      s.label.tint = colour
      s.label.x = w / 2
      s.label.y = -t.labels.inset
    }
  } else {
    if (choice.stripe !== undefined) {
      // A thin line on the box edge (it overlaps the edge), so the digit keeps nearly the whole lane.
      s.g.rect(choice.stripe === 'right' ? w - DIGIT_STRIPE_PX : 0, 0, DIGIT_STRIPE_PX, h).fill(textColour)
    }
    s.label.text = choice.text
    s.label.style.fontSize = choice.size
    s.label.tint = textColour
    s.label.x = freeX + freeW / 2
    s.label.y = h - t.labels.inset
  }
  if (mark !== undefined && !faded) {
    // A check (hit) or a cross (missed) at the top of the note, below any label. Shape, not colour, tells them apart.
    const reserve = choice.kind === 'label' ? choice.size + t.labels.inset : 0
    // A short note shrinks the mark and its padding (markBox), so it still shows one when it has no room for a label.
    const box = markBox(freeW, h, reserve, t.labels, t.markMin)
    if (box !== undefined) {
      const { size, pad } = box
      const x0 = freeX + (freeW - size) / 2
      const y0 = pad
      if (mark === 'hit') {
        s.g.moveTo(x0, y0 + size * 0.55).lineTo(x0 + size * 0.4, y0 + size).lineTo(x0 + size, y0)
      } else {
        s.g.moveTo(x0, y0).lineTo(x0 + size, y0 + size).moveTo(x0 + size, y0).lineTo(x0, y0 + size)
      }
      s.g.stroke({ width: MARK_LINE_PX, color: textColour, cap: 'round', join: 'round' })
    }
  }
  // A missed note is muted. The cross, not the fade, is what says it.
  s.box.alpha = !faded && mark === 'missed' ? MISSED_ALPHA : 1
}
