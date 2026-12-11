import { useEffect, useSyncExternalStore } from 'react'
import { applyTheme, readPreference, resolveTheme, setPreference, type ThemePreference } from './theme'

// One choice for the whole window. Every control reads the same saved value (localStorage, through readPreference),
// and a change tells all of them at once, so the sidebar and Sound & Delay never disagree.
const subscribers = new Set<() => void>()

function subscribe(onChange: () => void): () => void {
  subscribers.add(onChange)
  return () => {
    subscribers.delete(onChange)
  }
}

function choose(next: ThemePreference): void {
  setPreference(next)
  subscribers.forEach((onChange) => onChange())
}

// The window's appearance choice. While it is 'auto', the theme follows the system setting as it changes.
// A forced theme (the screenshot script) wins, so the system does not change it then.
export function usePreference(): [ThemePreference, (preference: ThemePreference) => void] {
  const preference = useSyncExternalStore(subscribe, readPreference)

  useEffect(() => {
    if (preference !== 'auto') return
    if (window.pianoLearner?.forcedTheme) return
    if (typeof window.matchMedia !== 'function') return
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    // Checks the shared choice now, not the one this control had when it mounted, so a stale control cannot
    // override an explicit Light or Dark.
    const follow = (): void => {
      if (readPreference() !== 'auto') return
      applyTheme(resolveTheme('auto', query.matches))
    }
    query.addEventListener('change', follow)
    return () => query.removeEventListener('change', follow)
  }, [preference])

  return [preference, choose]
}
