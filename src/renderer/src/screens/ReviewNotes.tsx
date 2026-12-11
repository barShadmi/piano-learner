// The notes of the line shown, bar by bar, right hand first. The arrow keys move the selection inside the list.
import { lengthName, type MeasureGroup, type Sounding } from '../../../shared/review'
import styles from './Review.module.css'
import { chipLabel, scopeKey, type Namer, type Scope } from './reviewHelpers'

interface Props {
  groups: MeasureGroup[]
  name: Namer
  shown: Sounding | undefined
  selectedId: string | undefined
  /** The note that can be reached with Tab: the selected one, or the first. */
  firstTab: string | undefined
  listening: string | undefined
  isVideo: boolean
  onSelect: (id: string) => void
  onListen: (scope: Scope) => void
  onAdd: (measure: number) => void
  onListKey: (event: React.KeyboardEvent) => void
}

export default function ReviewNotes({ groups, name, shown, selectedId, firstTab, listening, isVideo, onSelect, onListen, onAdd, onListKey }: Props) {
  return (
    <>
      <h2 className={styles.heading}>Notes in this line</h2>
      <p className={styles.note}>
        ? = {isVideo ? 'the app' : 'Claude Code'} was not sure about this note.
        {isVideo ? ' Its start or its length may be a little off, so check it against the video.' : ''} C4 is middle C. A quarter note is 1 beat.
      </p>
      {/* The arrow keys move the selection inside this list. */}
      <div className={styles.bars} role="group" aria-label="Notes" onKeyDown={onListKey}>
        {groups.map((group) => (
          <section
            key={group.measure}
            className={styles.bar}
            aria-label={`Bar ${group.measure + 1}`}
            data-bar={group.measure}
            data-sounding={shown?.bar === group.measure ? 'true' : undefined}
          >
            <h3 className={styles.barTitle}>
              Bar {group.measure + 1}
              <span className={styles.soundMark} aria-hidden="true" data-sounding-mark="">
                ▶
              </span>
            </h3>
            {(['right', 'left'] as const).map((hand) => {
              const notes = hand === 'right' ? group.right : group.left
              return (
                <div key={hand} className={styles.row} data-hand={hand}>
                  <h4 className={styles.handTitle}>{hand === 'right' ? 'Right hand' : 'Left hand'}</h4>
                  <div className={styles.chips}>
                    {notes.length === 0 ? <span className={styles.none}>No notes</span> : null}
                    {notes.map((note) => {
                      const unsure = (note.confidence ?? 1) < 1
                      return (
                        <button
                          key={note.id}
                          type="button"
                          data-chip=""
                          data-note-id={note.id}
                          data-hand={note.hand}
                          data-unsure={unsure ? 'true' : undefined}
                          data-sounding={shown?.ids.includes(note.id) ? 'true' : undefined}
                          className={styles.chip}
                          aria-label={chipLabel(note, name)}
                          aria-pressed={note.id === selectedId}
                          tabIndex={note.id === firstTab ? 0 : -1}
                          onClick={() => onSelect(note.id)}
                        >
                          <span className={styles.soundMark} aria-hidden="true" data-sounding-mark="">
                            ▶
                          </span>
                          <span className={styles.chipName}>{name(note.pitch, note.id)}</span>
                          <span className={styles.chipLength}>{lengthName(note.duration)}</span>
                          {note.finger !== undefined ? <span className={styles.chipLength}>finger {note.finger}</span> : null}
                          {unsure ? <span className={styles.unsure}>?</span> : null}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )
            })}
            <div className={styles.controls}>
              <button
                type="button"
                className="button button-secondary"
                aria-label={`Listen to this bar, bar ${group.measure + 1}`}
                aria-pressed={listening === scopeKey({ bar: group.measure })}
                onClick={() => onListen({ bar: group.measure })}
              >
                Listen to this bar
              </button>
              <button
                type="button"
                className="button button-secondary"
                aria-label={`Add a note, bar ${group.measure + 1}`}
                data-add-measure={group.measure}
                onClick={() => onAdd(group.measure)}
              >
                Add a note
              </button>
            </div>
          </section>
        ))}
      </div>
    </>
  )
}
