import type { CSSProperties } from "react";
import type { SidebarMachine } from "../sidebarNodes";
import { waitingCountOf } from "../finder";
import { useSnoozedIds } from "../cliPrefs";

/** A machine's header: its presence colour, name, and why it is greyed or what it notes, as WPF's mesh section header. */
export function MachineRow({ machine }: { readonly machine: SidebarMachine }) {
  const dim = !machine.online || machine.problem !== null;
  // M.ORCH-T5130: how many of this PC's CLIs wait on you, across everyone.
  const waiting = waitingCountOf(
    machine.logins.flatMap((login) => login.clis),
    useSnoozedIds(),
  );
  const note = machine.problem ?? machine.note ?? machine.mirror;
  const colour = { ["--orch-machine-colour" as string]: machine.colour ?? "var(--ma-muted)" } as CSSProperties;
  return (
    <span className={dim ? "orch-sidebar-row orch-sidebar-row--dim" : "orch-sidebar-row"} title={note ?? undefined}>
      <span className="orch-sidebar-machine__dot" style={colour} aria-hidden />
      <span className="orch-sidebar-row__label orch-sidebar-machine__name">{machine.name}</span>
      {machine.isThis && <span className="orch-sidebar-row__muted">this PC</span>}
      {machine.isThis && waiting > 0 && (
        <span
          className="orch-machine-waiting"
          title="CLIs waiting on you, across everyone"
        >{`${String(waiting)} waiting`}</span>
      )}
      {note && <span className="orch-sidebar-row__muted orch-sidebar-row__note">{note}</span>}
    </span>
  );
}
