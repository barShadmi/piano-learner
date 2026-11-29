// What the falling notes should show on each song note: hit (a check) or missed (a cross).
// A plain object the matching writes to and the Pixi draw loop reads, so a mark never needs a React render.

export type NoteMark = 'hit' | 'missed'

export class NoteMarks {
  private readonly marks = new Map<string, NoteMark>()
  /** Goes up whenever a mark is set or cleared, so the drawing knows to redraw. */
  version = 0

  get(id: string): NoteMark | undefined {
    return this.marks.get(id)
  }

  set(id: string, mark: NoteMark): void {
    if (this.marks.get(id) === mark) return
    this.marks.set(id, mark)
    this.version++
  }

  clear(): void {
    if (this.marks.size === 0) return
    this.marks.clear()
    this.version++
  }
}
