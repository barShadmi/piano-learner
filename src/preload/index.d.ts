import type {
  AudioState,
  ClickEvent,
  ClickReply,
  ListOutputsReply,
  MidiEvent,
  MidiReconnectReply,
  MidiStatusReply,
  SongEvent,
  SongPositionReply,
  SongReply,
  StartConfig,
  StatusReply,
  TestToneReply,
  ToneArgs,
  VolumeReply
} from '../shared/audio'
import type {
  Calibration,
  VideoCancelReply,
  VideoDownloadReply,
  VideoFrameReply,
  VideoSaveDraftInput,
  VideoScanFrameReply,
  VideoPickReply,
  VideoProbeReply,
  VideoProgress,
  VideoSaveDraftReply,
  VideoScanReply,
  VideoDetailsReply,
  VideoSettingsInput,
  VideoSettingsReply
} from '../shared/video'
import type { LatencyClearReply, LatencyOpenReply, LatencyReply, LatencySaveReply } from '../shared/latency'
import type { UpdateStatus, UpdatesInfo } from '../shared/updates'
import type { HistoryRun, HistoryRunDetail, ProgressData, RunInput, StorageSnapshot } from '../shared/history'
import type { SettingsSetReply, SoundSettings } from '../shared/settings'
import type { Draft } from '../shared/review'
import type {
  SimplifyProgress,
  SimplifyStartReply,
  SimplifyStatusReply,
  SimplifyStopReply
} from '../shared/simplifyRun'
import type { SongGetReply, SongImportReply, SongSummary } from '../shared/songs'
import type {
  CleanPageReply,
  CleanReply,
  LineImageReply,
  LinesListReply,
  LinesReply,
  LineToSave,
  ScanChooseReply,
  ScanPage,
  ScanPagesReply,
  ReviewReadReply,
  ReviewSaveReply,
  SaveReviewedReply,
  ScanPageReply,
  ScanProgress,
  ScannerCheckReply,
  ScannerResultReply,
  ScannerStartReply,
  ScannerStopReply,
  ScanRemoveReply,
  UnfinishedScan
} from '../shared/scans'

export {}

declare global {
  interface Window {
    pianoLearner: {
      version: string
      forcedTheme?: 'light' | 'dark'
      audio: {
        state(): Promise<AudioState>
        listOutputs(): Promise<ListOutputsReply>
        start(config?: StartConfig): Promise<AudioState>
        testTone(args?: ToneArgs): Promise<TestToneReply>
        status(): Promise<StatusReply>
        setVolume(volume: number): Promise<VolumeReply>
      }
      latency: {
        summary(): Promise<LatencyReply>
        clear(): Promise<LatencyClearReply>
        save(): Promise<LatencySaveReply>
        showFile(): Promise<LatencyOpenReply>
      }
      settings: {
        get(): Promise<SoundSettings>
        set(next: SoundSettings): Promise<SettingsSetReply>
      }
      storage: {
        /** Every saved setting, read once at start (one synchronous call). */
        all(): StorageSnapshot
        /** Saves a setting. Keys start with `pianoLearner.` or `meta.`. Does not wait. */
        set(key: string, value: string): void
        remove(key: string): void
      }
      history: {
        /** Saves a finished run. The id of the saved run; undefined when it was refused or could not be saved. */
        addRun(run: RunInput): Promise<number | undefined>
        /** The saved runs, newest first, of one song or of all songs. `limit` is 1 to 500 (default 100). */
        listRuns(songId?: string, limit?: number): Promise<HistoryRun[]>
        /** One saved run with its replay detail (a run saved before replays has none), or undefined for an unknown id. */
        getRun(id: number): Promise<HistoryRunDetail | undefined>
        /** Every saved run counted by song, local day, mode and hands (no cap), and each song's first day. `offsetMinutes` is `new Date().getTimezoneOffset()`; `timeZone` is the computer's zone name, so each run gets the day it had then. */
        progress(offsetMinutes: number, timeZone?: string): Promise<ProgressData>
      }
      updates: {
        /** The update status, and whether this is the installed app (the only one that looks for updates). */
        status(): Promise<UpdatesInfo>
        /** Checks now. Does nothing when the app is not the installed one. */
        check(): Promise<void>
        /** Restarts into a downloaded update. Does nothing when none is ready. */
        install(): Promise<void>
        /** Tells the main process a Listen, Play along or Learn run is playing (true) or not (false), so the background update check waits. */
        practising(on: boolean): Promise<void>
        /** Calls back with each new status. Returns a function that stops listening. */
        onStatus(callback: (status: UpdateStatus) => void): () => void
      }
      song: {
        /** The engine plays the song (replacing one that is playing), starting `fromMs` into it.
         *  With `loop`, it plays from `loop.startMs` to `loop.endMs` again and again. */
        play(events: SongEvent[], fromMs: number, loop?: { startMs: number; endMs: number }): Promise<SongReply>
        stop(): Promise<SongReply>
        /** Where the song is in ms, or null when none plays. */
        position(): Promise<SongPositionReply>
      }
      clicks: {
        /** The count-in and metronome clicks, replacing any that play. `timeMs` counts from now. */
        play(events: ClickEvent[]): Promise<ClickReply>
        /** Stops the clicks. */
        stop(): Promise<ClickReply>
      }
      songs: {
        list(): Promise<SongSummary[]>
        get(id: string): Promise<SongGetReply>
        import(): Promise<SongImportReply>
        /** Deletes a song from the library, with its simpler versions (its family). True when at least one was removed. */
        remove(id: string): Promise<boolean>
        /** Saves the song of a scan's saved review draft to the library (new id, source sheet). Title may be blank. */
        saveReviewed(scanId: string, title: string, composer?: string): Promise<SaveReviewedReply>
      }
      scans: {
        /** Opens the file dialog (or adds to the scan `scanId` when given). Gives the scan id and the files read. */
        choose(scanId?: string): Promise<ScanChooseReply>
        savePages(scanId: string, pages: ScanPage[]): Promise<ScanPagesReply>
        removePage(scanId: string, index: number): Promise<ScanPagesReply>
        page(scanId: string, index: number): Promise<ScanPageReply>
        /** Saves the cleaned copy (a PNG) of the page at `index` (from 0), next to the original. */
        saveClean(scanId: string, index: number, data: Uint8Array): Promise<CleanReply>
        /** What is stored for the page at `index`: the cleaned PNG, or the choice "original". Fails when nothing is stored. */
        cleanPage(scanId: string, index: number): Promise<CleanPageReply>
        /** Removes the cleaned copy of the page at `index`, so the original is used. Fine when there is none. */
        removeClean(scanId: string, index: number): Promise<CleanReply>
        /** Saves the lines of the page at `pageIndex` (from 0): each box and its cut picture (a PNG). Replaces the page's earlier lines. */
        saveLines(scanId: string, pageIndex: number, lines: LineToSave[]): Promise<LinesReply>
        /** The boxes of every page's lines, in page order (pages[0] is the first page). */
        lines(scanId: string): Promise<LinesListReply>
        /** The cut picture (a PNG) of one line: the page at `pageIndex` and the line at `lineIndex` (both from 0). */
        lineImage(scanId: string, pageIndex: number, lineIndex: number): Promise<LineImageReply>
        /** Saves the review draft of the scan (checked in the main process). */
        saveReview(scanId: string, draft: Draft): Promise<ReviewSaveReply>
        /** The saved review draft, or draft: null when there is none. */
        review(scanId: string): Promise<ReviewReadReply>
        /** The scans that were started and have no saved song yet, newest first. */
        unfinished(): Promise<UnfinishedScan[]>
        /** Deletes a whole unfinished scan (its pictures and draft). */
        remove(scanId: string): Promise<ScanRemoveReply>
      }
      scanner: {
        /** Checks that Claude Code is installed and signed in. Also says where it was found. */
        check(): Promise<ScannerCheckReply>
        /** Starts reading the lines of the scan that are not done yet, or with `redo` only the failed ones. Answers at once. */
        start(scanId: string, redo?: boolean): Promise<ScannerStartReply>
        /** Stops the reading. What was read is kept. */
        stop(): Promise<ScannerStopReply>
        /** What was read so far (null before the first reading). */
        result(scanId: string): Promise<ScannerResultReply>
        /** Progress events while reading. Returns a function that stops the listening. */
        onProgress(callback: (event: ScanProgress) => void): () => void
      }
      simplify: {
        /** Starts making the simpler versions (the levels the song's family is missing). Answers at once. */
        start(songId: string): Promise<SimplifyStartReply>
        /** Stops the run. What was already made is kept. */
        stop(): Promise<SimplifyStopReply>
        /** Whether a run is going and which level it is on, or how the last run ended. */
        status(): Promise<SimplifyStatusReply>
        /** Progress events while Claude works. Returns a function that stops the listening. */
        onProgress(callback: (event: SimplifyProgress) => void): () => void
      }
      video: {
        /** Opens the file dialog (mp4, mkv, webm, mov). Answers with an id, never a path. */
        pick(): Promise<VideoPickReply>
        /** Downloads a YouTube link into the app's own video folder. */
        download(url: string): Promise<VideoDownloadReply>
        /** Size, speed and length of a picked or downloaded video. */
        probe(videoId: string): Promise<VideoProbeReply>
        /** One still picture (JPEG bytes) at a time in seconds, with its size and the scale from the video. */
        frame(videoId: string, timeS: number): Promise<VideoFrameReply>
        /** The picture of a video song at a beat of its song, for the review screen. Says "not available" when the video is gone (after the app was closed, or once the song is saved). */
        frameForScan(input: { scanId: string; beat: number }): Promise<VideoScanFrameReply>
        /** Reads the falling notes using the marks. Progress arrives through onProgress. */
        scan(videoId: string, calibration: Calibration): Promise<VideoScanReply>
        /** Puts the notes read from a video into a new scan, so the review screen can open it. The app knows where the video came from (its link or file name) from the id, and keeps the video (with startS, the video time of beat 0) for the review pictures until the song is saved or the scan removed. */
        saveDraft(input: VideoSaveDraftInput): Promise<VideoSaveDraftReply>
        /** The scan notes, keyboard marks, timing and song settings kept for a video song, or null when nothing was kept. */
        details(scanId: string): Promise<VideoDetailsReply>
        /** Keeps the song settings Bar chose (and the start time and tempo that follow from them, which the pictures use). */
        saveSettings(input: VideoSettingsInput): Promise<VideoSettingsReply>
        /** Stops the video job that is running. The next request starts the helper again. */
        cancel(): Promise<VideoCancelReply>
        /** Progress events for downloads and scans. Returns a function that stops the listening. */
        onProgress(callback: (event: VideoProgress) => void): () => void
      }
      midi: {
        status(): Promise<MidiStatusReply>
        reconnect(): Promise<MidiReconnectReply>
        /** Returns a function that stops the listening. */
        onEvents(callback: (events: MidiEvent[]) => void): () => void
      }
    }
  }
}
