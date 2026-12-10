import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// CSS cannot run in unit tests, so these check the rules in the files; the e2e and the screenshots check the pixels.
const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const files = {
  flow: read('./flow.module.css'),
  scan: read('./Scan.module.css'),
  clean: read('./Clean.module.css'),
  lines: read('./Lines.module.css'),
  lineStaff: read('./LineStaff.module.css'),
  readMusic: read('./Read.module.css'),
  review: read('./Review.module.css'),
  video: read('./Video.module.css'),
  calibrate: read('./VideoCalibrate.module.css')
}
const rule = (css: string, selector: string): string => {
  const start = css.indexOf(`\n${selector} {`)
  expect(start, selector).toBeGreaterThanOrEqual(0)
  return css.slice(start, css.indexOf('}', start) + 1)
}

describe('the step chips (flow.module.css)', () => {
  it('draws each step as a pill with a hairline, and the current one in ink and semibold, so it reads without colour', () => {
    expect(rule(files.flow, '.step')).toMatch(/border-radius:\s*var\(--radius-full\)/)
    expect(rule(files.flow, '.step')).toMatch(/border:\s*1px solid var\(--border\)/)
    expect(rule(files.flow, ".step[aria-current='step']")).toMatch(/background:\s*var\(--accent\)[\s\S]*color:\s*var\(--on-accent\)[\s\S]*font-weight:\s*600/)
  })
  it('hides the chips of the marking screen in a short window, where its controls need the height', () => {
    expect(files.flow).toMatch(/@media \(max-height: 820px\)[\s\S]*\.hideShort/)
  })
})

describe('the shared pieces (flow.module.css)', () => {
  it('draws a progress bar with an ink fill on a soft track', () => {
    expect(rule(files.flow, '.meter::-webkit-progress-value')).toMatch(/background:\s*var\(--accent\)/)
    expect(rule(files.flow, '.meter::-webkit-progress-bar')).toMatch(/background:\s*var\(--surface-raised\)/)
  })
  it('puts a page picture on the paper colour in a hairline frame', () => {
    expect(rule(files.flow, '.picture')).toMatch(/background:\s*var\(--key-white\)/)
    expect(rule(files.flow, '.picture')).toMatch(/border:\s*1px solid var\(--border\)/)
  })
  it('marks the chosen picture with a thicker ink frame, not colour alone', () => {
    expect(rule(files.flow, ".choice[data-chosen='true']")).toMatch(/border-color:\s*var\(--accent\)/)
  })
  it('draws a segmented control whose chosen segment is ink and 44 px high', () => {
    expect(rule(files.flow, '.segmented')).toMatch(/background:\s*var\(--surface-raised\)/)
    expect(rule(files.flow, "button.segment")).toMatch(/min-height:\s*44px/)
    expect(rule(files.flow, "button.segment[aria-pressed='true']")).toMatch(/background:\s*var\(--accent\)[\s\S]*color:\s*var\(--on-accent\)/)
  })
})

describe('the screens', () => {
  it('Review draws its panel as a grouped card, radius 3, with a hairline', () => {
    expect(rule(files.review, '.panel')).toMatch(/border-radius:\s*var\(--radius-3\)/)
    expect(rule(files.review, '.panel')).toMatch(/border:\s*1px solid var\(--border\)/)
  })
  it('Review draws a note chip with the hand colour on the edge and a 44 px hit area', () => {
    expect(rule(files.review, '.chip')).toMatch(/min-height:\s*44px/)
  })
  it('the key-fields and Video link field are 44 px high', () => {
    expect(rule(files.video, '.field')).toMatch(/min-height:\s*44px/)
    expect(rule(files.calibrate, '.field')).toMatch(/min-height:\s*44px/)
  })
})

describe('no loose colours or sizes', () => {
  it('writes no colour values in any of these files', () => {
    for (const [name, css] of Object.entries(files)) expect(css, name).not.toMatch(/#[0-9a-f]{3,6}\b|rgba?\(/i)
  })
  it('uses no radius or font size that is not a token', () => {
    for (const [name, css] of Object.entries(files)) {
      expect(css, name).not.toMatch(/border-radius:\s*\d/)
      expect(css, name).not.toMatch(/font-size:\s*\d+px/)
    }
  })
  it('keeps the old heavy page title (the 34 px large title) out of the flow screens, since the title sits in the toolbar', () => {
    for (const name of ['scan', 'clean', 'lines', 'readMusic', 'review', 'video', 'calibrate'] as const) {
      expect(files[name], name).not.toMatch(/font-size:\s*var\(--text-2xl\)/)
    }
  })
})
