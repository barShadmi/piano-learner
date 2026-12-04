// What the installed app knows about updates, shared by the main process, the preload and the Updates box.

export interface UpdateStatus {
  state: 'notChecked' | 'idle' | 'checking' | 'downloading' | 'ready' | 'error'
  version?: string
  /** A press of Check for updates was ignored because a check had just been made. */
  checkedJustNow?: boolean
}

/** The status, and whether this is the installed app (only the installed app looks for updates). */
export interface UpdatesInfo {
  status: UpdateStatus
  packaged: boolean
}

/** The plain-word sentence for a status. */
export function updateWords(status: UpdateStatus): string {
  const { state, version } = status
  if (state === 'notChecked') return 'Not checked yet. The app looks for updates a few seconds after it starts.'
  if (state === 'checking') return 'Checking for updates…'
  if (state === 'downloading') return version ? `Downloading version ${version}…` : 'Downloading the new version…'
  if (state === 'ready') return version ? `Version ${version} is ready. Restart to use it.` : 'The new version is ready. Restart to use it.'
  if (state === 'error') return 'Could not check for updates. Check the internet connection, then press Check for updates.'
  return status.checkedJustNow ? 'Checked a moment ago.' : 'You have the newest version.'
}

/** Said instead of the status sentence when the app is not the installed one (dev, tests). */
export const UPDATES_NOT_INSTALLED = 'Updates are checked in the installed app.'
