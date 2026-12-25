// @vitest-environment jsdom
// The stars of a finished run in the two result layouts: the card (Falling notes) and the short row (sheet layouts).
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { scoreRun, type RunResult, type RunScore, type ScoreMode } from '../../../shared/score'
import { ResultCard, ResultRow } from './ScoreBlock'
import styles from './Play.module.css'

/** A finished run with the given percents. Play along: `pitch` right and `timing` on time. Learn: `pitch` right first time. */
function runFor(mode: ScoreMode, pitch: number, timing: number): RunScore {
  const run: RunScore =
    mode === 'learn'
      ? { mode, total: 100, hit: 100, pitchPercent: pitch, firstTry: pitch, onTime: 100, early: 0, late: 0, wrong: 0, tempoPercent: 100 }
      : { mode, total: 100, hit: pitch, pitchPercent: pitch, onTime: Math.round((timing * pitch) / 100), early: 0, late: 0, wrong: 0, tempoPercent: 100, timingPercent: timing }
  return run
}

/** The inputs that pick each star count: Play along needs timing too; Learn ignores it. */
const CASES: Array<{ mode: ScoreMode; stars: 0 | 1 | 2 | 3; pitch: number; timing: number }> = [
  { mode: 'watch', stars: 3, pitch: 96, timing: 85 },
  { mode: 'watch', stars: 2, pitch: 90, timing: 65 },
  { mode: 'watch', stars: 1, pitch: 75, timing: 50 },
  { mode: 'watch', stars: 0, pitch: 50, timing: 20 },
  { mode: 'learn', stars: 3, pitch: 96, timing: 0 },
  { mode: 'learn', stars: 2, pitch: 85, timing: 0 },
  { mode: 'learn', stars: 1, pitch: 65, timing: 0 },
  { mode: 'learn', stars: 0, pitch: 40, timing: 0 }
]

function resultOf(mode: ScoreMode, pitch: number, timing: number): RunResult {
  return {
    score: runFor(mode, pitch, timing),
    best: undefined,
    isNew: false,
    hands: 'both',
    stepNote: undefined,
    otherHandDone: false,
    auto: true,
    slips: undefined
  }
}

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
})

describe.each(['card', 'row'] as const)('stars in the %s layout', (layout) => {
  const render = async (mode: ScoreMode, pitch: number, timing: number): Promise<void> => {
    const result = resultOf(mode, pitch, timing)
    await act(async () => {
      root.render(layout === 'card' ? <ResultCard result={result} songTitle="Canon" /> : <ResultRow result={result} />)
    })
  }

  it.each(CASES)('$mode with $stars stars: the words are shown and the filled stars match', async ({ mode, stars, pitch, timing }) => {
    await render(mode, pitch, timing)
    const block = host.querySelector('[data-stars]')
    if (stars === 0) {
      expect(block).toBeNull()
      expect(host.textContent).not.toMatch(/stars?\b/i)
      return
    }
    expect(block).not.toBeNull()
    // The words are real text, outside every aria-hidden picture.
    expect(block!.querySelector('[data-stars-words]')?.textContent).toBe(`${stars} of 3 stars`)
    expect(block!.querySelector('[data-stars-words]')?.closest('[aria-hidden="true"]')).toBeNull()
    // The glyphs are hidden from screen readers, and three of them are drawn: the earned ones filled, the rest outlined.
    expect(block!.querySelector('[data-star-glyphs]')?.getAttribute('aria-hidden')).toBe('true')
    const glyphs = [...block!.querySelectorAll('[data-star]')]
    expect(glyphs).toHaveLength(3)
    expect(glyphs.filter((g) => g.getAttribute('data-star') === 'filled')).toHaveLength(stars)
    expect(glyphs.filter((g) => g.getAttribute('data-star') === 'outline')).toHaveLength(3 - stars)
  })
})

describe('stars in the card', () => {
  it('sit in the card, not inside the hidden figures,', async () => {
    await act(async () => {
      root.render(<ResultCard result={resultOf('watch', 96, 85)} songTitle="Canon" />)
    })
    const block = host.querySelector('[data-stars]')!
    expect(block.closest('[data-result-card]')).not.toBeNull()
    expect(block.closest('[data-figure]')).toBeNull()
    expect(block.closest('[aria-hidden="true"]')).toBeNull()
  })
})

describe('stars on the title line of the card', () => {
  it('sit beside the title in the same line, not in a row of their own under the ring', async () => {
    await act(async () => {
      root.render(<ResultCard result={resultOf('watch', 96, 85)} songTitle="Canon" />)
    })
    const block = host.querySelector('[data-stars]')!
    const title = host.querySelector('[data-result-title]')!
    expect(block.parentElement).toBe(title.parentElement)
    expect(block.closest('[data-figure]')).toBeNull()
    expect(host.querySelector('[data-figure-col]')).not.toBeNull()
    expect(host.querySelector('[data-figure-col]')!.contains(block)).toBe(false)
  })
})

describe('stars in the row', () => {
  it('keep the exact line text of the row (the stars are not in the lines)', async () => {
    await act(async () => {
      root.render(<ResultRow result={resultOf('learn', 96, 0)} />)
    })
    expect(host.querySelector('[data-stars]')).not.toBeNull()
    const lines = [...host.querySelectorAll('[data-row-line]')].map((el) => el.textContent)
    expect(lines[0]).toBe('96% right first time')
    expect(host.querySelector('[data-stars]')!.closest('[data-row-line]')).toBeNull()
    expect(host.querySelector('[data-stars]')!.closest('[aria-hidden="true"]')).toBeNull()
  })

  it('show only the star shapes beside the line: the words are real text, visually hidden, so the line keeps its room', async () => {
    await act(async () => {
      root.render(<ResultRow result={resultOf('learn', 96, 0)} />)
    })
    const words = host.querySelector('[data-stars-words]')!
    expect(words.textContent).toBe('3 of 3 stars')
    expect(words.className).toContain(styles.visuallyHidden)
    expect(host.querySelectorAll('[data-star]')).toHaveLength(3)
  })
})

// The helper above builds the scores by hand; this checks a score from scoreRun gets the same stars.
describe('a real run score', () => {
  it('a real Learn run of 96% first time shows 3 stars', async () => {
    const run = scoreRun({ total: 25, hit: 25, onTime: 25, early: 0, late: 0, missed: 0, wrong: 1, waiting: 0, firstTry: 24 }, 'learn', 100)!
    await act(async () => {
      root.render(<ResultRow result={{ ...resultOf('learn', 0, 0), score: run }} />)
    })
    expect(host.querySelector('[data-stars-words]')?.textContent).toBe('3 of 3 stars')
  })
})
