// Turns a song made from a video into a review draft: the same kind of draft a scan gives, with one
// "line" for every four bars (there is no sheet picture, so the lines only group the bars for the review screen).
// Pure TypeScript: no screen code and no Node APIs.
import { draftFromSong, type Draft, type LineSpan } from './review'
import type { Song } from './song'

const BARS_PER_LINE = 4

/** One span for every four bars, on page 1, with line numbers from 1. */
export function spansForBars(song: Song): LineSpan[] {
  const spans: LineSpan[] = []
  const bars = song.measures.length
  for (let first = 0; first < bars; first += BARS_PER_LINE) {
    const last = Math.min(first + BARS_PER_LINE, bars) - 1
    const end = song.measures[last]
    spans.push({
      page: 1,
      line: spans.length + 1,
      startBeat: song.measures[first].start,
      endBeat: end.start + end.timeSignature.beats * (4 / end.timeSignature.beatUnit),
      firstMeasure: first,
      lastMeasure: last
    })
  }
  return spans
}

export function draftFromVideoSong(song: Song): Draft {
  return draftFromSong(song, spansForBars(song))
}
