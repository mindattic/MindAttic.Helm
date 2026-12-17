import type { MouseEvent, ReactNode } from "react";
import { host } from "../../host";
import { allocateOf } from "../../pacing/pacing";
import { loginAllocateMark, loginGoalMark, loginPaceMark, type LoginMark } from "../cliMarks";
import { cardOf } from "../loginCards";
import { LoginMenu } from "../LoginMenu";
import type { Elbow, SidebarLogin, SidebarMachine } from "../sidebarNodes";

/** Keeps a press on a control from reaching the row. */
const hold = (event: MouseEvent) => {
  event.stopPropagation();
};

/** One icon on the line: a button when it does something, else a note that says itself in its tip. */
function Control({
  mark,
  name,
  className,
  onClick,
  children,
}: {
  readonly mark: LoginMark;
  readonly name: string;
  readonly className: string;
  readonly onClick?: () => void;
  readonly children: ReactNode;
}) {
  const classes = `orch-login-controls__icon ${className}${mark.on ? " orch-login-controls__icon--on" : ""}`;
  if (!onClick)
    return (
      <span className={classes} role="img" title={mark.tip} aria-label={`${name}: ${mark.tip}`}>
        {children}
      </span>
    );
  return (
    <button
      type="button"
      className={classes}
      title={mark.tip}
      aria-label={`${name}: ${mark.tip}`}
      aria-pressed={mark.on}
      onMouseDown={hold}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
    >
      {children}
    </button>
  );
}

/** A walking figure, upright while paced, slumped while held or unpaced. */
function WalkerIcon({ upright }: { readonly upright: boolean }) {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
      <g fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        {upright ? (
          <>
            <circle cx="8.6" cy="2.6" r="1.5" />
            <path d="M8.2 5 7.4 9.6M8 5.8l2.2 2M8 5.8 5.8 7.4M7.4 9.6 9.6 14M7.4 9.6 5.6 14" />
          </>
        ) : (
          <>
            <circle cx="10.8" cy="5.8" r="1.5" />
            <path d="M9.4 7 6.8 10.2M8.8 7.6l.4 3.2M8.8 7.6l-1 3.2M6.8 10.2 8 14M6.8 10.2 5.6 14" />
          </>
        )}
      </g>
    </svg>
  );
}

/** A hamster in its wheel; the spokes turn while /allocate runs. */
function HamsterWheelIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
      <g fill="none" stroke="currentColor" strokeLinecap="round">
        <path d="M5.2 15 8 7.5l2.8 7.5" strokeWidth="1.2" />
        <circle cx="8" cy="7.5" r="6.5" strokeWidth="1.3" />
        <g className="orch-login-controls__spokes" strokeWidth="0.8">
          <path d="M8 1v13M1.5 7.5h13M3.4 2.9l9.2 9.2M12.6 2.9l-9.2 9.2" />
        </g>
      </g>
      <ellipse cx="8" cy="11.9" rx="2.3" ry="1.3" fill="currentColor" />
      <circle cx="9.9" cy="11.1" r="0.7" fill="currentColor" />
    </svg>
  );
}

/** A face at a checkered finish line. */
function FinishFaceIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
      <g fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round">
        <path d="M12.5 1.5v13" />
        <circle cx="6" cy="9.5" r="4.3" />
        <path d="M4.2 10.8a2.2 2.2 0 0 0 3.6 0" />
      </g>
      <rect x="12.5" y="1.5" width="1.75" height="1.5" fill="currentColor" />
      <rect x="14.25" y="3" width="1.75" height="1.5" fill="currentColor" />
      <circle cx="4.6" cy="8.6" r="0.6" fill="currentColor" />
      <circle cx="7.4" cy="8.6" r="0.6" fill="currentColor" />
    </svg>
  );
}

/**
 * A login's third line (M.ORCH-T5406), under its name and bars and its cutoff chart: its chevron (opens and closes its CLIs),
 * its pacing walker, its /allocate wheel (a click turns /allocate on or off in all its CLIs) and its goal face, each drawn from
 * its CLIs' own marks (cliMarks.ts) and saying itself in its tip, then "⋯", its menu.
 */
export function LoginControls({
  machine,
  login,
  elbow,
}: {
  readonly machine: SidebarMachine;
  readonly login: SidebarLogin;
  readonly elbow: Elbow;
}) {
  const unattended = host.useHostState("unattended");
  const tabs = host.useHostState("tabs");
  const card = cardOf(host.useHostState("logins"), login.email);
  const setExpanded = host.useHostCall("cmd.sidebar.setExpanded");
  const setAllocate = host.useHostCall("cmd.allocate.set");
  const paceLogin = unattended?.logins.find((l) => l.email.toLowerCase() === login.email.toLowerCase());
  const allocations = login.clis.flatMap((cli) => allocateOf(unattended, cli.tabId) ?? []);
  const pace = loginPaceMark(
    unattended,
    paceLogin,
    login.clis.map((cli) => ({ heldText: cli.heldText, unthrottled: allocateOf(unattended, cli.tabId)?.unthrottled ?? false })),
  );
  const allocate = loginAllocateMark(allocations, unattended?.allocateOn ?? false);
  const tabsOf = new Map(tabs?.logins.flatMap((each) => each.tabs).map((tab) => [tab.id, tab]));
  const goal = loginGoalMark(login.clis.map((cli) => tabsOf.get(cli.tabId)?.goal));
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
      {pace && (
        <Control mark={pace} name="Pacing" className="orch-login-controls__pace">
          <WalkerIcon upright={pace.on} />
        </Control>
      )}
      <Control
        mark={allocate}
        name="Allocate"
        className="orch-login-controls__allocate"
        onClick={
          allocations.length && !setAllocate.loading
            ? () => {
                void setAllocate.call({ sessionIds: allocations.map((cli) => cli.sessionId), on: allocate.turnOn });
              }
            : undefined
        }
      >
        <HamsterWheelIcon />
      </Control>
      <Control mark={goal} name="Goal" className="orch-login-controls__goal">
        <FinishFaceIcon />
      </Control>
      <LoginMenu email={login.email} name={login.name} card={card} machine={machine} />
    </span>
  );
}
