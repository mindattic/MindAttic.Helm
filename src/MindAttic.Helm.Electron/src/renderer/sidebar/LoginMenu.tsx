import { IconButton, Menu, type MenuItem } from "@mindattic/electron-react";
import { useRef, useState, useSyncExternalStore, type MouseEvent } from "react";
import { openDiscoverProjects, openOpenProjectDialog } from "../dialogs/OpenProjectDialog";
import { UserSettingsModal } from "../people/UserSettingsModal";
import { host } from "../host";
import { colourChoices, loginMenuEntries, signInOnPeerParams, type LoginCardEntry, type LoginMenuPeer } from "./loginCards";
import type { SidebarMachine } from "./sidebarNodes";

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
): MenuItem[] {
  return loginMenuEntries(card, email, peerOf(peer?.machine, email)).flatMap((entry): MenuItem[] => [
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
  ]);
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
  const stop = (event: MouseEvent) => { event.stopPropagation(); };
  return (
    <span className="orch-login-card__more" onClick={stop} onMouseDown={stop}>
      <IconButton
        ref={anchor}
        icon={"⋯"}
        label={`More actions for ${name}`}
        title="Open Project, Refresh and Discover projects, User Settings, Change Color, Lock or Unlock"
        onClick={() => { setOpen((was) => !was); }}
      />
      <Menu items={loginMenuItems(email, card, setColour, refreshProjects, lock, machine && { machine, signIn })} anchor={anchor} open={open} onClose={() => { setOpen(false); }} label={`${name}'s login`} align="end" />
    </span>
  );
}
