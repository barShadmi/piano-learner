// Screens that `npm run screens` saves. `hash` is the renderer route after '#/'.
// An empty hash means the normal start page.
export const screens: { name: string; hash: string }[] = [
  { name: 'library', hash: '' },
  { name: 'sound', hash: 'sound' },
  { name: 'latency', hash: 'latency' },
  { name: 'play', hash: 'play' },
  { name: 'scan', hash: 'scan' },
  { name: 'clean', hash: 'scan/6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6/clean' },
  { name: 'lines', hash: 'scan/6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6/lines' },
  { name: 'read', hash: 'scan/6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6/read' },
  { name: 'lessons', hash: 'lessons' },
  { name: 'progress', hash: 'progress' },
  { name: 'lesson', hash: 'lessons/middle-c' }
]
