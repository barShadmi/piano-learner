// Song -> MusicXML text, so the sheet view can draw any song (scanned, imported or edited).
// Pure code: strings in, strings out. No DOM and no Node APIs, so it runs in any process.
//
// Layout: one piano part with two staves. Staff 1 (treble) is the right hand, voices 1-4.
// Staff 2 (bass) is the left hand, voices 5-8. Time is counted in ticks of 1/48 beat
// (<divisions>48</divisions>), so every start and length is a whole number of ticks.
import type { Finger, Hand, Song, TimeSignature } from './types'

const DIVISIONS = 48
const VOICES_PER_HAND = 4
const FIRST_VOICE: Record<Hand, number> = { right: 1, left: 5 }
const STAFF: Record<Hand, number> = { right: 1, left: 2 }
// Stops a broken song from making a huge document.
const MAX_BARS = 20000

export interface MusicXmlResult {
  xml: string
  /** Every beat where a note or rest entry starts, ascending, no repeats. */
  onsets: number[]
  /** Where each bar of the document starts, in beats (one per measure, in order). */
  barStarts: number[]
  /** Notes left out because more than four overlapped in one hand (or they lay past the bar limit). */
  dropped: number
}

// ---------- note values ----------

interface Value {
  ticks: number
  type: string
  dots: number
  /** A triplet value: three in the time of two. */
  triplet: boolean
}

const BASES: [string, number][] = [
  ['whole', 192],
  ['half', 96],
  ['quarter', 48],
  ['eighth', 24],
  ['16th', 12],
  ['32nd', 6],
  ['64th', 3]
]

// Plain, dotted and double-dotted values that fit whole ticks, plus the three simple triplets
// (16th = 8 ticks, eighth = 16, quarter = 32). Longest first.
const VALUES: Value[] = [
  ...BASES.flatMap(([type, base]) =>
    [0, 1, 2]
      .map((dots) => ({ ticks: base * (2 - 2 ** -dots), type, dots, triplet: false }))
      .filter((v) => Number.isInteger(v.ticks))
  ),
  { ticks: 32, type: 'quarter', dots: 0, triplet: true },
  { ticks: 16, type: 'eighth', dots: 0, triplet: true },
  { ticks: 8, type: '16th', dots: 0, triplet: true }
].sort((a, b) => b.ticks - a.ticks)

// best[n] = fewest pieces that add up to n ticks (then fewest triplets), or Infinity if impossible.
// Only 1, 2, 4, 5, 7, 10 and 13 ticks cannot be made.
const DP_MAX = 1536
const BIG = 100000
const cost: number[] = [0]
for (let n = 1; n <= DP_MAX; n++) {
  let best = Infinity
  for (const v of VALUES) if (v.ticks <= n) best = Math.min(best, cost[n - v.ticks] + BIG + (v.triplet ? 1 : 0))
  cost.push(best)
}

const reachable = (n: number): boolean => n <= DP_MAX && Number.isFinite(cost[n])

/** Cuts a reachable length into note values: fewest pieces, then fewest triplets, longest first. */
function splitLength(length: number): Value[] {
  const out: Value[] = []
  let left = length
  while (left > DP_MAX) {
    out.push(VALUES[0])
    left -= VALUES[0].ticks
  }
  while (left > 0) {
    const v = VALUES.find((x) => x.ticks <= left && cost[left - x.ticks] + BIG + (x.triplet ? 1 : 0) === cost[left])
    if (!v) break
    out.push(v)
    left -= v.ticks
  }
  return out
}

/** The length to write for `length` ticks. A rest never gets longer; a note takes the nearest value (ties go up). */
function fitLength(length: number, isRest: boolean): number {
  if (length > DP_MAX || reachable(length)) return length
  let best = 0
  for (let c = 3; c <= length + 3; c++) {
    if (!reachable(c) || (isRest && c > length)) continue
    if (best === 0 || Math.abs(c - length) <= Math.abs(best - length)) best = c
  }
  return best
}

// ---------- text ----------

function validXmlChar(cp: number): boolean {
  return (
    cp === 0x9 ||
    cp === 0xa ||
    cp === 0xd ||
    (cp >= 0x20 && cp <= 0xd7ff) ||
    (cp >= 0xe000 && cp <= 0xfffd) ||
    (cp >= 0x10000 && cp <= 0x10ffff)
  )
}

/** Escapes text for use inside an element or attribute, and drops characters XML does not allow. */
function esc(text: string): string {
  let out = ''
  for (const ch of text) {
    if (!validXmlChar(ch.codePointAt(0) ?? 0)) continue
    out +=
      ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '"' ? '&quot;' : ch === "'" ? '&apos;' : ch
  }
  return out
}

const SHARP_SPELLING: Record<number, [string, number]> = {
  0: ['C', 0],
  1: ['C', 1],
  2: ['D', 0],
  3: ['D', 1],
  4: ['E', 0],
  5: ['F', 0],
  6: ['F', 1],
  7: ['G', 0],
  8: ['G', 1],
  9: ['A', 0],
  10: ['A', 1],
  11: ['B', 0]
}
const FLAT_SPELLING: Record<number, [string, number]> = {
  ...SHARP_SPELLING,
  1: ['D', -1],
  3: ['E', -1],
  6: ['G', -1],
  8: ['A', -1],
  10: ['B', -1]
}

function pitchXml(midi: number, flats: boolean): string {
  const [step, alter] = (flats ? FLAT_SPELLING : SHARP_SPELLING)[((midi % 12) + 12) % 12]
  const octave = Math.floor(midi / 12) - 1
  return `<pitch><step>${step}</step>${alter === 0 ? '' : `<alter>${alter}</alter>`}<octave>${octave}</octave></pitch>`
}

// ---------- the song in ticks ----------

interface Bar {
  start: number
  end: number
  ts: TimeSignature
}

interface ChordNote {
  pitch: number
  finger?: Finger
  spelling?: 'sharp' | 'flat'
}

interface Chord {
  start: number
  end: number
  notes: ChordNote[]
  voice: number
}

function nominalTicks(ts: TimeSignature): number {
  const t = Math.round((ts.beats * 4 * DIVISIONS) / ts.beatUnit)
  return Number.isFinite(t) && t > 0 ? t : 4 * DIVISIONS
}

function cleanSignature(ts: TimeSignature | undefined): TimeSignature {
  const ok = ts !== undefined && Number.isInteger(ts.beats) && ts.beats > 0 && [1, 2, 4, 8, 16].includes(ts.beatUnit)
  return ok ? ts : { beats: 4, beatUnit: 4 }
}

/** Bars in ticks. A bar ends where the next one starts, so a short bar (pickup) stays short. */
function buildBars(song: Song, coverTo: number): Bar[] {
  const measures = [...song.measures].sort((a, b) => a.start - b.start)
  const bars: Bar[] = []
  if (measures.length === 0) measures.push({ index: 0, start: 0, timeSignature: { beats: 4, beatUnit: 4 } })
  for (let i = 0; i < measures.length && i < MAX_BARS; i++) {
    const ts = cleanSignature(measures[i].timeSignature)
    const start = i === 0 ? 0 : bars[i - 1].end
    const next = i + 1 < measures.length ? Math.round(measures[i + 1].start * DIVISIONS) : undefined
    bars.push({ start, end: next !== undefined && next > start ? next : start + nominalTicks(ts), ts })
  }
  while (bars[bars.length - 1].end < coverTo && bars.length < MAX_BARS) {
    const last = bars[bars.length - 1]
    bars.push({ start: last.end, end: last.end + nominalTicks(last.ts), ts: last.ts })
  }
  return bars
}

/** Index of the bar holding the tick (the last bar for anything at or after the end). */
function barIndexAt(bars: Bar[], tick: number): number {
  let lo = 0
  let hi = bars.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (bars[mid].start <= tick) lo = mid
    else hi = mid - 1
  }
  return lo
}

interface Tick {
  pitch: number
  start: number
  end: number
  finger?: Finger
  spelling?: 'sharp' | 'flat'
}

/** Groups equal start and end into chords, drops the shortest when more than 4 overlap, assigns voices. */
function buildChords(ticks: Tick[], hand: Hand): { chords: Chord[]; dropped: number } {
  const groups = new Map<string, Chord>()
  for (const t of ticks) {
    const key = `${t.start}|${t.end}`
    let chord = groups.get(key)
    if (!chord) {
      chord = { start: t.start, end: t.end, notes: [], voice: 0 }
      groups.set(key, chord)
    }
    if (!chord.notes.some((n) => n.pitch === t.pitch)) chord.notes.push({ pitch: t.pitch, finger: t.finger, spelling: t.spelling })
  }
  const sorted = [...groups.values()].sort((a, b) => a.start - b.start || b.end - a.end)

  let dropped = 0
  const removed = new Set<Chord>()
  let active: Chord[] = []
  for (const chord of sorted) {
    active = active.filter((c) => c.end > chord.start)
    active.push(chord)
    if (active.length > VOICES_PER_HAND) {
      let shortest = active[0]
      for (const c of active) if (c.end - c.start <= shortest.end - shortest.start) shortest = c
      active = active.filter((c) => c !== shortest)
      removed.add(shortest)
      dropped += shortest.notes.length
    }
  }

  const kept = sorted.filter((c) => !removed.has(c))
  const voiceEnds: number[] = []
  for (const chord of kept) {
    chord.notes.sort((a, b) => a.pitch - b.pitch)
    let v = voiceEnds.findIndex((end) => end <= chord.start)
    if (v < 0) v = voiceEnds.length
    voiceEnds[v] = chord.end
    chord.voice = FIRST_VOICE[hand] + v
  }
  return { chords: kept, dropped }
}

// ---------- entries (what is written inside a bar) ----------

/** Moves the voice's time cursor without writing a note: a <forward> (positive) or <backup> (negative). */
interface Shift {
  start: number
  shift: number
}

interface Entry {
  start: number
  value: Value
  /** Undefined for a rest. */
  chord?: Chord
  tieStart: boolean
  tieStop: boolean
  measureRest?: boolean
}

interface Segment {
  chord: Chord
  start: number
  end: number
}

/** Fills one voice of one bar: note pieces, rests in the gaps, split at `cuts` (tempo changes). */
function voiceEntries(segments: Segment[], bar: Bar, cuts: number[], isFirstVoice: boolean): (Entry | Shift)[] | undefined {
  if (segments.length === 0) {
    if (!isFirstVoice) return undefined
    if (cuts.length === 0) {
      const value = { ticks: bar.end - bar.start, type: '', dots: 0, triplet: false }
      return [{ start: bar.start, value, tieStart: false, tieStop: false, measureRest: true }]
    }
  }
  const out: (Entry | Shift)[] = []
  const fill = (from: number, to: number, chord?: Chord): void => {
    const points = [from, ...cuts.filter((c) => c > from && c < to), to]
    for (let k = 0; k + 1 < points.length; k++) {
      const a = points[k]
      const b = points[k + 1]
      // Lengths no note value can make are written as the nearest value, then the cursor is put right again.
      const fit = fitLength(b - a, chord === undefined)
      const values = splitLength(fit)
      let pos = a
      values.forEach((value, j) => {
        out.push({
          start: pos,
          value,
          chord,
          tieStart: chord !== undefined && (j < values.length - 1 || b < chord.end),
          tieStop: chord !== undefined && (j > 0 || a > chord.start)
        })
        pos += value.ticks
      })
      if (fit !== b - a) out.push({ start: pos, shift: b - a - fit })
    }
  }
  let cursor = bar.start
  for (const seg of segments) {
    if (seg.start > cursor) fill(cursor, seg.start)
    fill(seg.start, seg.end, seg.chord)
    cursor = seg.end
  }
  if (cursor < bar.end) fill(cursor, bar.end)
  return out
}

type TupletMark = 'start' | 'stop'

// Triplet notes are bracketed in complete groups: a group is a run of touching triplet notes and rests that
// start on a line of its own length inside the bar and together fill exactly that length. The lengths are
// 24 ticks (16th triplets), 48 (one beat: eighth triplets, or a quarter triplet with an eighth triplet) and
// 96 (quarter triplets). The first entry starts the bracket and the last stops it. Anything else gets no mark,
// so a bracket never lacks an end and never crosses a beat line.
const TUPLET_SPANS = [24, 48, 96]

function tupletMarks(list: (Entry | Shift)[], barStart: number): Map<Entry, TupletMark> {
  const marks = new Map<Entry, TupletMark>()
  const isTriplet = (e: Entry | Shift | undefined): e is Entry => e !== undefined && 'value' in e && e.value.triplet && !e.measureRest
  let i = 0
  while (i < list.length) {
    const first = list[i]
    if (!isTriplet(first)) {
      i++
      continue
    }
    let done = false
    for (const span of TUPLET_SPANS) {
      if ((first.start - barStart) % span !== 0) continue
      let sum = 0
      let k = i
      let next = first.start
      while (k < list.length && sum < span) {
        const e = list[k]
        if (!isTriplet(e) || e.start !== next) break
        sum += e.value.ticks
        next += e.value.ticks
        k++
      }
      if (sum === span && k - i >= 2) {
        marks.set(first, 'start')
        marks.set(list[k - 1] as Entry, 'stop')
        i = k
        done = true
        break
      }
    }
    if (!done) i++
  }
  return marks
}

function entryXml(e: Entry, hand: Hand, voice: number, flats: boolean, mark?: TupletMark, flatPitches?: ReadonlySet<number>): string {
  const staff = STAFF[hand]
  const dots = '<dot/>'.repeat(e.value.dots)
  const triplet = e.value.triplet
    ? '<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>'
    : ''
  const common = `<duration>${e.value.ticks}</duration>`
  const tuplet = mark ? `<tuplet type="${mark}"/>` : ''
  const shape = `<type>${e.value.type}</type>${dots}${triplet}`
  if (!e.chord) {
    if (e.measureRest) return `<note><rest measure="yes"/>${common}<voice>${voice}</voice><staff>${staff}</staff></note>`
    const restNotations = tuplet ? `<notations>${tuplet}</notations>` : ''
    return `<note><rest/>${common}<voice>${voice}</voice>${shape}<staff>${staff}</staff>${restNotations}</note>`
  }
  const ties = (e.tieStop ? '<tie type="stop"/>' : '') + (e.tieStart ? '<tie type="start"/>' : '')
  const tied = (e.tieStop ? '<tied type="stop"/>' : '') + (e.tieStart ? '<tied type="start"/>' : '')
  return e.chord.notes
    .map((n, i) => {
      const finger = n.finger !== undefined && !e.tieStop ? `<technical><fingering>${n.finger}</fingering></technical>` : ''
      const own = i === 0 ? tuplet : ''
      const notations = tied || finger || own ? `<notations>${tied}${own}${finger}</notations>` : ''
      return (
        `<note>${i > 0 ? '<chord/>' : ''}${pitchXml(n.pitch, n.spelling ? n.spelling === 'flat' : flats || flatPitches?.has(n.pitch) === true)}${common}${ties}` +
        `<voice>${voice}</voice>${shape}<staff>${staff}</staff>${notations}</note>`
      )
    })
    .join('')
}

function shiftXml(s: Shift, hand: Hand, voice: number): string {
  return s.shift > 0
    ? `<forward><duration>${s.shift}</duration><voice>${voice}</voice><staff>${STAFF[hand]}</staff></forward>`
    : `<backup><duration>${-s.shift}</duration></backup>`
}

function tempoXml(bpm: number): string {
  return (
    `<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit>` +
    `<per-minute>${bpm}</per-minute></metronome></direction-type><sound tempo="${bpm}"/></direction>`
  )
}

// ---------- the whole song ----------

export interface MusicXmlOptions {
  /** The number of the first bar (default 1), so a part of a song keeps the bar numbers of the whole. */
  firstBarNumber?: number
  /** Leave the tempo marks out. */
  hideTempo?: boolean
  /** Pitches written as flats even in a key without flats (the spelling a video song's black keys were given). */
  flatPitches?: ReadonlySet<number>
}

export function songToMusicXml(song: Song, options: MusicXmlOptions = {}): MusicXmlResult {
  const firstBar = Number.isInteger(options.firstBarNumber) ? (options.firstBarNumber as number) : 1
  // Notes to ticks. Start and length are rounded to 1/48 beat; a length is never 0.
  const perHand: Record<Hand, Tick[]> = { right: [], left: [] }
  let maxEnd = 0
  for (const n of song.notes) {
    if (!Number.isFinite(n.pitch) || !Number.isFinite(n.start) || !Number.isFinite(n.duration)) continue
    const start = Math.max(0, Math.round(n.start * DIVISIONS))
    const end = start + Math.max(1, Math.round(n.duration * DIVISIONS))
    maxEnd = Math.max(maxEnd, end)
    perHand[n.hand === 'left' ? 'left' : 'right'].push({ pitch: Math.round(n.pitch), start, end, finger: n.finger, spelling: n.spelling })
  }

  const bars = buildBars(song, maxEnd)
  const limit = bars[bars.length - 1].end

  let dropped = 0
  const chordsOf = {} as Record<Hand, Chord[]>
  for (const hand of ['right', 'left'] as Hand[]) {
    const inside = perHand[hand].filter((t) => t.start < limit).map((t) => ({ ...t, end: Math.min(t.end, limit) }))
    dropped += perHand[hand].length - inside.length
    const built = buildChords(inside, hand)
    chordsOf[hand] = built.chords
    dropped += built.dropped
  }

  // Tempo changes: one per tick (the last one wins), grouped by bar.
  const tempoAt = new Map<number, number>()
  for (const t of options.hideTempo ? [] : song.tempos) {
    if (!Number.isFinite(t.start) || !Number.isFinite(t.bpm) || t.bpm <= 0) continue
    tempoAt.set(Math.max(0, Math.round(t.start * DIVISIONS)), Math.round(t.bpm * 100) / 100)
  }
  const tempoByBar = new Map<number, { tick: number; bpm: number }[]>()
  for (const [tick, bpm] of [...tempoAt.entries()].sort((a, b) => a[0] - b[0])) {
    if (tick >= limit) continue
    const index = barIndexAt(bars, tick)
    tempoByBar.set(index, [...(tempoByBar.get(index) ?? []), { tick, bpm }])
  }

  // Each voice's pieces, sorted into the bars they touch.
  const segmentsByVoice = new Map<number, Map<number, Segment[]>>()
  const voicesOf: Record<Hand, number> = { right: 1, left: 1 }
  for (const hand of ['right', 'left'] as Hand[]) {
    for (const chord of chordsOf[hand]) {
      voicesOf[hand] = Math.max(voicesOf[hand], chord.voice - FIRST_VOICE[hand] + 1)
      let perBar = segmentsByVoice.get(chord.voice)
      if (!perBar) segmentsByVoice.set(chord.voice, (perBar = new Map()))
      for (let i = barIndexAt(bars, chord.start); i < bars.length && bars[i].start < chord.end; i++) {
        const list = perBar.get(i) ?? []
        list.push({ chord, start: Math.max(chord.start, bars[i].start), end: Math.min(chord.end, bars[i].end) })
        perBar.set(i, list)
      }
    }
  }

  const flats = song.keyFifths < 0
  const starts = new Set<number>()
  const parts: string[] = []

  bars.forEach((bar, i) => {
    const len = bar.end - bar.start
    const sameTime = i > 0 && bars[i - 1].ts.beats === bar.ts.beats && bars[i - 1].ts.beatUnit === bar.ts.beatUnit
    const timeXml = `<time><beats>${bar.ts.beats}</beats><beat-type>${bar.ts.beatUnit}</beat-type></time>`
    let attributes = ''
    if (i === 0) {
      attributes =
        `<attributes><divisions>${DIVISIONS}</divisions><key><fifths>${Math.round(song.keyFifths) || 0}</fifths></key>` +
        `${timeXml}<staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef>` +
        `<clef number="2"><sign>F</sign><line>4</line></clef></attributes>`
    } else if (!sameTime) {
      attributes = `<attributes>${timeXml}</attributes>`
    }

    const tempos = tempoByBar.get(i) ?? []
    const cuts = tempos.map((t) => t.tick).filter((t) => t > bar.start)
    let body = ''
    let written = 0
    for (const hand of ['right', 'left'] as Hand[]) {
      for (let k = 0; k < voicesOf[hand]; k++) {
        const voice = FIRST_VOICE[hand] + k
        const segments = segmentsByVoice.get(voice)?.get(i) ?? []
        const isTempoVoice = voice === FIRST_VOICE.right
        const list = voiceEntries(segments, bar, isTempoVoice ? cuts : [], k === 0)
        if (!list) continue
        const marks = tupletMarks(list, bar.start)
        if (written > 0) body += `<backup><duration>${len}</duration></backup>`
        written++
        for (const e of list) {
          if ('shift' in e) {
            body += shiftXml(e, hand, voice)
            continue
          }
          if (isTempoVoice) {
            for (const t of tempos) if (t.tick === e.start) body += tempoXml(t.bpm)
          }
          body += entryXml(e, hand, voice, flats, marks.get(e), options.flatPitches)
          starts.add(e.start)
        }
      }
    }

    const implicit = len !== nominalTicks(bar.ts) ? ' implicit="yes"' : ''
    parts.push(`<measure number="${firstBar + i}"${implicit}>${attributes}${body}</measure>`)
  })

  const composer = song.composer ? `<identification><creator type="composer">${esc(song.composer)}</creator></identification>` : ''
  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n<score-partwise version="4.0">` +
    `<work><work-title>${esc(song.title)}</work-title></work>${composer}` +
    `<part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>` +
    `<part id="P1">\n${parts.join('\n')}\n</part></score-partwise>\n`

  const onsets = [...starts].sort((a, b) => a - b).map((t) => t / DIVISIONS)
  return { xml, onsets, barStarts: bars.map((b) => b.start / DIVISIONS), dropped }
}
