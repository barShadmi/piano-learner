import { useEffect, useState } from 'react'
import { UPDATES_NOT_INSTALLED, updateWords, type UpdateStatus } from '../../../shared/updates'
import page from '../styles/page.module.css'
import styles from './UpdatesBox.module.css'

// The Updates box on the Sound screen, with the other settings. It says in plain words whether a new version is
// there, lets Bar check now, and restarts into a downloaded version only when he presses the button.
export default function UpdatesBox() {
  const [status, setStatus] = useState<UpdateStatus>({ state: 'notChecked' })
  const [packaged, setPackaged] = useState(false)

  useEffect(() => {
    const updates = window.pianoLearner?.updates
    if (!updates) return
    let gone = false
    const stop = updates.onStatus((next) => setStatus(next))
    void updates
      .status()
      .then((info) => {
        if (gone) return
        setPackaged(info.packaged)
        setStatus(info.status)
      })
      .catch(() => {
        if (!gone) setStatus({ state: 'error' })
      })
    return () => {
      gone = true
      stop()
    }
  }, [])

  const waiting = status.state === 'checking' || status.state === 'downloading' || status.state === 'ready'
  return (
    <section className={page.section} aria-labelledby="updates-title">
      <h2 className={page.sectionTitle} id="updates-title">
        Updates
      </h2>
      <div className={page.group}>
        <div className={page.row}>
          <p className={`${page.note} ${page.rowText}`} role="status">
            {packaged ? updateWords(status) : UPDATES_NOT_INSTALLED}
          </p>
          {packaged ? (
            <div className={styles.row}>
              {status.state === 'ready' ? (
                <button type="button" className={`button ${styles.action}`} onClick={() => void window.pianoLearner.updates.install()}>
                  Restart and update
                </button>
              ) : null}
              <button
                type="button"
                className={`button button-secondary ${page.soft} ${styles.action}`}
                aria-disabled={waiting}
                onClick={() => {
                  if (!waiting) void window.pianoLearner.updates.check()
                }}
              >
                Check for updates
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  )
}
