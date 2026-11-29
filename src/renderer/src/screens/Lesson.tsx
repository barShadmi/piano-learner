export default function Lesson({ lessonId }: { lessonId: string }) {
  return (
    <main data-lesson={lessonId}>
      <h1>Lesson</h1>
      <a href="#/" className="button">
        Back to your songs
      </a>
    </main>
  )
}
