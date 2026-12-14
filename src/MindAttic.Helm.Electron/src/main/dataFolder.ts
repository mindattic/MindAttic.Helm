import { existsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

/** Where the folder is built from (a seam for tests): the OS, the environment and the home folder. */
export interface PathEnvironment {
  readonly platform: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly home: string;
}

const current = (): PathEnvironment => ({ platform: process.platform, env: process.env, home: homedir() });

/** Helm's data folders' name, the .NET side's HelmNames.Product (M.ORCH-T4937). */
export const productName = "MindAttic.Helm";

/** The marker HelmDataMigration leaves in Helm's folder once the Orchestrator's data has moved there (M.ORCH-T4948). */
export const migratedMarker = "migrated-from-orchestrator";

/** The Orchestrator's short data folder's name, and the app name its UiHost writes uihost.json under (HelmNames.LegacyShort). */
export const legacyName = "Orchestrator";

/**
 * Helm's own per-user data folder, as the .NET hosts' IPlatformPaths.HelmDataFolder makes it (M.ORCH-T4001):
 * %LOCALAPPDATA%\MindAttic\MindAttic.Helm, ~/Library/Application Support/MindAttic/MindAttic.Helm, or
 * $XDG_DATA_HOME/MindAttic/MindAttic.Helm when that is absolute, else ~/.local/share/MindAttic/MindAttic.Helm.
 */
export function helmDataFolder(on: PathEnvironment = current()): string {
  return dataFolderNamed(on, "MindAttic", productName);
}

/** Whether the Orchestrator's data has moved to Helm's folder (HelmNames.Migrated): its marker is in helmDataFolder. */
export function migrated(on: PathEnvironment = current()): boolean {
  return existsSync((on.platform === "win32" ? path.win32 : path.posix).join(helmDataFolder(on), migratedMarker));
}

/**
 * The per-user data folder ChatHost's src/paths.ts dataDir and the .NET hosts' HelmNames.LocalShortData use (M.ORCH-T4948):
 * the Orchestrator's, %LOCALAPPDATA%\MindAttic\Orchestrator (mindattic/orchestrator on Linux), until its data has moved to
 * Helm's, so Helm and a running Orchestrator share it; helmDataFolder after.
 */
export function dataFolder(on: PathEnvironment = current()): string {
  if (migrated(on)) return helmDataFolder(on);
  return on.platform === "linux"
    ? dataFolderNamed(on, "mindattic", "orchestrator")
    : dataFolderNamed(on, "MindAttic", legacyName);
}

/** The app name UiHost's discovery file is under (UiHostOptions.AppName): legacyName until migrated, then productName. */
export function discoveryAppName(on: PathEnvironment = current()): string {
  return migrated(on) ? productName : legacyName;
}

/** The Orchestrator's install folder's name under the Release folder, and its exes' prefix (M.ORCH-T4950). */
export const legacyProduct = "MindAttic.Orchestrator";

/**
 * The Orchestrator's installed `part` exe beside Helm's install (M.ORCH-T4950): <Release folder>\MindAttic.Orchestrator\<part>\
 * MindAttic.Orchestrator.<part>[.exe], found from `appFolder`, the folder of Helm's installed Electron exe
 * (<Release folder>\MindAttic.Helm\Electron).
 */
export function orchestratorExe(appFolder: string, part: string, platform = process.platform): string {
  const exe = `${legacyProduct}.${part}${platform === "win32" ? ".exe" : ""}`;
  return path.join(appFolder, "..", "..", legacyProduct, part, exe);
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
