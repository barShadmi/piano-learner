import type { Screen } from './routes'

// On a route change the app moves focus to the new screen's h1, unless the focus is already where it should stay:
// inside the screen (main), or on a sidebar link that only chose another filter of the Library.
// The sidebar button and the toolbar are not the screen: from there the focus moves, so a screen reader hears the new one.
export function keepsFocus(active: Element | null, sameScreen: boolean, screen: Screen): boolean {
  if (!active) return false
  if (document.querySelector('main')?.contains(active)) return true
  return sameScreen && screen === 'library' && active.closest('nav') !== null
}
