import { confirm, ContextMenu, toast, type MenuItem } from "@mindattic/electron-react";
import type { ResultOf } from "@mindattic/electron-bridge/contract";
import type contract from "@mindattic/orchestrator-contract";
import { useEffect, useState } from "react";
import { isApiKey, liteProvider, loginChoices, loginProblem, type LoginCard } from "../dialogs/newCli";
import { host } from "../host";
import { agoLabel } from "./cliActivity";
import "./quicksaves.css";

export type QuicksaveHandoff = ResultOf<typeof contract, "cmd.sessions.quicksaves">[number];

/** How often the list is read again while the sidebar is up. */
const REFRESH_MS = 30_000;

/** A handoff's heading: its alias and code, or its code alone, as /quicksaves heads its blocks. */
export const handoffLabel = (handoff: QuicksaveHandoff): string =>
  handoff.alias ? `${handoff.alias} · ${handoff.code}` : handoff.code;

/** The cmd.cli.new that resumes `handoff` on `login`: a terminal Claude CLI in its repo running /quickload, or on the API key a
 * CliLite chat there (only ever picked by hand), which has no slash commands and is told to read the handoff file instead. */
export const quickloadParams = (handoff: QuicksaveHandoff, login: string) => ({
  login,
  repo: handoff.repoPath,
  openWindow: true,
  ...(isApiKey(login)
    ? {
        prompt: `Read the handoff file ${handoff.file} and resume the work it describes, exactly where it left off.`,
        provider: liteProvider,
        kind: "chat" as const,
      }
    : { prompt: `/quickload ${handoff.code}`, kind: "terminal" as const }),
});

/** Delete: asks once, then retires the handoff (the runner's consume), which the list's next read drops. */
export const deleteItem = (handoff: QuicksaveHandoff, remove: () => void): MenuItem => ({
  id: "quicksave.delete",
  label: "Delete",
  toolTip: `Retire ${handoff.code}: it leaves this list, /quicksaves and /quickload (filed under the registry's consumed folder, not destroyed)`,
  onSelect: remove,
});

/** Open in CLI as: every login, the people first and the API key (as a CliLite) last, one that can't start a CLI greyed. */
export function openAsItems(handoff: QuicksaveHandoff, logins: readonly LoginCard[], open: (login: string) => void): MenuItem[] {
  return [
    {
      id: "quicksave.openAs",
      type: "submenu" as const,
      label: "Open in CLI as",
      toolTip: `Start a CLI in ${handoff.repo} on the login picked and resume ${handoff.code} in it (/quickload, or for the API key a prompt to read its handoff file)`,
      submenu: loginChoices(logins).map((login) => {
        const why = loginProblem(login);
        return {
          id: `quicksave.openAs.${login.email}`,
          label: isApiKey(login.email) ? `${login.displayName} (CliLite)` : login.displayName,
          enabled: why === undefined,
          toolTip: why ?? login.email,
          onSelect: () => {
            open(login.email);
          },
        };
      }),
    },
  ];
}

/**
 * The sidebar's Quicksaves (M.ORCH-T5385): the newest pending /quicksave handoffs on this machine, as /quicksaves lists them,
 * each with its alias or code, repo, age and description. A row's right-click Open in CLI as starts a CLI on the login picked in
 * that handoff's repo and runs /quickload on it. Closed until opened; absent while none is pending.
 */
/** Handoff codes whose start hasn't answered yet: a second pick of one is ignored. */
const pending = new Set<string>();

export function QuicksavesPanel() {
  const list = host.useHostCall("cmd.sessions.quicksaves");
  const start = host.useHostCall("cmd.cli.new");
  const retire = host.useHostCall("cmd.sessions.deleteQuicksave");
  const logins = host.useHostState("logins")?.logins ?? [];
  const [handoffs, setHandoffs] = useState<readonly QuicksaveHandoff[]>([]);
  const [now, setNow] = useState(() => Date.now());

  // Bumped after a Delete so the list is read again at once.
  const [reads, setReads] = useState(0);

  useEffect(() => {
    let live = true;
    const read = () => {
      void list.call({}).then((rows) => {
        if (!live || !rows) return;
        setHandoffs(rows);
        setNow(Date.now());
      });
    };
    read();
    const timer = setInterval(read, REFRESH_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
    // Read on mount, on the timer and after a Delete; the call's own state changing doesn't.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reads]);

  if (handoffs.length === 0) return null;

  const open = (handoff: QuicksaveHandoff, login: string) => {
    if (pending.has(handoff.code)) return;
    pending.add(handoff.code);
    void start
      .call(quickloadParams(handoff, login))
      .then((ok) => {
        if (ok !== true)
          toast({ kind: "warning", title: "Not started", message: `${handoff.repo} didn't open on ${login}; the log says why.` });
      })
      .catch((error: unknown) => {
        toast({ kind: "error", title: "Not started", message: error instanceof Error ? error.message : String(error) });
      })
      .finally(() => pending.delete(handoff.code));
  };

  const remove = async (handoff: QuicksaveHandoff) => {
    const ok = await confirm({
      title: "Delete quicksave?",
      message: `Delete ${handoffLabel(handoff)} (${handoff.repo})? It leaves this list, /quicksaves and /quickload. It is filed under the registry's consumed folder, not destroyed.`,
      confirmLabel: "Delete",
    });
    if (!ok) return;
    try {
      await retire.call({ code: handoff.code });
    } catch (error: unknown) {
      toast({ kind: "error", title: "Not deleted", message: error instanceof Error ? error.message : String(error) });
    }
    setReads((n) => n + 1);
  };

  return (
    <details className="orch-quicksaves">
      <summary>{`Quicksaves (${String(handoffs.length)})`}</summary>
      <ul className="orch-quicksaves__list">
        {handoffs.map((handoff) => (
          <li key={handoff.code}>
            <ContextMenu
              native
              className="orch-quicksaves__item"
              items={[
                ...openAsItems(handoff, logins, (login) => {
                  open(handoff, login);
                }),
                deleteItem(handoff, () => {
                  void remove(handoff);
                }),
              ]}
              label={handoffLabel(handoff)}
              title={`${handoff.description}\nRight-click: Open in CLI as, Delete`}
            >
              <span className="orch-quicksaves__head">
                <span className="orch-quicksaves__label">{handoffLabel(handoff)}</span>
                <span className="orch-quicksaves__repo">{handoff.repo}</span>
                <span className="orch-quicksaves__ago">{agoLabel(handoff.updatedAt, now)}</span>
              </span>
              <span className="orch-quicksaves__description">{handoff.description}</span>
            </ContextMenu>
          </li>
        ))}
      </ul>
    </details>
  );
}
