import { ScreenTitle } from '../ShellSlots'
import page from '../styles/page.module.css'

export default function NotFound() {
  return (
    <main className={`${page.page} ${page.narrow}`}>
      <ScreenTitle>Screen not found</ScreenTitle>
      <div className={page.group}>
        <div className={`${page.row} ${page.stack}`}>
          <p className={page.big}>This screen does not exist yet.</p>
          <a href="#/" className="button">
            Back to your songs
          </a>
        </div>
      </div>
    </main>
  )
}
