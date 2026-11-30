// The falling notes: one PixiJS (WebGL) canvas. It only draws. It never makes sound.
// Notes come from a pool of reusable Pixi objects, so a frame only moves, shows or hides them.
import { useEffect, useRef, useState } from 'react'
import { Application, BitmapFont, BitmapText, Container, Graphics } from 'pixi.js'
// Pixi's own CSP-safe build of its shader code. Without it Pixi fails to start under our script-src 'self' rule (no eval).
import 'pixi.js/unsafe-eval'
import { keyboardLayout } from '../keyboard/layout'
import type { Finger, Hand } from '../../../shared/song/types'
import type { SongClock } from './clock'
import { parseHex, pickTextColour } from './colors'
import { dashedRectSegments } from './dashes'
import { chooseLabel, type LabelSizes } from './label'
import { markBox } from './markBox'
import type { NoteMark, NoteMarks } from './noteMarks'
import { SoundingTracker } from './sounding'
import type { NoteTiming, TimedNotes } from '../../../shared/timedNotes'
import { visibleFrom, visibleRange, visibleTo } from './visible'
import styles from './FallingNotes.module.css'

export const LOOKAHEAD_S = 3
const FONT_NAME = 'NoteLabel'
// The label font is drawn at this size once, then set to the token sizes. Glyph widths are measured at it.
const FONT_BASE_PX = 32
const LABEL_CHARS = '0123456789RL'
// Width of each label character at FONT_BASE_PX, measured once after the font is installed.
const glyphWidth = new Float64Array(128)
let glyphsMeasured = false
// How wide a label text is at a font size. Reads the table, makes nothing.
const labelTextWidth = (text: string, size: number): number => {
  let w = 0
  for (let i = 0; i < text.length; i++) w += glyphWidth[text.charCodeAt(i)]
  return (w * size) / FONT_BASE_PX
}
// The label font is installed once for the whole app run (the colour is a tint, so a theme change needs no new font).
let fontInstalled = false
const WHITE_KEYS = 52
// The hit check and missed cross: line width and how faded a missed note is (no tokens for these).
const MARK_LINE_PX = 2
const MISSED_ALPHA = 0.55
// A note of the hand Bar does not practise: its fill is this faint, with a dashed edge and no label, stripe or mark
// (no token for an alpha or a dash length).
const FADED_ALPHA = 0.4
const DASH_PX = 4
const DASH_GAP_PX = 3

// Where each pitch sits, in white-key units. Built once; the draw loop only reads it.
const PITCH_X = new Float64Array(128)
const PITCH_W = new Float64Array(128)
const PITCH_BLACK = new Uint8Array(128)
for (const k of keyboardLayout()) {
  PITCH_X[k.note] = k.x
  PITCH_W[k.note] = k.width
  PITCH_BLACK[k.note] = k.black ? 1 : 0
}

type Slot = {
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

type Theme = {
  right: number
  left: number
  rightText: number
  leftText: number
  edge: number
  line: number
  radius: number
  font: string
  // Label sizes and inset from the tokens (--text-md, --text-sm, --space-1), in px.
  labels: LabelSizes
  /** Smallest check or cross worth drawing, from --space-2, in px. */
  markMin: number
}

type Props = {
  timed: TimedNotes
  clock: SongClock
  /** Called when the set of sounding notes changes (pitch to hand, pitch to finger). Not every frame. */
  onSounding: (byPitch: ReadonlyMap<number, Hand>, fingerByPitch: ReadonlyMap<number, Finger>) => void
  /** Song time in seconds at which the song is over. */
  endS: number
  /** Called once when the clock passes endS while playing. */
  onEnd: () => void
  /** Hit and missed marks to draw on the notes (Watch matching). Read in the draw loop. */
  marks?: NoteMarks
  /** The hand Bar does not practise: its notes are drawn faded and without a label. Undefined draws every note in full. */
  fadedHand?: Hand
}

function cssValue(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

// Reads the colours from the CSS tokens. Undefined when one of them is missing or not a hex colour.
function readTheme(): Theme | undefined {
  const right = parseHex(cssValue('--hand-right'))
  const left = parseHex(cssValue('--hand-left'))
  const surface = parseHex(cssValue('--surface'))
  const text = parseHex(cssValue('--text'))
  const line = parseHex(cssValue('--border'))
  const radius = parseFloat(cssValue('--radius-1'))
  const font = cssValue('--font-sans')
  const textMd = parseFloat(cssValue('--text-md'))
  const textSm = parseFloat(cssValue('--text-sm'))
  const space1 = parseFloat(cssValue('--space-1'))
  const space2 = parseFloat(cssValue('--space-2'))
  if (
    right === undefined ||
    left === undefined ||
    surface === undefined ||
    text === undefined ||
    line === undefined ||
    !Number.isFinite(radius) ||
    !Number.isFinite(textMd) ||
    !Number.isFinite(textSm) ||
    !Number.isFinite(space1) ||
    !Number.isFinite(space2) ||
    font === ''
  ) {
    return undefined
  }
  return {
    right,
    left,
    rightText: pickTextColour(right, surface, text),
    leftText: pickTextColour(left, surface, text),
    edge: surface,
    line,
    radius,
    font,
    markMin: space2,
    labels: {
      md: textMd,
      sm: textSm,
      inset: space1,
      textWidth: labelTextWidth
    }
  }
}

// The most note slots that can be needed at once: the longest visibleRange over the whole song.
function maxVisible(timed: TimedNotes): number {
  let most = 1
  for (const n of timed.notes) {
    const [from, to] = visibleRange(timed, n.startS - LOOKAHEAD_S + 1e-6, LOOKAHEAD_S)
    most = Math.max(most, to - from)
  }
  return most
}

export default function FallingNotes({ timed, clock, onSounding, endS, onEnd, marks, fadedHand }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const [failed, setFailed] = useState(false)
  // The newest callbacks, read by the loop without restarting it.
  const callbacks = useRef({ onSounding, onEnd, endS, marks, fadedHand })
  useEffect(() => {
    callbacks.current = { onSounding, onEnd, endS, marks, fadedHand }
  })
  // The newest notes. The Pixi app is made once per mount; a change of notes only rebuilds the tracker and the pool.
  const timedRef = useRef(timed)
  const rebuildRef = useRef<((next: TimedNotes) => void) | undefined>(undefined)
  useEffect(() => {
    timedRef.current = timed
    rebuildRef.current?.(timed)
  }, [timed])

  useEffect(() => {
    const wrap = wrapRef.current
    if (!wrap) return
    let cancelled = false
    let cleanup: (() => void) | undefined

    const start = async (): Promise<void> => {
      const app = new Application()
      try {
        await app.init({
          preference: 'webgl',
          backgroundAlpha: 0,
          antialias: true,
          autoDensity: true,
          resolution: window.devicePixelRatio || 1,
          width: Math.max(1, wrap.clientWidth),
          height: Math.max(1, wrap.clientHeight),
          autoStart: false,
          sharedTicker: false
        })
      } catch {
        try {
          app.destroy(true)
        } catch {
          /* it never started */
        }
        if (!cancelled) setFailed(true)
        return
      }
      if (cancelled) {
        app.destroy(true, { children: true })
        return
      }

      let theme = readTheme()
      if (theme === undefined) {
        app.destroy(true, { children: true })
        if (!cancelled) setFailed(true)
        return
      }
      let themeVersion = 0
      if (!fontInstalled) {
        BitmapFont.install({
          name: FONT_NAME,
          style: {
            fontFamily: theme.font,
            fontSize: FONT_BASE_PX,
            fontWeight: '700',
            fill: 0xffffff
          },
          chars: [['0', '9'], 'RL']
        })
        fontInstalled = true
      }
      if (!glyphsMeasured) {
        for (const c of LABEL_CHARS) {
          const probe = new BitmapText({
            text: c,
            style: { fontFamily: FONT_NAME, fontSize: FONT_BASE_PX }
          })
          glyphWidth[c.charCodeAt(0)] = probe.width
          probe.destroy()
        }
        glyphsMeasured = true
      }

      wrap.appendChild(app.canvas)
      const lines = new Graphics()
      const whiteLayer = new Container()
      const blackLayer = new Container()
      app.stage.addChild(lines, whiteLayer, blackLayer)

      // The notes drawn now. A change of notes goes through rebuild (below), never through a new app.
      let timed = timedRef.current
      let tracker = new SoundingTracker(timed)
      let notes = timed.notes
      let poolSize = 0
      let slots: Slot[] = []
      const buildPool = (n: number): void => {
        for (const s of slots) s.box.destroy({ children: true })
        poolSize = n
        slots = []
        for (let i = 0; i < poolSize; i++) {
          const box = new Container()
          const g = new Graphics()
          const label = new BitmapText({
            text: '',
            style: { fontFamily: FONT_NAME, fontSize: FONT_BASE_PX }
          })
          label.anchor.set(0.5, 1)
          box.addChild(g, label)
          box.visible = false
          whiteLayer.addChild(box)
          slots.push({
            box,
            g,
            label,
            note: null,
            seen: false,
            w: -1,
            h: -1,
            version: -1,
            black: 0,
            mark: undefined,
            faded: false
          })
        }
      }
      const ensurePool = (n: number): void => {
        if (n > poolSize) buildPool(n)
      }
      buildPool(maxVisible(timed))

      let width = Math.max(1, wrap.clientWidth)
      let height = Math.max(1, wrap.clientHeight)
      let linesDirty = true
      // The picture is drawn only when something changed: the song time moved, or a size or theme changed.
      let dirty = true
      let lastNowS = Number.NaN
      let lastMarksVersion = -1
      let lastFadedHand: Hand | undefined
      // Set when the faded hand changes, so the lit keys are worked out again even if the sounding notes did not change.
      let reemit = false
      // How many notes drawn in the last frame are faded (shown in data-faded for the tests).
      let fadedShown = 0

      const drawLines = (): void => {
        const unit = width / WHITE_KEYS
        lines.clear()
        for (let x = 2; x < WHITE_KEYS; x += 7) {
          // One faint line at every C (white keys 2, 9, 16, ...).
          lines.rect(Math.round(x * unit), 0, 1, height)
        }
        lines.fill({ color: theme!.line, alpha: 0.5 })
        linesDirty = false
      }

      // New notes: a new tracker and pool, and everything is drawn and reported again. The app stays.
      const rebuild = (next: TimedNotes): void => {
        if (next === timed) return
        timed = next
        notes = next.notes
        tracker = new SoundingTracker(next)
        buildPool(maxVisible(next))
        lastNowS = Number.NaN
        dirty = true
        reemit = true
      }
      rebuildRef.current = rebuild
      // The notes may have changed while the app was starting.
      rebuild(timedRef.current)

      const resize = (): void => {
        width = Math.max(1, wrap.clientWidth)
        height = Math.max(1, wrap.clientHeight)
        app.renderer.resolution = window.devicePixelRatio || 1
        app.renderer.resize(width, height)
        linesDirty = true
        themeVersion++ // sizes changed, so every note is redrawn once
        dirty = true
      }
      const resizeObserver = new ResizeObserver(resize)
      resizeObserver.observe(wrap)

      // The screen's pixel density can change (another monitor, zoom). Watch for it, then watch for the next change.
      let densityQuery: MediaQueryList | undefined
      const onDensity = (): void => {
        resize()
        watchDensity()
      }
      const watchDensity = (): void => {
        densityQuery?.removeEventListener('change', onDensity)
        densityQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
        densityQuery.addEventListener('change', onDensity, { once: true })
      }
      watchDensity()

      const themeObserver = new MutationObserver(() => {
        const next = readTheme()
        if (next === undefined) return
        theme = next
        themeVersion++
        linesDirty = true
        dirty = true
      })
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme']
      })

      // Draw one note's rectangle (and its label) into its slot. Only when something about it changed.
      const restyle = (s: Slot, n: NoteTiming, w: number, h: number, mark: NoteMark | undefined, faded: boolean): void => {
        const t = theme!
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
        const choice = chooseLabel(n.hand, n.finger, w, h, t.labels)
        const textColour = n.hand === 'right' ? t.rightText : t.leftText
        s.label.visible = choice.kind === 'label' && !faded
        // A faded note (not asked of Bar) is a plain faint block: the label, stripe and mark go too, so colour is never the only sign.
        if (faded) {
          s.label.text = ''
        } else if (choice.kind === 'stripe') {
          // No room for text: a full-height stripe on the hand's own edge (right hand right, left hand left).
          // It sits half a stripe in from the edge, so the note's own colour shows on both sides of it.
          const sw = Math.min(t.labels.inset, w / 3)
          const gap = sw / 2
          s.g.rect(choice.side === 'right' ? w - gap - sw : gap, 0, sw, h).fill(textColour)
        } else {
          s.label.text = choice.text
          s.label.style.fontSize = choice.size
          s.label.tint = textColour
          s.label.x = w / 2
          s.label.y = h - t.labels.inset
        }
        if (mark !== undefined && !faded) {
          // A check (hit) or a cross (missed) at the top of the note, below any label. Shape, not colour, tells them apart.
          const reserve = choice.kind === 'label' ? choice.size + t.labels.inset : 0
          // A short note shrinks the mark and its padding (markBox), so it still shows one when it has no room for a label.
          const box = markBox(w, h, reserve, t.labels, t.markMin)
          if (box !== undefined) {
            const { size, pad } = box
            const x0 = (w - size) / 2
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

      let frames = 0
      let ended = false
      // A small ring of (time, frames) to work out frames in the last second.
      const ringT = [performance.now(), performance.now()]
      const ringF = [0, 0]
      let ringAt = 0
      let lastStat = performance.now()
      let raf = 0

      const draw = (nowS: number): void => {
        if (linesDirty) drawLines()

        const from = visibleFrom(timed, nowS)
        const to = Math.max(from, visibleTo(timed, nowS, LOOKAHEAD_S))
        ensurePool(to - from)
        for (let i = 0; i < poolSize; i++) slots[i].seen = false
        const fadeHand = callbacks.current.fadedHand
        fadedShown = 0

        const unit = width / WHITE_KEYS
        const pps = height / LOOKAHEAD_S
        for (let i = from; i < to; i++) {
          const n = notes[i]
          if (n.endS <= nowS) continue
          if (n.pitch < 21 || n.pitch > 108) continue
          const s = slots[i % poolSize]
          const w = PITCH_W[n.pitch] * unit
          const h = (n.endS - n.startS) * pps
          const mark = callbacks.current.marks?.get(n.id)
          const faded = n.hand === fadeHand
          if (faded) fadedShown++
          if (s.note !== n || s.w !== w || s.h !== h || s.version !== themeVersion || s.mark !== mark || s.faded !== faded) {
            if (s.note !== n || s.black !== PITCH_BLACK[n.pitch]) {
              s.black = PITCH_BLACK[n.pitch]
              ;(s.black ? blackLayer : whiteLayer).addChild(s.box)
            }
            s.note = n
            restyle(s, n, w, h, mark, faded)
          }
          s.box.x = PITCH_X[n.pitch] * unit
          s.box.y = height - (n.startS - nowS) * pps - h
          s.box.visible = true
          s.seen = true
        }
        for (let i = 0; i < poolSize; i++) {
          if (!slots[i].seen && slots[i].box.visible) slots[i].box.visible = false
        }

        app.render()
        frames++
      }

      const frame = (): void => {
        raf = requestAnimationFrame(frame)
        const nowS = clock.nowSeconds()

        const marksVersion = callbacks.current.marks?.version ?? 0
        if (marksVersion !== lastMarksVersion) {
          lastMarksVersion = marksVersion
          dirty = true
        }
        // A change of the faded hand redraws the notes even when the song is not moving.
        if (callbacks.current.fadedHand !== lastFadedHand) {
          lastFadedHand = callbacks.current.fadedHand
          dirty = true
          reemit = true
        }
        if (nowS !== lastNowS || dirty) {
          lastNowS = nowS
          dirty = false
          if (tracker.update(nowS) || reemit) {
            reemit = false
            const fh = callbacks.current.fadedHand
            callbacks.current.onSounding(tracker.byPitch(fh), tracker.fingerByPitch(fh))
          }
          if (nowS < callbacks.current.endS) {
            ended = false
          } else if (clock.isPlaying && !ended) {
            ended = true
            callbacks.current.onEnd()
          }
          draw(nowS)
        }

        const t = performance.now()
        if (t - lastStat >= 500) {
          lastStat = t
          wrap.setAttribute('data-frames', String(frames))
          wrap.setAttribute('data-faded', String(fadedShown))
          const old = ringAt
          const dt = t - ringT[old]
          wrap.setAttribute('data-fps', String(dt > 0 ? Math.round(((frames - ringF[old]) / dt) * 1000) : 0))
          ringT[ringAt] = t
          ringF[ringAt] = frames
          ringAt = 1 - ringAt
        }
      }
      raf = requestAnimationFrame(frame)

      cleanup = () => {
        rebuildRef.current = undefined
        cancelAnimationFrame(raf)
        resizeObserver.disconnect()
        themeObserver.disconnect()
        densityQuery?.removeEventListener('change', onDensity)
        app.destroy(true, { children: true })
      }
    }

    void start()
    return () => {
      cancelled = true
      cleanup?.()
    }
  }, [clock])

  return (
    <div className={styles.wrap} ref={wrapRef} data-frames="0" data-fps="0" data-faded="0">
      {failed ? (
        <p className={styles.failed}>
          The falling notes could not start on this PC. Restart the app. You can still play and hear the piano.
        </p>
      ) : null}
    </div>
  )
}
