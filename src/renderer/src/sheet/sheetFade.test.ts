// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { fadeStaff, systemHeightPx, type SheetMeasure, type SheetNote } from './sheetFade'

function note(parent: Element, extra: { beams?: Element[]; ledger?: Element[] } = {}): { note: SheetNote; g: Element } {
  const g = document.createElement('div')
  parent.append(g)
  return {
    g,
    note: {
      getSVGGElement: () => g,
      getBeamSVGs: () => extra.beams ?? [],
      getLedgerLineSVGs: () => extra.ledger ?? []
    }
  }
}

function measure(notes: SheetNote[]): SheetMeasure {
  return { staffEntries: [{ graphicalVoiceEntries: [{ notes }] }] }
}

describe('fadeStaff', () => {
  it('marks every note of the left staff when the left hand is faded, and none of the right staff', () => {
    const host = document.createElement('div')
    const right = note(host)
    const left = note(host)
    fadeStaff(host, [[measure([right.note]), measure([left.note])]], 'left')
    expect(left.g.hasAttribute('data-faded')).toBe(true)
    expect(right.g.hasAttribute('data-faded')).toBe(false)
  })

  it('marks the right staff when the right hand is faded', () => {
    const host = document.createElement('div')
    const right = note(host)
    const left = note(host)
    fadeStaff(host, [[measure([right.note]), measure([left.note])]], 'right')
    expect(right.g.hasAttribute('data-faded')).toBe(true)
    expect(left.g.hasAttribute('data-faded')).toBe(false)
  })

  it('also marks the beams and ledger lines of a faded note', () => {
    const host = document.createElement('div')
    const beam = document.createElement('div')
    const ledger = document.createElement('div')
    host.append(beam, ledger)
    const left = note(host, { beams: [beam], ledger: [ledger] })
    fadeStaff(host, [[measure([]), measure([left.note])]], 'left')
    expect(beam.hasAttribute('data-faded')).toBe(true)
    expect(ledger.hasAttribute('data-faded')).toBe(true)
  })

  it('does not mark an element that sits inside an already marked one, so the fade is not applied twice', () => {
    const host = document.createElement('div')
    const left = note(host)
    const inner = document.createElement('div')
    left.g.append(inner)
    left.note.getBeamSVGs = () => [inner]
    fadeStaff(host, [[measure([]), measure([left.note])]], 'left')
    expect(left.g.hasAttribute('data-faded')).toBe(true)
    expect(inner.hasAttribute('data-faded')).toBe(false)
  })

  it('clears the marks when no hand is faded any more', () => {
    const host = document.createElement('div')
    const left = note(host)
    const list = [[measure([]), measure([left.note])]]
    fadeStaff(host, list, 'left')
    fadeStaff(host, list, undefined)
    expect(left.g.hasAttribute('data-faded')).toBe(false)
  })

  it('moves the marks when the faded hand changes', () => {
    const host = document.createElement('div')
    const right = note(host)
    const left = note(host)
    const list = [[measure([right.note]), measure([left.note])]]
    fadeStaff(host, list, 'left')
    fadeStaff(host, list, 'right')
    expect(left.g.hasAttribute('data-faded')).toBe(false)
    expect(right.g.hasAttribute('data-faded')).toBe(true)
  })
})

describe('systemHeightPx', () => {
  const sheet = (heights: number[]) => ({
    MusicPages: [{ MusicSystems: heights.map((height) => ({ PositionAndShape: { Size: { height } } })) }]
  })

  it('is the tallest system in pixels', () => {
    expect(systemHeightPx(sheet([12, 15, 14]), 10)).toBe(150)
  })

  it('is undefined when nothing is drawn', () => {
    expect(systemHeightPx(sheet([]), 10)).toBeUndefined()
    expect(systemHeightPx({ MusicPages: [] }, 10)).toBeUndefined()
  })
})
