import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = readFileSync(join(__dirname, 'VideoCalibrate.module.css'), 'utf8')

function rule(selector: string): string {
  const start = css.indexOf(`${selector} {`)
  if (start < 0) throw new Error(`no rule for ${selector}`)
  return css.slice(start, css.indexOf('}', start))
}

describe('the key help box in the calibration screen', () => {
  it('flows in the page, so it can never cover the sentence about a wrong key range', () => {
    expect(rule('.help')).not.toContain('position: absolute')
    expect(rule('.help')).not.toContain('z-index')
  })

  it('takes a full row of its own when it is open', () => {
    expect(rule('.details[open]')).toContain('flex: 1 0 100%')
    expect(rule('.names')).toContain('flex-wrap: nowrap')
    expect(rule('.names:has(> .details[open])')).toContain('flex-wrap: wrap')
  })
})
