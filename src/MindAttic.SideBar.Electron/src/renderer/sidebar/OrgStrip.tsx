import { Chip } from "@mindattic/electron-react";
import { host } from "../host";

/**
 * WPF's org switcher above the logins: every org's pill, the default first, the one shown pressed, each with its waiting
 * count. Pressing another org's pill shows it (cmd.orgs.switch, run by Core, M.ORCH-T4044). Above the pills, the Team's
 * claude.ai usage credits and when they expire (M.ORCH-T5367), shown even with one org.
 */
export function OrgStrip() {
  const orgs = host.useHostState("orgs");
  const switchOrg = host.useHostCall("cmd.orgs.switch");
  if (!orgs) return null;
  const credits = orgs.usageCredits ? (
    <span
      className="orch-sidebar-row__muted orch-org-strip__credits"
      title={`Team usage credits, spent by a seat past its plan limit (balance and expiry are set in Settings > Budget): ${orgs.usageCredits}`}
    >
      {orgs.usageCredits}
    </span>
  ) : null;
  if (!orgs.hasOrgs) return credits && <div className="orch-org-strip">{credits}</div>;
  return (
    <div className="orch-org-strip" role="group" aria-label="Organizations">
      {credits}
      {orgs.orgs.map((org) => (
        <Chip
          key={org.id}
          selectable
          selected={org.id === orgs.selectedId}
          title={org.tip || org.summary || undefined}
          onSelectedChange={(selected) => {
            if (selected && org.id !== orgs.selectedId) void switchOrg.call({ orgId: org.id });
          }}
        >
          {org.badge ? `${org.name} ${org.badge}` : org.name}
        </Chip>
      ))}
    </div>
  );
}
