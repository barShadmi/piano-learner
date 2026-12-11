export type Theme = 'light' | 'dark'

// A stored 'light' or 'dark' wins. Anything else (null, or an invalid value)
// falls back to the system preference.
export function getInitialTheme(stored: string | null, prefersDark: boolean): Theme {
  if (stored === 'light' || stored === 'dark') return stored
  return prefersDark ? 'dark' : 'light'
}

// While the theme switches, data-theme-changing is on the page for one frame and base.css turns every transition off,
// so the colours change at once and do not fade through the old ones.
export function applyTheme(theme: Theme): void {
  const root = document.documentElement
  root.dataset.theme = theme
  root.setAttribute('data-theme-changing', '')
  requestAnimationFrame(() => requestAnimationFrame(() => root.removeAttribute('data-theme-changing')))
}
