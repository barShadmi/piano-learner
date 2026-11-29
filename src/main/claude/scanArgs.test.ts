import { describe, expect, it } from 'vitest'
import { buildScanArgs } from './scanArgs'

const schema = '{"type":"object"}'

describe('buildScanArgs', () => {
  it('gives the fixed argument list for one line scan', () => {
    expect(buildScanArgs({ schema, model: 'opus' })).toEqual([
      '-p',
      '--output-format',
      'json',
      '--json-schema',
      schema,
      '--tools',
      'Read',
      '--allowedTools',
      'Read(./line.png)',
      '--permission-mode',
      'dontAsk',
      '--no-session-persistence',
      '--strict-mcp-config',
      '--disable-slash-commands',
      '--setting-sources',
      'project',
      '--model',
      'opus'
    ])
  })

  it('never carries a prompt or a picture path', () => {
    const joined = buildScanArgs({ schema, model: 'sonnet' }).join(' ')
    expect(joined).not.toMatch(/line-\d/)
  })

  it('refuses a model name with odd characters', () => {
    for (const bad of ['', 'op us', 'opus;x', '--x', '$(x)', 'a"b']) {
      expect(() => buildScanArgs({ schema, model: bad }), bad).toThrow(/model/i)
    }
  })

  it('refuses a schema that is not JSON', () => {
    expect(() => buildScanArgs({ schema: 'nope', model: 'opus' })).toThrow(/schema/i)
  })
})
