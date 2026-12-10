import page from '../styles/page.module.css'

// The "go back" link at the top of a screen. One look everywhere, so Bar always finds it in the same place.
export default function BackLink({ to, children }: { to: string; children: string }) {
  return (
    <a href={to} className={`button button-secondary ${page.soft}`}>
      {children}
    </a>
  )
}
