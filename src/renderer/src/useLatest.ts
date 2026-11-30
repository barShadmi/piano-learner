import { useEffect, useRef, type MutableRefObject } from 'react'

/**
 * A ref that always holds the newest value, for timers and listeners that must not restart on every change.
 * It is set in an effect, not during the render, because the lint rules forbid writing a ref while rendering.
 */
export function useLatest<T>(value: T): MutableRefObject<T> {
  const ref = useRef(value)
  useEffect(() => {
    ref.current = value
  })
  return ref
}
