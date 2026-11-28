import { describe, expect, it } from 'vitest'
import { chooseTitle, titleFromFileName } from './title'

describe('song titles', () => {
  it('tidies a file name', () => {
    expect(titleFromFileName('C:\\Music\\Fur_Elise (1).mid')).toBe('Fur Elise')
    expect(titleFromFileName('/a/Canon in D.musicxml')).toBe('Canon in D')
    expect(titleFromFileName('Song.musicxml.xml')).toBe('Song')
    expect(titleFromFileName('.mid')).toBe('Imported song')
  })
  it('skips names a program made up', () => {
    expect(chooseTitle(['Untitled score', 'Track 1', 'Piano'], 'Fur_Elise.mid')).toBe('Fur Elise')
    expect(chooseTitle(['  ', undefined, 'Moonlight Sonata'], 'x.mid')).toBe('Moonlight Sonata')
  })
  it('cuts very long names', () => {
    expect(chooseTitle(['a'.repeat(300)], 'x.mid').length).toBeLessThanOrEqual(200)
  })
})

describe('numbered defaults', () => {
  it('skips Untitled 1', () => {
    expect(chooseTitle(['Untitled-1', 'Untitled song 2'], 'Tune.mid')).toBe('Tune')
    expect(chooseTitle(['Right Hand', 'Staff 1'], 'Tune.mid')).toBe('Tune')
  })
})
