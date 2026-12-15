import type { SidebarMachine } from "./sidebarNodes";

// The slide-in sidebar's Find (M.ORCH-T5121), the Legion panel's top picks (docs/research/SIDEBAR_IMPROVEMENTS_VOTE.md): with
// nothing typed it lists the CLIs waiting on you, across every person; typing narrows every CLI on this machine by its title
// (its repo) or its person. Kept apart from its React so it can be tested alone.

/** One CLI the finder offers. */
export interface FoundCli {
  readonly tabId: string;
  readonly title: string;
  /** Its person's name, or the part of their email before the @. */
  readonly person: string;
  readonly status: string | null;
  /** What it asks, while it's waiting on you. */
  readonly asking: string | null;
}

/** The most the finder lists: one per number key. */
export const FIND_LIMIT = 9;

/** Whether a CLI is waiting on you. */
export const waitingOnYou = (status: string | null): boolean => status === "asking";

/** This machine's terminal CLIs as the finder sees them, in tree order. */
export function findableClis(machines: readonly SidebarMachine[] | undefined): FoundCli[] {
  return (machines ?? [])
    .filter((machine) => machine.isThis)
    .flatMap((machine) =>
      machine.logins.flatMap((login) =>
        login.clis
          .filter((cli) => cli.kind !== "chat")
          .map((cli) => ({
            tabId: cli.tabId,
            title: cli.title,
            person: login.name.trim() || (login.email.split("@")[0] ?? login.email),
            status: cli.status,
            asking: cli.status === "asking" ? (cli.askingText ?? null) : null,
          })),
      ),
    );
}

/**
 * What the finder lists for <paramref name="query"/>: nothing typed, the CLIs waiting on you; typed, every CLI whose title or
 * person holds each word typed (any case), those waiting on you first. At most FIND_LIMIT.
 */
export function findClis(clis: readonly FoundCli[], query: string): FoundCli[] {
  const words = query.toLowerCase().split(/\s+/).filter((word) => word !== "");
  const matches =
    words.length === 0
      ? clis.filter((cli) => waitingOnYou(cli.status))
      : clis.filter((cli) => {
          const text = `${cli.title} ${cli.person}`.toLowerCase();
          return words.every((word) => text.includes(word));
        });
  return [...matches.filter((cli) => waitingOnYou(cli.status)), ...matches.filter((cli) => !waitingOnYou(cli.status))].slice(
    0,
    FIND_LIMIT,
  );
}

/** The heading over the list: how many wait on you, or how many match. */
export function findHeading(query: string, found: readonly FoundCli[], all: readonly FoundCli[]): string {
  if (query.trim() === "") {
    const waiting = all.filter((cli) => waitingOnYou(cli.status)).length;
    return waiting === 0 ? "Nothing is waiting on you" : `${String(waiting)} waiting on you`;
  }
  return found.length === 0 ? "No CLI matches" : `${String(found.length)} match${found.length === 1 ? "" : "es"}`;
}
