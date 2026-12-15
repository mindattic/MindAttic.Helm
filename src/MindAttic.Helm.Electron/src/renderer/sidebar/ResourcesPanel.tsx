import { ProgressBar } from "@mindattic/electron-react";
import { host } from "../host";
import { bandTone } from "./loginCards";
import { machineTint, resourceBars, usedBand } from "./sidebarNodes";

/**
 * The machines' Resources (M.ORCH-T4907), a component of its own under the sidebar tree as the old dashboard's Resources block
 * was under its users: each machine's bars in that machine's tint, this machine's drives then RAM, another machine's RAM. Each
 * bar is the kit's ProgressBar with its label before and its free space after, lined up by the list's column widths. A machine's
 * own bars sit in its own collapsible container with its Users (WPF's single per-machine MaPanel, M.LNCH-T257): collapsed in the
 * tree above, its Resources fold away with it rather than staying visible on their own.
 */
export function ResourcesPanel() {
  const slice = host.useHostState("sidebar");
  const stats = host.useHostState("hostStats");
  const machines = slice?.machines ?? [];
  const names = machines.map((machine) => machine.name);
  const groups = machines
    // This machine only for now (owner's ask, M.ORCH-T5117): a peer's figures (Omni) can't be read reliably yet.
    .filter((machine) => machine.expanded && machine.isThis)
    .map((machine) => ({ machine, bars: resourceBars(machine, stats) }))
    .filter((group) => group.bars.length > 0);
  if (groups.length === 0) return null;
  return (
    <section className="orch-resources" aria-label="Resources">
      {groups.map(({ machine, bars }) => (
        <div
          key={machine.nodeId}
          className="orch-resources__machine"
          style={{ ["--orch-machine-tint" as string]: machineTint(machine.name, names) }}
        >
          <div className="orch-resources__heading">
            Resources{groups.length > 1 && <span className="orch-resources__where"> · {machine.name}</span>}
          </div>
          {bars.map((bar) => (
            <ProgressBar
              key={bar.label}
              className="orch-resources__bar"
              value={Math.min(100, Math.max(0, bar.usedPercent ?? 0))}
              tone={bandTone(usedBand(bar.usedPercent))}
              label={`${bar.label} ${bar.text}`}
              before={bar.label}
              after={bar.text}
            />
          ))}
        </div>
      ))}
    </section>
  );
}
