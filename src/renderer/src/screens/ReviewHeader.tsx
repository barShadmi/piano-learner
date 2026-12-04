import BackLink from './BackLink'
import styles from './Review.module.css'

// The title of the screen with the way back. Every state of the screen (loading, empty, ready) shows the same one.
export default function ReviewHeader({ back }: { back: { to: string; label: string } }) {
  return (
    <div className={styles.header}>
      <h1 className={styles.title} id="review-title">
        Check the notes
      </h1>
      <div className={styles.actions}>
        <BackLink to={back.to}>{back.label}</BackLink>
      </div>
    </div>
  )
}
