import { describe, expect, it } from 'vitest'
import { BAD_REQUEST } from './scans'
import { SIMPLIFY_SONG_NOT_FOUND, checkSimplifyStart } from './simplifyRun'

const ID = '6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6'

describe('checkSimplifyStart', () => {
  it('accepts a song id and nothing else is taken from the request', () => {
    expect(checkSimplifyStart({ songId: ID })).toEqual({ ok: true, songId: ID })
    expect(checkSimplifyStart({ songId: ID, path: '/etc', text: 'x', model: 'opus' })).toEqual({
      ok: true,
      songId: ID
    })
  })

  it('refuses an id that is not a UUID, so no path can get through', () => {
    for (const bad of ['', 'x', '../x', `${ID}/..`, ID.toUpperCase(), 5, null, undefined, {}]) {
      expect(checkSimplifyStart({ songId: bad }), String(bad)).toEqual({
        ok: false,
        error: SIMPLIFY_SONG_NOT_FOUND
      })
    }
  })

  it('refuses a request that is not an object', () => {
    for (const bad of [undefined, null, 'x', 5, [], [ID]]) {
      expect(checkSimplifyStart(bad)).toEqual({ ok: false, error: BAD_REQUEST })
    }
  })
})
