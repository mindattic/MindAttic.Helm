import { IconButton, Menu, prompt, toast, type MenuItem } from "@mindattic/electron-react";
import { useRef, useState, useSyncExternalStore, type MouseEvent } from "react";
import { isApiKey, isLite, type ChatRow } from "../dialogs/newCli";
import { openNewCliDialog } from "../dialogs/NewCliDialog";
import { openDiscoverProjects, openOpenProjectDialog } from "../dialogs/OpenProjectDialog";
import { UserSettingsModal } from "../people/UserSettingsModal";
import { host } from "../host";
import { orchestratorNative } from "../native";
import { colourChoices, loginMenuEntries, signInOnPeerParams, type LoginCardEntry, type LoginMenuPeer } from "./loginCards";
import type { SidebarMachine } from "./sidebarNodes";
import { showOnly, useCliPrefs, withPins } from "./cliPrefs";

let settingsFor: string | undefined;
const listeners = new Set<() => void>();
const setSettingsFor = (email: string | undefined) => {
  settingsFor = email;
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Opens User Settings for `email` (a login menu's User Settings…). */
export const openUserSettings = (email: string): void => {
  setSettingsFor(email);
};

/** Mounts User Settings while a login menu has it open; rendered once beside the sidebar tree, which drops rows off screen. */
export function UserSettingsHost() {
  const email = useSyncExternalStore(subscribe, () => settingsFor);
  return <UserSettingsModal email={email} onClose={() => { setSettingsFor(undefined); }} />;
}

/** Change Color's send: cmd.login.setColour for a login, null giving it its own colour again. */
export function useSetLoginColour(): (email: string, colour: string | null) => void {
  const set = host.useHostCall("cmd.login.setColour");
  return (email, colour) => void set.call(colour ? { login: email, colour } : { login: email });
}

/** Refresh projects' send: cmd.projects.refresh, saying so on the login. */
export function useRefreshProjects(): (email: string) => void {
  const refresh = host.useHostCall("cmd.projects.refresh");
  return (email) => void refresh.call({ login: email });
}

/** Lock and Unlock's send: cmd.users.lock, which for Unlock clears a hand lock and a weekly-cutoff lock alike. */
export function useLockLogin(): (email: string, locked: boolean) => void {
  const lock = host.useHostCall("cmd.users.lock");
  return (email, locked) => void lock.call({ email, locked });
}

/** Sign in on another machine's send (M.ORCH-T4991): cmd.users.signIn with that machine's gateway name, so the login's browser
 * sign-in opens there and its answer shows under the login. */
export function useSignInOnPeer(): (machine: SidebarMachine, email: string) => void {
  const signIn = host.useHostCall("cmd.users.signIn");
  return (machine, email) => void signIn.call(signInOnPeerParams(machine.nodeId, email));
}

/** Sign in's and Sign in all's sends on this machine (M.ORCH-T4986): cmd.users.signIn for one login, or with no email for every
 * roster account with no login yet. */
export interface LoginSignIns {
  readonly signIn: (email: string) => void;
  readonly signInAll: () => void;
}

/** Tile CLIs' send (M.ORCH-T5115): cmd.cli.tile, which lays the CLIs' own windows out in a grid beside SideBar, pinned ones left where they are. */
export function useTileClis(): (tabIds: readonly string[]) => void {
  const tile = host.useHostCall("cmd.cli.tile");
  const chats = host.useHostState("chats")?.chats;
  return (tabIds) => {
    if (tabIds.length > 0)
      void openChatWindowsOf(tabIds, chats).then(() => tile.call(withPins({ tabIds: [...tabIds] })));
  };
}

const thisMachinesClis = (machines: readonly SidebarMachine[] | undefined, email?: string) =>
  (machines ?? [])
    .filter((m) => m.isThis)
    .flatMap((m) => m.logins)
    .filter((l) => email === undefined || l.email.toLowerCase() === email.toLowerCase())
    .flatMap((l) => l.clis);

/** This machine's terminal CLIs, in the sidebar's order: every login's, or `email`'s alone. */
export const terminalTabsOf = (machines: readonly SidebarMachine[] | undefined, email?: string): string[] =>
  thisMachinesClis(machines, email)
    .filter((c) => c.kind !== "chat")
    .map((c) => c.tabId);

/** The CliLite chats among `chats` (M.ORCH-T5352): the only chats with a window of their own to tile. */
const liteChatIdsOf = (chats: readonly ChatRow[] | undefined): ReadonlySet<string> =>
  new Set((chats ?? []).filter((c) => isLite(c.provider)).map((c) => c.chatId));

/** What Arrange and Tile lay out, in the sidebar's order: this machine's terminal CLIs and CliLite chats (M.ORCH-T5352), every
 * login's or `email`'s alone. Any other chat has no window to tile. */
export const tileTabsOf = (
  machines: readonly SidebarMachine[] | undefined,
  chats: readonly ChatRow[] | undefined,
  email?: string,
): string[] => {
  const lite = liteChatIdsOf(chats);
  return thisMachinesClis(machines, email)
    .filter((c) => c.kind !== "chat" || lite.has(c.tabId))
    .map((c) => c.tabId);
};

/** Opens (or reuses) the own window of every CliLite chat among `tabIds` (M.ORCH-T5352), so cmd.cli.tile finds each by its
 * title; nothing where the shell can't open one. */
export async function openChatWindowsOf(tabIds: readonly string[], chats: readonly ChatRow[] | undefined): Promise<void> {
  const lite = liteChatIdsOf(chats);
  const chatIds = tabIds.filter((id) => lite.has(id));
  const open = orchestratorNative()?.openChatWindow;
  if (chatIds.length > 0 && open) await open(chatIds);
}

/** A login menu's Tile its CLIs: its terminal CLIs and CliLite chats on this machine, and the send. */
export interface LoginTile {
  readonly tabIds: readonly string[];
  readonly run: (tabIds: readonly string[]) => void;
  /** Message its CLIs (M.ORCH-T5129): one message queued on each, delivered as each comes idle. */
  readonly message?: (tabIds: readonly string[]) => void;
  /** Show only this person's CLIs in the tree, or everyone again. */
  readonly only?: { readonly on: boolean; readonly toggle: () => void };
}

/** Broadcast (M.ORCH-T5129): asks for a message and queues it on every one of the CLIs (cmd.prompts.queue), each getting it as
 * soon as it's idle; says how many took it. */
export function useMessageClis(): (tabIds: readonly string[]) => void {
  const queue = host.useHostCall("cmd.prompts.queue");
  return (tabIds) => {
    if (tabIds.length === 0) return;
    void (async () => {
      const text = await prompt({
        title: `Message ${String(tabIds.length)} CLI${tabIds.length === 1 ? "" : "s"}`,
        label: "Queued on each, sent as soon as it's idle",
        confirmLabel: "Queue",
      });
      if (text === null || text.trim() === "") return;
      const result = await queue.call({ sessionIds: [...tabIds], text, images: [] });
      const queued = result?.queued.length ?? 0;
      toast(
        queued === tabIds.length
          ? { kind: "success", message: `Queued on ${String(queued)} CLI${queued === 1 ? "" : "s"}.` }
          : { kind: "warning", message: `Queued on ${String(queued)} of ${String(tabIds.length)}. ${(result?.problems ?? []).join(" ")}` },
      );
    })();
  };
}

/** `email`'s Tile its CLIs, from the sidebar slice. */
export function useLoginTile(email: string): LoginTile {
  const machines = host.useHostState("sidebar")?.machines;
  const chats = host.useHostState("chats")?.chats;
  const on = useCliPrefs().onlyLogin === email.toLowerCase();
  const message = useMessageClis();
  return {
    tabIds: tileTabsOf(machines, chats, email),
    run: useTileClis(),
    message: () => {
      message(terminalTabsOf(machines, email));
    },
    only: {
      on,
      toggle: () => {
        showOnly(on ? null : email);
      },
    },
  };
}

export function useLoginSignIns(): LoginSignIns {
  const signIn = host.useHostCall("cmd.users.signIn");
  return { signIn: (email) => void signIn.call({ email }), signInAll: () => void signIn.call({}) };
}

/**
 * A login's own actions at the top of its menu (M.ORCH-T4986): Start CLIs… (the New CLI dialog on this login, one terminal CLI
 * per repo ticked), Sign in while it's signed out here, and Sign in all. Under another machine a CLI starts from that machine's
 * own UI, so Start CLIs is off there; Sign in there is the peer's own item. The API key has no sign-in.
 */
export function loginActionItems(
  email: string,
  card: Pick<LoginCardEntry, "signedIn" | "locked"> | undefined,
  machine: SidebarMachine | undefined,
  signIns: LoginSignIns,
  tile?: LoginTile,
): MenuItem[] {
  const peer = machine !== undefined && !machine.isThis;
  const signedIn = card?.signedIn ?? false;
  const locked = card?.locked ?? false;
  const apiKey = isApiKey(email);
  const startProblem = peer
    ? `A CLI starts from ${machine.name}'s own UI`
    : !signedIn
      ? "Signed out: sign this login in first"
      : locked
        ? "Locked: it can't open a CLI until it's unlocked again"
        : undefined;
  return [
    {
      id: "login.startClis",
      label: "Start CLIs…",
      enabled: startProblem === undefined,
      toolTip: startProblem ?? "Pick repos and start one terminal CLI on each, on this login",
      onSelect: () => { openNewCliDialog(email); },
    },
    ...(!peer && tile
      ? [{
          id: "login.tileClis",
          label: "Tile its CLIs",
          enabled: tile.tabIds.length > 0,
          toolTip: tile.tabIds.length > 0 ? "Lay this login's CLI windows out side by side beside SideBar" : "No CLI of this login runs here",
          onSelect: () => { tile.run(tile.tabIds); },
        }]
      : []),
    ...(!peer && tile?.message
      ? [{
          id: "login.messageClis",
          label: "Message its CLIs…",
          enabled: tile.tabIds.length > 0,
          toolTip: tile.tabIds.length > 0 ? "Queue one message on every CLI of this login; each gets it as soon as it's idle" : "No CLI of this login runs here",
          onSelect: () => { tile.message?.(tile.tabIds); },
        }]
      : []),
    ...(!peer && tile?.only
      ? [{
          id: "login.only",
          label: tile.only.on ? "Show everyone" : "Show only this person",
          enabled: true,
          toolTip: "The sidebar lists just this person's CLIs until you show everyone again",
          onSelect: () => { tile.only?.toggle(); },
        }]
      : []),
    // Login (M.ORCH-T5244): always offered, signed in or not, so a login whose sign-in went bad is signed in again from here. It
    // starts fresh (never whoever the browser last had) with the email filled, and the login's running CLIs restart onto it.
    ...(!peer && !apiKey
      ? [{
          id: "login.signIn",
          label: "Login",
          enabled: true,
          toolTip: "Sign this account in afresh, its email filled in; its running CLIs restart onto the new sign-in, keeping their conversations",
          onSelect: () => { signIns.signIn(email); },
        }]
      : []),
    // No Sign in all (M.ORCH-T5257): each login has its own Login.
    { type: "separator" as const },
  ];
}

/** The menu's view of another mesh machine a login's card sits under; undefined on this machine's own. */
export const peerOf = (machine: SidebarMachine | undefined, email: string): LoginMenuPeer | undefined =>
  machine && !machine.isThis
    ? {
        name: machine.name,
        online: machine.online,
        signedInThere: machine.logins.find((l) => l.email.toLowerCase() === email.toLowerCase())?.signedInThere ?? false,
      }
    : undefined;

/** The login menu's items for `email`, each choosing what its WPF item does or saying why it can't yet. */
export function loginMenuItems(
  email: string,
  card: (Pick<LoginCardEntry, "signedIn" | "locked"> & { readonly color?: string | null }) | undefined,
  setColour: (email: string, colour: string | null) => void,
  refreshProjects?: (email: string) => void,
  lock?: (email: string, locked: boolean) => void,
  peer?: { readonly machine: SidebarMachine; readonly signIn: (machine: SidebarMachine, email: string) => void },
  signIns?: LoginSignIns,
  tile?: LoginTile,
): MenuItem[] {
  return [
    ...(signIns ? loginActionItems(email, card, peer?.machine, signIns, tile) : []),
    ...loginMenuEntries(card, email, peerOf(peer?.machine, email)).flatMap((entry): MenuItem[] => [
    ...(entry.id === "login.lock" || entry.id === "login.unlock" ? [{ type: "separator" as const }] : []),
    {
      ...entry,
      submenu:
        entry.id === "login.changeColor" && entry.enabled
          ? colourChoices(card?.color).map((choice) => ({
              id: `login.colour.${choice.colour ?? "own"}`,
              label: choice.label,
              type: "checkbox" as const,
              checked: choice.checked,
              onSelect: () => { setColour(email, choice.colour); },
            }))
          : undefined,
      onSelect:
        entry.id === "login.userSettings"
          ? () => { openUserSettings(email); }
          : entry.id === "login.openProject"
            ? () => { openOpenProjectDialog(email); }
            : entry.id === "login.refreshProjects" && refreshProjects
              ? () => { refreshProjects(email); }
              : entry.id === "login.discoverProjects"
                ? openDiscoverProjects
                : (entry.id === "login.lock" || entry.id === "login.unlock") && lock
                  ? () => { lock(email, entry.id === "login.lock"); }
                  : entry.id === "login.signInThere" && peer
                    ? () => { peer.signIn(peer.machine, email); }
                    : undefined,
    },
  ]),
  ];
}

/** A login card's "⋯": WPF's LoginTreeMoreButton, the same menu the row's right-click opens. */
export function LoginMenu({
  email,
  name,
  card,
  machine,
}: {
  readonly email: string;
  readonly name: string;
  readonly card: LoginCardEntry | undefined;
  readonly machine?: SidebarMachine;
}) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const setColour = useSetLoginColour();
  const refreshProjects = useRefreshProjects();
  const lock = useLockLogin();
  const signIn = useSignInOnPeer();
  const signIns = useLoginSignIns();
  const tile = useLoginTile(email);
  const stop = (event: MouseEvent) => { event.stopPropagation(); };
  return (
    <span className="orch-login-card__more" onClick={stop} onMouseDown={stop}>
      <IconButton
        ref={anchor}
        icon={"⋯"}
        label={`More actions for ${name}`}
        title="Start CLIs, Tile its CLIs, Sign in, Open Project, Refresh and Discover projects, User Settings, Change Color, Lock or Unlock"
        onClick={() => { setOpen((was) => !was); }}
      />
      <Menu items={loginMenuItems(email, card, setColour, refreshProjects, lock, machine && { machine, signIn }, signIns, tile)} anchor={anchor} open={open} onClose={() => { setOpen(false); }} label={`${name}'s login`} align="end" />
    </span>
  );
}
