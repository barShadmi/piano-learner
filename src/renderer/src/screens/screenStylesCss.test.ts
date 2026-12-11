import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// CSS cannot run in unit tests, so these check the rules in the files; the e2e and the screenshots check the pixels.
const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const files = {
  page: read('../styles/page.module.css'),
  bar: read('./ScreenBar.module.css'),
  lessons: read('./Lessons.module.css'),
  lesson: read('./Lesson.module.css'),
  progress: read('./Progress.module.css'),
  replay: read('./Replay.module.css'),
  settings: read('./SoundSettings.module.css'),
  updates: read('./UpdatesBox.module.css'),
  latency: read('./Latency.module.css'),
  library: read('./Library.module.css'),
  flow: read('./flow.module.css'),
  calibrate: read('./VideoCalibrate.module.css'),
  base: read('../../styles/base.css')
}
const rule = (css: string, selector: string): string => {
  const start = css.indexOf(`\n${selector} {`)
  expect(start, selector).toBeGreaterThanOrEqual(0)
  return css.slice(start, css.indexOf('}', start) + 1)
}

describe('the grouped look (page.module.css)', () => {
  it('draws a group as a white card, radius 3, with a hairline and no shadow', () => {
    const group = rule(files.page, '.group')
    expect(group).toMatch(/background:\s*var\(--surface\)/)
    expect(group).toMatch(/border:\s*1px solid var\(--border\)/)
    expect(group).toMatch(/border-radius:\s*var\(--radius-3\)/)
    expect(group).not.toMatch(/shadow/)
  })
  it('separates rows with a hairline and keeps each at least 52 px high', () => {
    expect(rule(files.page, '.row + .row')).toMatch(/border-top:\s*1px solid var\(--border\)/)
    expect(rule(files.page, '.row')).toMatch(/min-height:\s*calc\(var\(--space-7\) \+ var\(--space-1\)\)/)
  })
  it('sets section headings at the headline size, semibold', () => {
    expect(rule(files.page, '.sectionTitle')).toMatch(/font-size:\s*var\(--text-lg\)[\s\S]*font-weight:\s*600/)
    expect(rule(files.page, '.title')).toMatch(/font-size:\s*var\(--text-lg\)[\s\S]*font-weight:\s*600/)
  })
  it('keeps soft buttons, selects and the switch row at least 44 px', () => {
    expect(rule(files.page, 'button.soft,\na.soft')).toMatch(/min-height:\s*44px/)
    expect(rule(files.page, '.select')).toMatch(/min-height:\s*44px/)
  })
  it('styles the select itself: no native arrow, the raised fill, a chevron drawn in the muted text token', () => {
    const select = rule(files.page, '.select')
    expect(select).toMatch(/appearance:\s*none/)
    expect(select).toMatch(/background-color:\s*var\(--surface-raised\)/)
    expect(select).toMatch(/background-image:[^;]*var\(--text-muted\)/)
    expect(select).toMatch(/padding:[^;]*var\(--space-6\) var\(--space-2\) var\(--space-3\)/)
  })
  it('draws the switch from a native checkbox: ink track when on, a knob that moves, a ring for forced colours', () => {
    expect(rule(files.page, '.switch')).toMatch(/appearance:\s*none/)
    expect(rule(files.page, '.switch:checked')).toMatch(/background:\s*var\(--accent\)/)
    expect(rule(files.page, '.switch:checked::before')).toMatch(/transform:\s*translateX/)
    expect(files.page).toMatch(/@media \(forced-colors: active\)[\s\S]*\.switch/)
  })
  it('keeps the settings column 720 px wide at most', () => {
    expect(rule(files.page, '.narrow')).toMatch(/max-width:\s*calc\(var\(--space-9\) \* 7\.5\)/)
  })
})

describe('the toolbar of Lesson and Replay (ScreenBar.module.css)', () => {
  it('has a hairline under it and a back arrow that is a 44 px hit area', () => {
    expect(rule(files.bar, '.bar')).toMatch(/border-bottom:\s*1px solid var\(--border\)/)
    expect(rule(files.bar, '.back')).toMatch(/width:\s*44px[\s\S]*height:\s*44px/)
  })
  it('sets the title like Play: headline size, semibold', () => {
    expect(rule(files.bar, '.title')).toMatch(/font-size:\s*var\(--text-lg\)[\s\S]*font-weight:\s*600/)
  })
})

describe('the screens', () => {
  it('Progress keeps the chart in ink with a hairline grid, on the sunken field', () => {
    expect(rule(files.progress, '.line')).toMatch(/stroke:\s*var\(--accent\)/)
    expect(rule(files.progress, '.grid')).toMatch(/stroke:\s*var\(--border\)/)
    expect(rule(files.progress, '.chart')).toMatch(/background:\s*var\(--surface-sunken\)/)
  })
  it('Progress makes Show the numbers a 44 px row', () => {
    expect(rule(files.progress, '.summary')).toMatch(/min-height:\s*44px/)
  })
  it('Replay lists the mistakes as one group of rows with hairlines', () => {
    expect(rule(files.replay, '.markList')).toMatch(/border-radius:\s*var\(--radius-3\)/)
    expect(rule(files.replay, '.markList li + li')).toMatch(/border-top:\s*1px solid var\(--border\)/)
    expect(rule(files.replay, '.markButton')).toMatch(/min-height:\s*44px/)
  })
  it('Lesson puts its buttons on the card colour, so the soft buttons stand out', () => {
    expect(rule(files.lesson, '.actions')).toMatch(/background:\s*var\(--surface\)/)
  })
  it('a soft button that is off drops to regular weight and muted words', () => {
    expect(rule(files.page, "button.soft[aria-disabled='true'],\nbutton.soft:disabled")).toMatch(/font-weight:\s*400[\s\S]*color:\s*var\(--text-muted\)/)
  })
  it('Lesson puts its buttons in a footer under a hairline', () => {
    expect(rule(files.lesson, '.actions')).toMatch(/border-top:\s*1px solid var\(--border\)/)
    expect(rule(files.lesson, '.panel')).toMatch(/border-radius:\s*var\(--radius-3\)/)
  })
})

describe('no loose colours or sizes', () => {
  it('writes no colour values in any of these files', () => {
    for (const [name, css] of Object.entries(files)) expect(css, name).not.toMatch(/#[0-9a-f]{3,6}\b|rgba?\(/i)
  })
  it('uses no radius or font size that is not a token', () => {
    for (const [name, css] of Object.entries(files)) {
      expect(css, name).not.toMatch(/border-radius:\s*\d+px/)
      expect(css, name).not.toMatch(/font-size:\s*\d+px/)
    }
  })
})

describe('one weight, one soft button, one segmented control', () => {
  it('draws every .button semibold', () => {
    expect(rule(files.base, '.button')).toMatch(/font-weight:\s*600/)
  })
  it('has the segmented control once, in page.module.css: ink when chosen, semibold always, and no dot', () => {
    expect(files.page).toMatch(/\n\.segmented\s*\{/)
    expect(rule(files.page, '.segment')).toMatch(/font-weight:\s*600/)
    expect(rule(files.page, '.segment')).toMatch(/min-height:\s*44px/)
    expect(rule(files.page, '.segmentOn')).toMatch(/background:\s*var\(--accent\)/)
    expect(files.page).not.toContain('●')
    for (const name of ['library', 'flow', 'replay', 'calibrate'] as const) {
      expect(files[name], name).not.toMatch(/\.segmented\s*\{/)
      expect(files[name], name).not.toMatch(/\.segment(On)?\s*\{/)
      expect(files[name], name).not.toContain('●')
    }
  })
  it('has the soft button once (.soft in page.module.css), not again in the Library', () => {
    expect(files.library).not.toContain('softButton')
  })
  it('has no dead rules for swatches or separators', () => {
    expect(files.calibrate).not.toMatch(/\.swatches\b/)
    expect(files.calibrate).not.toMatch(/\.sep\b/)
  })
})
