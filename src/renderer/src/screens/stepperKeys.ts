// What the arrow keys, Home and End do on a stepper (the bars in Loop and Fingers, the speed). Plain functions, so they can be tested.
import { nearestTempo, TEMPO_STEPS } from '../../../shared/tempo'

/**
 * What a key does on a bar stepper: left and down go back, right and up go forward, Home the first bar, End the last.
 * Returns the bar to go to, or undefined when the key is not a stepper key or it would do nothing at that end.
 */
export function stepperKeyTarget(key: string, value: number, last: number): number | undefined {
  let target: number
  if (key === 'ArrowLeft' || key === 'ArrowDown') target = value - 1
  else if (key === 'ArrowRight' || key === 'ArrowUp') target = value + 1
  else if (key === 'Home') target = 1
  else if (key === 'End') target = last
  else return undefined
  const clamped = Math.min(Math.max(1, target), last)
  return clamped === value ? undefined : clamped
}

/** The same keys on the Speed stepper: the speed to go to (slower, faster, slowest, fastest), or undefined when nothing changes. */
export function speedKeyTarget(key: string, percent: number): number | undefined {
  const index = TEMPO_STEPS.indexOf(nearestTempo(percent) as (typeof TEMPO_STEPS)[number]) + 1
  const target = stepperKeyTarget(key, index, TEMPO_STEPS.length)
  return target === undefined ? undefined : TEMPO_STEPS[target - 1]
}

/** True for the keys a stepper handles, so the page does not scroll on them. */
export function isStepperKey(key: string): boolean {
  return key.startsWith('Arrow') || key === 'Home' || key === 'End'
}
