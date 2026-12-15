import { homedir } from "node:os";
import path from "node:path";

/** Where the folder is built from (a seam for tests): the OS, the environment and the home folder. */
export interface PathEnvironment {
  readonly platform: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly home: string;
}

const current = (): PathEnvironment => ({ platform: process.platform, env: process.env, home: homedir() });

/**
 * The engine's short name (M.ORCH-T4973, epic M.ORCH-T4955): the Orchestrator is the engine under its own names for good and
 * SideBar is only its UI, so its UiHost writes uihost.json under this app name (UiHostOptions.AppName) and its short data folder is
 * named this; nothing of the engine's ever moves to a SideBar folder.
 */
export const engineName = "Orchestrator";

/** The engine's product name: its install folder under the Release folder and its exes' prefix (MindAttic.Orchestrator.<Part>). */
export const engineProduct = "MindAttic.Orchestrator";

/**
 * The engine's per-user data folder, which ChatHost's src/paths.ts dataDir and the .NET hosts' local short data folder use:
 * %LOCALAPPDATA%\MindAttic\Orchestrator, ~/Library/Application Support/MindAttic/Orchestrator, or mindattic/orchestrator under
 * $XDG_DATA_HOME (when absolute) or ~/.local/share on Linux.
 */
export function dataFolder(on: PathEnvironment = current()): string {
  return on.platform === "linux"
    ? dataFolderNamed(on, "mindattic", "orchestrator")
    : dataFolderNamed(on, "MindAttic", engineName);
}

/** The app name UiHost's discovery file is under (UiHostOptions.AppName): always the engine's. */
export function discoveryAppName(): string {
  return engineName;
}

/**
 * The Orchestrator's installed `part` exe beside SideBar's install (M.ORCH-T4950): <Release folder>\MindAttic.Orchestrator\<part>\
 * MindAttic.Orchestrator.<part>[.exe], found from `appFolder`, the folder of SideBar's installed Electron exe
 * (<Release folder>\MindAttic.SideBar\Electron).
 */
export function orchestratorExe(appFolder: string, part: string, platform = process.platform): string {
  const exe = `${engineProduct}.${part}${platform === "win32" ? ".exe" : ""}`;
  return path.join(appFolder, "..", "..", engineProduct, part, exe);
}

function dataFolderNamed(on: PathEnvironment, vendor: string, name: string): string {
  if (on.platform === "win32") {
    // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- an empty LOCALAPPDATA falls back too
    const local = on.env.LOCALAPPDATA || path.win32.join(on.home, "AppData", "Local");
    return path.win32.join(local, vendor, name);
  }
  if (on.platform === "darwin") return path.posix.join(on.home, "Library", "Application Support", vendor, name);
  const xdg = on.env.XDG_DATA_HOME;
  const share = xdg?.startsWith("/") ? xdg : path.posix.join(on.home, ".local", "share");
  return path.posix.join(share, vendor, name);
}
