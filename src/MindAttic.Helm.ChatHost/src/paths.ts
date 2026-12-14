import os from "node:os";
import path from "node:path";

/** Where the paths are built from (a seam for tests): the OS, the environment and the home folder. */
export interface PathEnvironment {
  readonly platform: NodeJS.Platform;
  readonly env: NodeJS.ProcessEnv;
  readonly home: string;
}

const current = (): PathEnvironment => ({ platform: process.platform, env: process.env, home: os.homedir() });

const isWindows = (on: PathEnvironment): boolean => on.platform === "win32";

/** The path module for `on`'s OS, so another OS's paths can be built (and tested) from Windows. */
const pathFor = (on: PathEnvironment): path.PlatformPath => (isWindows(on) ? path.win32 : path.posix);

/**
 * .NET's LocalApplicationData on `on`'s OS: %LOCALAPPDATA%, ~/Library/Application Support, or $XDG_DATA_HOME when it is
 * an absolute path (the spec ignores a relative one), else ~/.local/share.
 */
function localAppData(on: PathEnvironment): string {
  if (isWindows(on)) {
    // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- an empty LOCALAPPDATA falls back too
    return on.env.LOCALAPPDATA || path.win32.join(on.home, "AppData", "Local");
  }
  if (on.platform === "darwin") return path.posix.join(on.home, "Library", "Application Support");
  const xdg = on.env.XDG_DATA_HOME;
  return xdg?.startsWith("/") ? xdg : path.posix.join(on.home, ".local", "share");
}

/** Helm's data folders' name, the .NET side's HelmNames.Product. */
export const productName = "MindAttic.Helm";

/**
 * Helm's per-user data folder, where ChatHost keeps its lock and discovery files; the same folder as the .NET hosts'
 * HelmNames.LocalData: %LOCALAPPDATA%\MindAttic\MindAttic.Helm, ~/Library/Application Support/MindAttic/MindAttic.Helm,
 * $XDG_DATA_HOME/MindAttic/MindAttic.Helm.
 */
export function dataDir(on: PathEnvironment = current()): string {
  return pathFor(on).join(localAppData(on), "MindAttic", productName);
}

/** prompt-images in the data folder, Core's PromptImages.CacheDirectory. */
export function promptImagesDir(on: PathEnvironment = current()): string {
  return pathFor(on).join(dataDir(on), "prompt-images");
}

/** Mode 0700 for a folder only this account may enter; modes are ignored on Windows, whose ACLs the folder inherits. */
export const userOnlyDirMode = 0o700;
/** Mode 0600 for a file only this account may read. */
export const userOnlyFileMode = 0o600;

/** Where the chats' transcripts (`{chatId}.jsonl`) and their index (`chats.json`) are kept. */
export const chatsDir = (dir: string): string => path.join(dir, "chats");

export const lockFile = (dir: string): string => path.join(dir, "chathost.lock");
/** The discovery file in `dir`; `chathost.token` beside it holds the per-launch token. */
export const discoveryFileName = "chathost.json";
