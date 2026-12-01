// The sheet view: the song as printed music, with a cursor that follows the song clock.
// It only draws. It never makes sound and never drives the clock.
import { memo, useEffect, useRef, useState } from 'react'
import type { OpenSheetMusicDisplay } from 'opensheetmusicdisplay'
import { songToMusicXml } from '../../../shared/song/toMusicXml'
import type { Hand, Song } from '../../../shared/song/types'
import type { SongClock } from '../falling/clock'
import { useLatest } from '../useLatest'
import { fadeStaff, systemHeightPx, type SheetMeasureList, type SheetPages } from './sheetFade'
import { barAtBeat, barWindow, firstStepOfBar, nextBarWindow, type BarWindow } from './barWindow'
import { beatAtSeconds, planCursor, stepAtBeat } from './cursorSteps'
import styles from './SheetView.module.css'

// One OSMD with the host it draws into: the one on screen, or the hidden spare that gets the next window.
type Slot = {
  host: HTMLDivElement
  osmd: OpenSheetMusicDisplay
  /** The bars drawn (undefined: all of them). */
  drawn?: BarWindow
  /** The cursor step the drawing starts on. */
  base: number
  fade?: (hand: Hand | undefined) => void
  px?: number
}

type Status = 'drawing' | 'ready' | 'failed'

// Wait this long after the last size change before drawing again.
const RESIZE_DELAY_MS = 250

const readToken = (name: string): string => getComputedStyle(document.documentElement).getPropertyValue(name).trim()

const prefersReducedMotion = (): boolean =>
  typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

// The host that is not on screen. visibility:hidden already takes it out of the reading order; aria-hidden and inert say so
// outright (its old SVG stays in the page, so it can be reused when the song loops back, and removing it would cost time in the tick).
const markHidden = (el: HTMLElement): void => {
  el.setAttribute('data-spare', '')
  el.setAttribute('aria-hidden', 'true')
  el.setAttribute('inert', '')
}
const markVisible = (el: HTMLElement): void => {
  el.removeAttribute('data-spare')
  el.removeAttribute('aria-hidden')
  el.removeAttribute('inert')
}

// Idle time: the browser's requestIdleCallback (at most 1 s of waiting), or a short timer where there is none.
const whenIdle = (f: () => void): number =>
  typeof requestIdleCallback === 'function' ? requestIdleCallback(f, { timeout: 1000 }) : window.setTimeout(f, 50)
const cancelIdle = (handle: number): void => {
  if (typeof cancelIdleCallback === 'function') cancelIdleCallback(handle)
  else clearTimeout(handle)
}

// OSMD draws one unit as this many pixels at zoom 1.
const OSMD_UNIT_PX = 10

type Props = {
  song: Song
  clock: SongClock
  /** The hand Bar does not practise: its staff is drawn faded. Undefined draws both staves in full. */
  fadedHand?: Hand
  /** Called after each drawing with the height in pixels of the tallest system (one grand staff with its notes). */
  onSystemHeight?: (px: number) => void
}

function SheetView({ song, clock, fadedHand, onSystemHeight }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const hostRef = useRef<HTMLDivElement>(null)
  const [status, setStatus] = useState<Status>('drawing')
  const latest = useLatest({ onSystemHeight, fadedHand })
  // Fades one staff of the current drawing. Set when a drawing is ready, so a change of hands does not draw again.
  const fadeRef = useRef<((hand: Hand | undefined) => void) | undefined>(undefined)
  // Changes when the width or the theme changes, so the music is drawn again.
  const [layoutKey, setLayoutKey] = useState('')

  // Watch the width (debounced) and the theme.
  useEffect(() => {
    const wrap = wrapRef.current
    if (!wrap) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const update = (): void => {
      setLayoutKey(`${Math.round(wrap.clientWidth)}|${document.documentElement.dataset.theme ?? ''}`)
    }
    update()
    const later = (): void => {
      clearTimeout(timer)
      timer = setTimeout(update, RESIZE_DELAY_MS)
    }
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(later) : undefined
    resize?.observe(wrap)
    const theme = new MutationObserver(later)
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => {
      clearTimeout(timer)
      resize?.disconnect()
      theme.disconnect()
    }
  }, [])

  useEffect(() => {
    const host = hostRef.current
    const wrap = wrapRef.current
    if (!host || !wrap || layoutKey === '') return
    let cancelled = false
    let raf = 0
    let idleHandle: number | undefined
    let loadHandle: number | undefined
    // The second host: the next window is drawn into it while it is hidden, and it is swapped in at the boundary.
    let spareHost: HTMLDivElement | undefined
    const slots: Slot[] = []
    // Start clean: an earlier run may have swapped and left its marks on this host.
    markVisible(host)
    setStatus('drawing')

    // The wrap's rectangle is read again only after it may have changed (a resize or any scroll), not on every cursor step.
    let wrapBox: DOMRect | undefined
    const forgetBox = (): void => {
      wrapBox = undefined
    }
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(forgetBox) : undefined
    resize?.observe(wrap)
    window.addEventListener('scroll', forgetBox, { capture: true, passive: true })
    window.addEventListener('resize', forgetBox, { passive: true })

    const run = async (): Promise<void> => {
      try {
        const { OpenSheetMusicDisplay: Osmd } = await import('opensheetmusicdisplay')
        if (cancelled) return
        const made = songToMusicXml(song)
        const { xml, onsets, barStarts } = made
        const totalBars = barStarts.length
        const ink = readToken('--text')
        const make = async (where: HTMLDivElement): Promise<Slot> => {
          const instance = new Osmd(where, {
            backend: 'svg',
            autoResize: false,
            drawTitle: false,
            drawSubtitle: false,
            drawComposer: false,
            drawPartNames: false,
            followCursor: false,
            defaultColorMusic: ink,
            cursorsOptions: [{ type: 0, color: readToken('--accent'), alpha: 0.2, follow: false }]
          })
          const slot: Slot = { host: where, osmd: instance, base: 0 }
          slots.push(slot)
          // OSMD leaves about 50 px empty above the first line; the screen has room for two lines without it.
          instance.EngravingRules.PageTopMargin = 0
          instance.EngravingRules.PageTopMarginNarrow = 0
          // After a render OSMD puts the cursor back where it was, which is outside a window. The view places it itself.
          instance.EngravingRules.RestoreCursorAfterRerender = false
          await instance.load(xml)
          return slot
        }
        // Draws `range` (undefined: every bar) into the slot. This is the slow part (render), so it never runs in the tick
        // when the window was drawn ahead.
        const draw = (slot: Slot, range: BarWindow | undefined): void => {
          const instance = slot.osmd
          slot.drawn = range
          if (range) {
            // OSMD numbers the bars from 1.
            instance.setOptions({ drawFromMeasureNumber: range.from + 1, drawUpToMeasureNumber: range.to + 1 })
            slot.base = firstStepOfBar(onsets, barStarts[range.from] ?? 0)
          }
          instance.render()
          const sheet = instance.GraphicSheet as unknown as (SheetPages & { MeasureList: SheetMeasureList }) | undefined
          slot.fade = undefined
          slot.px = undefined
          if (sheet) {
            slot.fade = (hand: Hand | undefined): void => fadeStaff(slot.host, sheet.MeasureList, hand)
            slot.px = systemHeightPx(sheet, OSMD_UNIT_PX * (instance.zoom || 1))
          }
        }
        // The slot on screen takes over the fade and the height report.
        const present = (slot: Slot): void => {
          fadeRef.current = slot.fade
          if (slot.px !== undefined) latest.current.onSystemHeight?.(slot.px)
          slot.fade?.(latest.current.fadedHand)
        }
        const barAt = (beat: number): number => barAtBeat(barStarts, beat)
        const startBeat = beatAtSeconds(song, clock.nowSeconds())
        let front = await make(host)
        if (cancelled) return
        draw(front, barWindow(barAt(startBeat), totalBars))
        present(front)
        const cursor = (): OpenSheetMusicDisplay['cursor'] => front.osmd.cursor
        // A window starts the cursor on its first bar; the loop below steps it to the clock position.
        if (front.drawn) cursor().reset()
        cursor().show()
        setStatus('ready')

        const last = Math.max(0, onsets.length - 1)
        // The step the cursor is on (counted from the first step of the song, not of the drawing). A new drawing starts on its base.
        let current = front.base
        const keepInView = (): void => {
          const el = cursor().cursorElement
          if (!el) return
          wrapBox ??= wrap.getBoundingClientRect()
          const box = wrapBox
          const at = el.getBoundingClientRect()
          const margin = at.height
          let top: number | undefined
          if (at.bottom + margin > box.bottom) top = wrap.scrollTop + (at.top - box.top) - margin
          else if (at.top - margin < box.top) top = wrap.scrollTop + (at.top - box.top) - margin
          if (top !== undefined) wrap.scrollTo({ top: Math.max(0, top), behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
        }

        // Drawing ahead: a few bars before the window changes, the next window is drawn in idle time into the hidden host.
        let spare: Slot | undefined
        let busy = false
        const key = (w: BarWindow): string => `${w.from}-${w.to}`
        // The second OSMD loads the song in idle time soon after the first drawing, so the load never lands near a boundary.
        let spareReady: Promise<void> | undefined
        const ensureSpare = (): Promise<void> => {
          spareReady ??= (async () => {
            const div = document.createElement('div')
            div.className = styles.host
            markHidden(div)
            wrap.append(div)
            spareHost = div
            spare = await make(div)
          })()
          return spareReady
        }
        const drawAhead = async (range: BarWindow): Promise<void> => {
          try {
            await ensureSpare()
            if (cancelled || !spare) return
            draw(spare, range)
          } catch {
            // The window is then drawn on the spot, as before.
          } finally {
            busy = false
          }
        }
        const planAhead = (bar: number): void => {
          const next = nextBarWindow(bar, totalBars)
          if (!next || busy || bar < next.drawFromBar || !front.drawn) return
          if (spare?.drawn && key(spare.drawn) === key(next.window)) return
          busy = true
          idleHandle = whenIdle(() => {
            idleHandle = undefined
            if (cancelled) return
            void drawAhead(next.window)
          })
        }
        // Swaps the drawing that was made ahead onto the screen. The old one becomes the spare.
        const swapIn = (next: Slot): void => {
          markVisible(next.host)
          markHidden(front.host)
          const old = front
          front = next
          spare = old
          present(front)
        }

        if (front.drawn) {
          loadHandle = whenIdle(() => {
            loadHandle = undefined
            if (!cancelled) void ensureSpare().catch(() => undefined)
          })
        }

        const tick = (): void => {
          const beat = beatAtSeconds(song, clock.nowSeconds())
          const target = Math.min(stepAtBeat(onsets, beat), last)
          const bar = barAt(beat)
          const wanted = barWindow(bar, totalBars)
          if (wanted && (wanted.from !== front.drawn?.from || wanted.to !== front.drawn?.to)) {
            // The cursor left the bars that are drawn. Use the window drawn ahead when it is the one needed; otherwise draw it now.
            if (spare?.drawn && key(spare.drawn) === key(wanted)) swapIn(spare)
            else {
              draw(front, wanted)
              present(front)
            }
            cursor().reset()
            cursor().show()
            for (let i = front.base; i < target; i++) cursor().next()
            current = target
            wrap.scrollTop = 0
            keepInView()
          } else if (target !== current) {
            // Steps are counted from the first step of the drawing (base).
            const plan = planCursor(current - front.base, target - front.base)
            if (plan.reset) cursor().reset()
            for (let i = 0; i < plan.advance; i++) cursor().next()
            current = target
            keepInView()
          }
          planAhead(bar)
          raf = requestAnimationFrame(tick)
        }
        raf = requestAnimationFrame(tick)
      } catch {
        if (!cancelled) setStatus('failed')
      }
    }
    void run()

    return () => {
      cancelled = true
      fadeRef.current = undefined
      cancelAnimationFrame(raf)
      if (idleHandle !== undefined) cancelIdle(idleHandle)
      if (loadHandle !== undefined) cancelIdle(loadHandle)
      resize?.disconnect()
      window.removeEventListener('scroll', forgetBox, { capture: true })
      window.removeEventListener('resize', forgetBox)
      for (const slot of slots) {
        // clear() leaves the cursor picture on the page, so it is removed first. Otherwise every redraw adds one more.
        try {
          slot.osmd.cursor?.Dispose()
        } catch {
          // Nothing to remove.
        }
        try {
          slot.osmd.clear()
        } catch {
          // Nothing to clear.
        }
      }
      host.replaceChildren()
      markVisible(host)
      spareHost?.remove()
    }
  }, [song, clock, layoutKey, latest])

  // The other hand's staff is faded. It runs again when a drawing is ready, because a new drawing has no marks.
  useEffect(() => {
    if (status === 'ready') fadeRef.current?.(fadedHand)
  }, [fadedHand, status])

  return (
    <div
      className={styles.wrap}
      ref={wrapRef}
      data-sheet={status}
      tabIndex={0}
      role="region"
      aria-label="Sheet music"
      aria-busy={status === 'drawing'}
    >
      {status === 'drawing' ? (
        <p className={styles.message}>
          Drawing the music...
        </p>
      ) : null}
      {status === 'failed' ? (
        <p className={styles.message} role="alert">
          The music could not be drawn.
        </p>
      ) : null}
      <div className={styles.host} ref={hostRef} />
    </div>
  )
}

export default memo(SheetView)
