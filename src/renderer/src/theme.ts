export type Theme = 'light' | 'dark'

// What the user chose. 'auto' follows the Windows setting (and is stored as no value at all).
export type ThemePreference = 'auto' | 'light' | 'dark'

const THEME_KEY = 'theme'

// A stored 'light' or 'dark' wins. Anything else (null, or an invalid value)
// falls back to the system preference.
export function getInitialTheme(stored: string | null, prefersDark: boolean): Theme {
  if (stored === 'light' || stored === 'dark') return stored
  return prefersDark ? 'dark' : 'light'
}

// The saved choice. Nothing saved, an invalid value, or unreadable storage all mean 'auto'.
export function readPreference(): ThemePreference {
  try {
    const stored = window.localStorage.getItem(THEME_KEY)
    return stored === 'light' || stored === 'dark' ? stored : 'auto'
  } catch {
    return 'auto'
  }
}

// Saves the choice. 'auto' removes the key, so the system preference is followed again.
export function savePreference(preference: ThemePreference): void {
  try {
    if (preference === 'auto') window.localStorage.removeItem(THEME_KEY)
    else window.localStorage.setItem(THEME_KEY, preference)
  } catch {
    // Not remembered; the theme still changes for this run.
  }
}

export function resolveTheme(preference: ThemePreference, prefersDark: boolean): Theme {
  if (preference === 'auto') return prefersDark ? 'dark' : 'light'
  return preference
}

export function systemPrefersDark(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches
}

// While the theme switches, data-theme-changing is on the page for one frame and base.css turns every transition off,
// so the colours change at once and do not fade through the old ones.
export function applyTheme(theme: Theme): void {
  const root = document.documentElement
  root.dataset.theme = theme
  root.setAttribute('data-theme-changing', '')
  requestAnimationFrame(() => requestAnimationFrame(() => root.removeAttribute('data-theme-changing')))
}

// Saves the choice and shows the theme it resolves to now.
export function setPreference(preference: ThemePreference): void {
  savePreference(preference)
  applyTheme(resolveTheme(preference, systemPrefersDark()))
}
