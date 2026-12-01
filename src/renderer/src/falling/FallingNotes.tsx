// The falling notes: one PixiJS (WebGL) canvas. It only draws. It never makes sound.
// Notes come from a pool of reusable Pixi objects, so a frame only moves, shows or hides them.
import { useEffect, useRef, useState } from 'react'
import { Application, Container, Graphics } from 'pixi.js'
// Pixi's own CSP-safe build of its shader code. Without it Pixi fails to start under our script-src 'self' rule (no eval).
import 'pixi.js/unsafe-eval'
import { keyboardLayout } from '../keyboard/layout'
import type { Finger, Hand } from '../../../shared/song/types'
import type { SongClock } from './clock'
import { gapsAbove } from './label'
import { drawNote, makeSlot, type Slot } from './drawNote'
import type { NoteMarks } from './noteMarks'
import { installLabelFont, readTheme } from './pixiSetup'
import { SoundingTracker } from './sounding'
import type { TimedNotes } from '../../../shared/timedNotes'
import { visibleFrom, visibleRange, visibleTo } from './visible'
import styles from './FallingNotes.module.css'

export const LOOKAHEAD_S = 3
const WHITE_KEYS = 52
// Where each pitch sits, in white-key units. Built once; the draw loop only reads it.
const PITCH_X = new Float64Array(128)
const PITCH_W = new Float64Array(128)
const PITCH_BLACK = new Uint8Array(128)
for (const k of keyboardLayout()) {
  PITCH_X[k.note] = k.x
  PITCH_W[k.note] = k.width
  PITCH_BLACK[k.note] = k.black ? 1 : 0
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
      installLabelFont(theme.font)

      wrap.appendChild(app.canvas)
      const lines = new Graphics()
      const whiteLayer = new Container()
      const blackLayer = new Container()
      app.stage.addChild(lines, whiteLayer, blackLayer)

      // The notes drawn now. A change of notes goes through rebuild (below), never through a new app.
      let timed = timedRef.current
      let tracker = new SoundingTracker(timed)
      let notes = timed.notes
      let gaps = gapsAbove(notes)
      let poolSize = 0
      let slots: Slot[] = []
      const buildPool = (n: number): void => {
        for (const s of slots) s.box.destroy({ children: true })
        poolSize = n
        slots = []
        for (let i = 0; i < poolSize; i++) {
          const slot = makeSlot()
          whiteLayer.addChild(slot.box)
          slots.push(slot)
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
        gaps = gapsAbove(notes)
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

      let frames = 0
      let ended = false
      // A small ring of (time, frames) to work out frames in the last second.
      const ringT = [performance.now(), performance.now()]
      const ringF = [0, 0]
      let ringAt = 0
      let lastStat = performance.now()
      // The time of the last frame, and the longest gap between two frames in the current 500 ms window.
      let lastFrameT = lastStat
      let maxGap = 0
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
            drawNote(s, n, w, h, mark, faded, theme!, themeVersion, gaps[i] * pps)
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
        if (t - lastFrameT > maxGap) maxGap = t - lastFrameT
        lastFrameT = t
        if (t - lastStat >= 500) {
          lastStat = t
          wrap.setAttribute('data-frames', String(frames))
          wrap.setAttribute('data-faded', String(fadedShown))
          const old = ringAt
          const dt = t - ringT[old]
          wrap.setAttribute('data-fps', String(dt > 0 ? Math.round(((frames - ringF[old]) / dt) * 1000) : 0))
          wrap.setAttribute('data-max-frame-ms', String(Math.round(maxGap)))
          maxGap = 0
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
    <div className={styles.wrap} ref={wrapRef} data-frames="0" data-fps="0" data-max-frame-ms="0" data-faded="0">
      {failed ? (
        <p className={styles.failed}>
          The falling notes could not start on this PC. Restart the app. You can still play and hear the piano.
        </p>
      ) : null}
    </div>
  )
}
