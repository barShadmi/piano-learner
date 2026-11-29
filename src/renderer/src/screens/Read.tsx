import { useEffect, useRef, useState } from 'react'
import {
  READING_NOT_STARTED,
  READING_NO_LINES,
  countUnsure,
  lineStatusText,
  readingText,
  type LineState,
  type ScanProgress,
  type ScanResultFile,
  type ScannerCheckReply
} from '../../../shared/scans'
import styles from './Read.module.css'

const PLAN_NOTE =
  'Reading uses your Claude plan. Each line takes about a minute. A 6-page song takes about 20 minutes. You can leave this screen open.'
const CHECK_FAILED: ScannerCheckReply = { status: 'unknown', text: 'Claude Code could not be checked. Try again.' }

type Check = { phase: 'checking' } | { phase: 'done'; reply: ScannerCheckReply }

const keyOf = (page: number, line: number): string => `${page}:${line}`

// What an earlier run saved, as a state for each line.
function statesFrom(result: ScanResultFile | null): Map<string, LineState> {
  const states = new Map<string, LineState>()
  for (const entry of result?.lines ?? []) {
    states.set(
      keyOf(entry.page, entry.line),
      entry.status === 'ok' && entry.reading
        ? {
            kind: 'ok',
            unsure: countUnsure(entry.reading),
            problems: entry.problemCounts?.bars ?? 0,
            unusual: entry.problemCounts?.unusual ?? 0,
            swapped: entry.problemCounts?.swapped ?? false
          }
        : { kind: 'failed', error: entry.error ?? 'Claude Code did not give a reading.' }
    )
  }
  return states
}

export default function Read({ scanId }: { scanId: string }) {
  const [check, setCheck] = useState<Check>({ phase: 'checking' })
  // How many lines each page has (from the lines screen), and what is known about each line.
  const [pageLines, setPageLines] = useState<number[]>([])
  const [loaded, setLoaded] = useState(false)
  const [states, setStates] = useState<Map<string, LineState>>(new Map())
  const [running, setRunning] = useState(false)
  // The line Claude is reading now, and "line 3 of 24".
  const [reading, setReading] = useState<string | null>(null)
  const [position, setPosition] = useState<{ position: number; total: number } | null>(null)
  // The last thing to say: a refused start, "Stopping…", or how the run ended. Empty means "say the check".
  const [message, setMessage] = useState('')
  const alive = useRef(true)

  // Asks the main process whether Claude Code is installed and signed in, and shows the answer.
  const showCheck = async (): Promise<void> => {
    let reply = CHECK_FAILED
    try {
      reply = await window.pianoLearner.scanner.check()
    } catch (error) {
      console.error('Claude Code could not be checked:', error)
    }
    if (alive.current) setCheck({ phase: 'done', reply })
  }

  const checkAgain = (): void => {
    setCheck({ phase: 'checking' })
    void showCheck()
  }

  // The lines, what was read before, and the check. The progress listener is set first so no event is missed.
  useEffect(() => {
    alive.current = true
    const stopListening = window.pianoLearner.scanner.onProgress((event: ScanProgress) => {
      if (event.scanId !== scanId) return
      if (event.type === 'line') {
        setRunning(true)
        setReading(keyOf(event.page, event.line))
        setPosition({ position: event.position, total: event.total })
      } else if (event.type === 'result') {
        setStates((old) => {
          const next = new Map(old)
          next.set(
            keyOf(event.page, event.line),
            event.status === 'ok'
              ? { kind: 'ok', unsure: event.unsure, problems: event.problems, unusual: event.unusual, swapped: event.swapped }
              : { kind: 'failed', error: event.error ?? 'Claude Code did not give a reading.' }
          )
          return next
        })
        setReading((old) => (old === keyOf(event.page, event.line) ? null : old))
      } else {
        setRunning(false)
        setReading(null)
        setPosition(null)
        setMessage(event.message)
      }
    })
    void (async () => {
      try {
        const [listed, result] = await Promise.all([
          window.pianoLearner.scans.lines(scanId),
          window.pianoLearner.scanner.result(scanId)
        ])
        if (!alive.current) return
        if (listed.ok) setPageLines(listed.pages.map((boxes) => boxes.length))
        if (result.ok) {
          setStates((old) => (old.size > 0 ? old : statesFrom(result.result)))
          if (result.running) setRunning(true)
          if (result.current) {
            setReading(keyOf(result.current.page, result.current.line))
            setPosition({ position: result.current.position, total: result.current.total })
          }
        }
      } catch (error) {
        console.error('The lines could not be loaded:', error)
      }
      if (alive.current) setLoaded(true)
    })()
    void showCheck()
    return () => {
      alive.current = false
      stopListening()
    }
  }, [scanId])

  const lines = pageLines.flatMap((count, p) => Array.from({ length: count }, (_, l) => ({ page: p + 1, line: l + 1 })))
  const total = lines.length
  const stateOf = (page: number, line: number): LineState => {
    if (running && reading === keyOf(page, line)) return { kind: 'reading' }
    return states.get(keyOf(page, line)) ?? { kind: 'waiting' }
  }
  const kinds = lines.map((l) => stateOf(l.page, l.line).kind)
  const done = kinds.filter((k) => k === 'ok').length
  const failed = kinds.filter((k) => k === 'failed').length
  const waiting = kinds.filter((k) => k === 'waiting').length
  const ready = check.phase === 'done' && check.reply.status === 'ready'
  const canStart = ready && !running && waiting > 0
  const canRedo = ready && !running && failed > 0

  const start = async (redo: boolean): Promise<void> => {
    if (redo ? !canRedo : !canStart) return
    setMessage('')
    setRunning(true)
    setPosition(null)
    try {
      const reply = redo
        ? await window.pianoLearner.scanner.start(scanId, true)
        : await window.pianoLearner.scanner.start(scanId)
      if (!reply.ok && alive.current) {
        setRunning(false)
        setMessage(reply.error)
      }
    } catch (error) {
      console.error('Reading could not be started:', error)
      if (alive.current) {
        setRunning(false)
        setMessage(READING_NOT_STARTED)
      }
    }
  }

  const stop = async (): Promise<void> => {
    setMessage('Stopping…')
    try {
      await window.pianoLearner.scanner.stop()
    } catch (error) {
      console.error('Reading could not be stopped:', error)
    }
  }

  const doneText = `${done} of ${total} lines read${failed > 0 ? `, ${failed} could not be read` : ''}`
  const checkText = check.phase === 'checking' ? 'Checking Claude Code…' : check.reply.text

  return (
    <main className={styles.screen}>
      <div className={styles.header}>
        <h1 className={styles.title} id="read-title">
          Read the music
        </h1>
        <div className={styles.actions}>
          <a href={`#/scan/${scanId}/lines`} className="button button-secondary">
            Back to the lines
          </a>
          {done > 0 ? (
            <a href={`#/scan/${scanId}/review`} className="button">
              Next: check the notes
            </a>
          ) : null}
        </div>
      </div>
      <p className={styles.status} role="status">
        {message || checkText}
      </p>
      <section className={styles.panel} aria-labelledby="read-title">
        <div className={styles.claude}>
          {check.phase === 'done' && !ready && check.reply.path ? (
            <details>
              <summary className={`${styles.note} ${styles.summary}`}>Details</summary>
              <p className={styles.note}>Claude Code found at: {check.reply.path}</p>
            </details>
          ) : null}
          {check.phase === 'done' && !ready ? (
            <button type="button" className="button button-secondary" onClick={checkAgain}>
              Try again
            </button>
          ) : null}
        </div>
        <p className={styles.note}>{PLAN_NOTE}</p>
        {!loaded ? (
          <p className={styles.note}>Opening the lines…</p>
        ) : total === 0 ? (
          <p className={styles.note}>{READING_NO_LINES}</p>
        ) : (
          <>
            <p className={styles.note}>
              This scan has {total} {total === 1 ? 'line' : 'lines'}.
            </p>
            <div className={styles.controls}>
              {!running && waiting === 0 ? null : (
                <button
                  type="button"
                  className="button"
                  aria-disabled={!canStart}
                  onClick={() => void start(false)}
                >
                  Start reading
                </button>
              )}
              {running ? (
                <button type="button" className="button button-secondary" onClick={() => void stop()}>
                  Stop
                </button>
              ) : null}
              {!running && failed > 0 ? (
                <button
                  type="button"
                  className="button button-secondary"
                  aria-disabled={!canRedo}
                  onClick={() => void start(true)}
                >
                  Try failed lines again
                </button>
              ) : null}
            </div>
            <div className={styles.progress}>
              <div
                className={styles.track}
                role="progressbar"
                aria-label="Reading progress"
                aria-valuemin={0}
                aria-valuemax={total}
                aria-valuenow={done}
                aria-valuetext={doneText}
              >
                <div className={styles.fill} style={{ width: `${(done / total) * 100}%` }} />
              </div>
              <p className={styles.progressText} aria-live="polite">
                {running
                  ? position
                    ? readingText(position.position, position.total)
                    : 'Starting…'
                  : doneText}
              </p>
            </div>
            <ol className={styles.list}>
              {lines.map(({ page, line }) => {
                const state = stateOf(page, line)
                return (
                  <li key={keyOf(page, line)} className={styles.item} data-state={state.kind}>
                    <span className={styles.name}>{`Page ${page}, line ${line}`}</span>
                    <span className={styles.state}>{lineStatusText(state)}</span>
                  </li>
                )
              })}
            </ol>
          </>
        )}
      </section>
    </main>
  )
}
