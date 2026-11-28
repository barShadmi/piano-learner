// Screens that `npm run screens` saves. `hash` is the renderer route after '#/'.
// An empty hash means the normal start page.
export const screens: { name: string; hash: string }[] = [
  { name: 'library', hash: '' },
  { name: 'sound', hash: 'sound' },
  { name: 'latency', hash: 'latency' },
  { name: 'play', hash: 'play' },
  { name: 'scan', hash: 'scan' }
]
