// The steps of the two ways a song gets into the library, in one place: the chips on the screens (FlowSteps) and the
// "Step 3 of 5" on the Library cards use these lists, so their numbers always agree.
import type { ScanStep } from '../../../shared/scans'

export type Step = { id: string; word: string }

// The steps of the two ways a song gets into the library. Every one of them ends at the review screen.
export const FLOWS = {
  scan: [
    { id: 'pages', word: 'Pages' },
    { id: 'clean', word: 'Clean up' },
    { id: 'lines', word: 'Lines' },
    { id: 'read', word: 'Read' },
    { id: 'review', word: 'Check' }
  ],
  video: [
    { id: 'video', word: 'Video' },
    { id: 'mark', word: 'Mark the keys' },
    { id: 'read', word: 'Read' },
    { id: 'review', word: 'Check' }
  ]
} as const satisfies Record<string, readonly Step[]>


export type Flow = keyof typeof FLOWS

/** The number (1 to 5) of the furthest step a saved scan reached, as the chips number it. Clean up is never the furthest step a scan has reached (it is saved as pages), but it counts in the numbering. */
export function scanStepNumber(step: ScanStep): number {
  const id = step === 'check' ? 'review' : step
  return FLOWS.scan.findIndex((s) => s.id === id) + 1
}
