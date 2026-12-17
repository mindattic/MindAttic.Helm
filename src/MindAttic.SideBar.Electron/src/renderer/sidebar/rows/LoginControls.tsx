import type { MouseEvent } from "react";
import { host } from "../../host";
import { cardOf } from "../loginCards";
import { LoginMenu } from "../LoginMenu";
import type { Elbow, SidebarLogin, SidebarMachine } from "../sidebarNodes";

/** Keeps a press on a control from reaching the row. */
const hold = (event: MouseEvent) => {
  event.stopPropagation();
};

/** A login's third line (M.ORCH-T5406, M.ORCH-T5410), under its name and bars and its cutoff chart: its chevron (opens and closes its CLIs), then "⋯", its menu. */
export function LoginControls({
  machine,
  login,
  elbow,
}: {
  readonly machine: SidebarMachine;
  readonly login: SidebarLogin;
  readonly elbow: Elbow;
}) {
  const card = cardOf(host.useHostState("logins"), login.email);
  const setExpanded = host.useHostCall("cmd.sidebar.setExpanded");
  const open = login.expanded;
  return (
    <span className="orch-sidebar-row orch-login-controls">
      <span className={`orch-elbow orch-elbow--pass${elbow === "none" ? " orch-elbow--blank" : ""}`} aria-hidden />
      <button
        type="button"
        className={`orch-login-controls__chevron${open ? " orch-login-controls__chevron--open" : ""}`}
        aria-expanded={open}
        aria-label={open ? `Collapse ${login.name}'s CLIs` : `Expand ${login.name}'s CLIs`}
        title={open ? "Collapse" : "Expand"}
        onMouseDown={hold}
        onClick={(event) => {
          event.stopPropagation();
          void setExpanded.call({ machine: machine.nodeId, login: login.email, expanded: !open });
        }}
      />
      <LoginMenu email={login.email} name={login.name} card={card} machine={machine} />
    </span>
  );
}
