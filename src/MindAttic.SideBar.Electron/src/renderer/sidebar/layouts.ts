// Saved layouts (M.ORCH-T5124, the Legion panel's fourth pick): a named set of CLIs, each a person and a repo, and the grid
// they were arranged in. Restoring one reuses the CLIs already running, starts the missing ones, then arranges them all in the
// saved order. Kept apart from its React so it can be tested alone; stored in localStorage under LAYOUTS_KEY.

import { isLite } from "../dialogs/newCli";

/** One CLI of a layout: whose it is, which repo it runs in, and whether it is a CliLite chat (M.ORCH-T5353). */
export interface LayoutCli {
  readonly login: string;
  readonly repo: string;
  readonly lite?: boolean;
}

export interface SavedLayout {
  readonly name: string;
  readonly cols: number;
  readonly rows: number;
  readonly clis: readonly LayoutCli[];
}

/** A CLI running here, as a layout sees it. */
export interface RunningCli extends LayoutCli {
  readonly tabId: string;
  readonly shown: boolean;
}

/** Where saved layouts live, and the grid last arranged with. */
export const LAYOUTS_KEY = "orch.layouts";
export const LAST_GRID_KEY = "orch.lastArrange";

/** The most layouts kept; saving another drops the oldest. */
export const LAYOUT_LIMIT = 8;

const same = (a: LayoutCli, b: LayoutCli): boolean =>
  a.login.toLowerCase() === b.login.toLowerCase() &&
  a.repo.toLowerCase() === b.repo.toLowerCase() &&
  (a.lite === true) === (b.lite === true);

/** The grid for <paramref name="n"/> CLIs when none was arranged yet: one row up to three, two up to eight, three beyond. */
export function gridFor(n: number): { readonly cols: number; readonly rows: number } {
  const rows = n <= 3 ? 1 : n <= 8 ? 2 : 3;
  return { cols: Math.max(1, Math.ceil(n / rows)), rows };
}

/** A layout's name from its CLIs' repos: "SideBar, Docs, Prose", or "SideBar, Docs +3 more" past three. */
export function layoutName(clis: readonly LayoutCli[]): string {
  const repos = clis.map((cli) => cli.repo.replace(/^MindAttic\./, ""));
  return repos.length <= 3 ? repos.join(", ") : `${repos.slice(0, 2).join(", ")} +${String(repos.length - 2)} more`;
}

/**
 * The layout of the CLIs whose windows are open (none open: every running CLI), in the grid last arranged with, or one that
 * fits them; undefined with nothing running. The grid grows to hold every CLI.
 */
export function layoutFrom(
  running: readonly RunningCli[],
  lastGrid?: { cols: number; rows: number },
): SavedLayout | undefined {
  const open = running.filter((cli) => cli.shown);
  const picked = (open.length > 0 ? open : running).map(({ login, repo, lite }) =>
    lite === true ? { login, repo, lite } : { login, repo },
  );
  if (picked.length === 0) return undefined;
  const grid = lastGrid && lastGrid.cols * lastGrid.rows >= picked.length ? lastGrid : gridFor(picked.length);
  return { name: layoutName(picked), cols: grid.cols, rows: grid.rows, clis: picked.slice(0, grid.cols * grid.rows) };
}

/**
 * How to restore <paramref name="layout"/> over what's running: each of its CLIs matched to a running CLI of the same person
 * and repo (open windows first, each used once), and those with none to start.
 */
export function planRestore(
  layout: SavedLayout,
  running: readonly RunningCli[],
): { readonly tabIds: readonly (string | undefined)[]; readonly start: readonly LayoutCli[] } {
  const free = [...running].sort((a, b) => Number(b.shown) - Number(a.shown));
  const tabIds = layout.clis.map((cli) => {
    const at = free.findIndex((r) => same(r, cli));
    if (at < 0) return undefined;
    const [match] = free.splice(at, 1);
    return match?.tabId;
  });
  return { tabIds, start: layout.clis.filter((_, i) => tabIds[i] === undefined) };
}

/** Saved layouts as stored; anything malformed is dropped. */
export function layoutsOf(raw: string | null): SavedLayout[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isLayout).slice(0, LAYOUT_LIMIT);
  } catch {
    return [];
  }
}

function isLayout(value: unknown): value is SavedLayout {
  if (typeof value !== "object" || value === null) return false;
  const o = value as Record<string, unknown>;
  return (
    typeof o.name === "string" &&
    typeof o.cols === "number" &&
    typeof o.rows === "number" &&
    o.cols >= 1 &&
    o.rows >= 1 &&
    Array.isArray(o.clis) &&
    o.clis.every((c: unknown) => {
      const cli = c as Record<string, unknown> | null;
      return (
        typeof cli?.login === "string" &&
        typeof cli.repo === "string" &&
        (cli.lite === undefined || typeof cli.lite === "boolean")
      );
    })
  );
}

/** <paramref name="layouts"/> with <paramref name="layout"/> saved first: one of the same name is replaced, past the limit the oldest go. */
export const withLayout = (layouts: readonly SavedLayout[], layout: SavedLayout): SavedLayout[] =>
  [layout, ...layouts.filter((l) => l.name !== layout.name)].slice(0, LAYOUT_LIMIT);

/** The folder a path ends in: a CliLite chat's repo from its working folder. */
const folderOf = (path: string): string => path.split(/[\\/]/).filter((part) => part.length > 0).pop() ?? path;

/**
 * This machine's terminal CLIs and CliLite chats (M.ORCH-T5353) as layouts see them: whose, which repo (the tab's repo, else its
 * title; a CliLite's working folder), window open or not. A CliLite counts as open, its window opening whenever it is arranged;
 * any other chat has no window and is left out.
 */
export function runningClis(
  machines:
    | readonly {
        readonly isThis: boolean;
        readonly logins: readonly {
          readonly email: string;
          readonly clis: readonly { readonly tabId: string; readonly title: string; readonly kind: string }[];
        }[];
      }[]
    | undefined,
  tabs:
    | {
        readonly logins: readonly {
          readonly tabs: readonly {
            readonly id: string;
            readonly repo: string | null;
            readonly windowShown?: boolean;
          }[];
        }[];
      }
    | undefined,
  chats?: readonly { readonly chatId: string; readonly cwd: string; readonly provider?: string | null }[],
): RunningCli[] {
  const liteOf = (id: string) => chats?.find((chat) => chat.chatId === id && isLite(chat.provider));
  const tabOf = (id: string) => tabs?.logins.flatMap((entry) => entry.tabs).find((tab) => tab.id === id);
  return (machines ?? [])
    .filter((machine) => machine.isThis)
    .flatMap((machine) =>
      machine.logins.flatMap((login) =>
        login.clis.flatMap((cli): RunningCli[] => {
          if (cli.kind === "chat") {
            const lite = liteOf(cli.tabId);
            return lite ? [{ tabId: cli.tabId, login: login.email, repo: folderOf(lite.cwd), lite: true, shown: true }] : [];
          }
          const tab = tabOf(cli.tabId);
          return [{ tabId: cli.tabId, login: login.email, repo: tab?.repo ?? cli.title, shown: tab?.windowShown === true }];
        }),
      ),
    );
}
