import { useState } from 'react'

// The key of the screen that has just come in, or undefined until the route first changes (so the first load does not animate).
// It stays the same while the same screen redraws, so new data never plays the entrance again. It is set during the render
// in which the screen changes, so the new screen is never drawn once without it.
export function useRouteEnter(screen: string): string | undefined {
  const [seen, setSeen] = useState(screen)
  const [key, setKey] = useState<string | undefined>(undefined)
  if (seen !== screen) {
    setSeen(screen)
    setKey(screen)
    return screen
  }
  return key
}
