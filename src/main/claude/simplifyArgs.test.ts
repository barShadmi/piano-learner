import { describe, expect, it } from 'vitest'
import { SIMPLIFY_SCHEMA } from '../../shared/simplify'
import { buildSimplifyArgs } from './simplifyArgs'

const schema = JSON.stringify(SIMPLIFY_SCHEMA)

describe('buildSimplifyArgs', () => {
  it('gives the fixed argument list: no tools at all, no allowed tools', () => {
    expect(buildSimplifyArgs({ schema, model: 'opus' })).toEqual([
      '-p',
      '--output-format',
      'json',
      '--json-schema',
      schema,
      '--tools',
      '',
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

  it('never gives Claude a tool or a permission to use one', () => {
    const args = buildSimplifyArgs({ schema, model: 'sonnet' })
    expect(args[args.indexOf('--tools') + 1]).toBe('')
    expect(args).not.toContain('--allowedTools')
    expect(args).not.toContain('Read')
    expect(args).not.toContain('bypassPermissions')
  })

  it('refuses a model name with odd characters', () => {
    for (const bad of ['', 'op us', 'opus;x', '--x', '$(x)', 'a"b']) {
      expect(() => buildSimplifyArgs({ schema, model: bad }), bad).toThrow(/model/i)
    }
  })

  it('refuses a schema that is not JSON', () => {
    expect(() => buildSimplifyArgs({ schema: 'nope', model: 'opus' })).toThrow(/schema/i)
  })
})
