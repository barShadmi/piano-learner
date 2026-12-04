import type { UpdateStatus, UpdatesInfo } from "../shared/updates";

/** The part of electron-updater's autoUpdater used here (so a test can give a fake). */
export interface AutoUpdaterLike {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  allowPrerelease: boolean;
  allowDowngrade: boolean;
  on(event: string, listener: (...args: never[]) => void): unknown;
  checkForUpdates(): Promise<unknown>;
  quitAndInstall(): void;
}

export interface UpdaterOptions {
  autoUpdater: AutoUpdaterLike;
  isPackaged: boolean;
  send: (status: UpdateStatus) => void;
}

export interface Updater {
  start(): void;
  stop(): void;
  getStatus(): UpdatesInfo;
  check(): Promise<void>;
  install(): void;
}

const FIRST_CHECK_MS = 20_000;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

// Looks for a new version in the background. It does nothing unless the app is the installed one. Only the check
// and the download are silent; the new version is installed when Bar presses the button or quits. A failure
// only becomes the status "error": no dialog, and the sound engine is never touched.
export function createUpdater({
  autoUpdater,
  isPackaged,
  send,
}: UpdaterOptions): Updater {
  let status: UpdateStatus = { state: "idle" };
  let first: ReturnType<typeof setTimeout> | undefined;
  let every: ReturnType<typeof setInterval> | undefined;
  let started = false;

  const set = (next: UpdateStatus): void => {
    status = next;
    send(next);
  };
  const versionOf = (info: unknown): string | undefined => {
    const v = (info as { version?: unknown } | undefined)?.version;
    return typeof v === "string" ? v : undefined;
  };
  const withVersion = (
    state: "downloading" | "ready",
    info: unknown,
  ): UpdateStatus => {
    const version = versionOf(info);
    return version ? { state, version } : { state };
  };

  const check = async (): Promise<void> => {
    if (!isPackaged || !started) return;
    if (
      status.state === "checking" ||
      status.state === "downloading" ||
      status.state === "ready"
    )
      return;
    try {
      await autoUpdater.checkForUpdates();
    } catch (error) {
      console.error("The update check failed:", error);
      set({ state: "error" });
    }
  };

  return {
    start() {
      if (!isPackaged || started) return;
      started = true;
      autoUpdater.autoDownload = true;
      autoUpdater.autoInstallOnAppQuit = true;
      autoUpdater.allowPrerelease = false;
      autoUpdater.allowDowngrade = false;
      autoUpdater.on("checking-for-update", () => set({ state: "checking" }));
      autoUpdater.on("update-available", ((info: unknown) =>
        set(withVersion("downloading", info))) as never);
      autoUpdater.on("update-not-available", () => set({ state: "idle" }));
      autoUpdater.on("update-downloaded", ((info: unknown) =>
        set(withVersion("ready", info))) as never);
      autoUpdater.on("error", ((error: unknown) => {
        console.error("The updater had a problem:", error);
        set({ state: "error" });
      }) as never);
      first = setTimeout(() => void check(), FIRST_CHECK_MS);
      every = setInterval(() => void check(), CHECK_EVERY_MS);
    },
    stop() {
      if (first) clearTimeout(first);
      if (every) clearInterval(every);
      first = every = undefined;
    },
    getStatus: () => ({ status, packaged: isPackaged }),
    check,
    install() {
      if (status.state === "ready") autoUpdater.quitAndInstall();
    },
  };
}
