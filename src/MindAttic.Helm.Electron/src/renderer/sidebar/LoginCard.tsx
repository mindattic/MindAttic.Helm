import { Avatar, Badge, ContextMenu } from "@mindattic/electron-react";
import { host } from "../host";
import { useNow } from "../live/LiveActivity";
import { tabStatusKind } from "../theme/variants";
import { LoginMenu, loginMenuItems, useLockLogin, useRefreshProjects, useSetLoginColour, useSignInOnPeer } from "./LoginMenu";
import { cardOf, chartOf } from "./loginCards";
import type { SidebarLogin, SidebarMachine } from "./sidebarNodes";
import { NoFiveHourWindow, UsageBar } from "./UsageBar";
import "./loginCard.css";

/**
 * A login's card in the tree, as WPF's login tree header: its colour, its lock or off badge, its name and the last remote
 * start's or stop's answer, its weekly and 5-hour bars (from the logins slice, each tip with its reset countdown, ticking
 * here, and the login's own cutoff from the charts slice) and its menu, on "⋯" and on a right click. Under another mesh machine
 * the menu can sign the login in there (M.ORCH-T4991); the machine is `machine`, else the sidebar slice's machine holding this row.
 */
export function LoginCard({ login, machine }: { readonly login: SidebarLogin; readonly machine?: SidebarMachine }) {
  const sidebar = host.useHostState("sidebar");
  const under = machine ?? sidebar?.machines.find((m) => m.logins.includes(login));
  const signIn = useSignInOnPeer();
  const card = cardOf(host.useHostState("logins"), login.email);
  const chart = chartOf(host.useHostState("charts")?.charts, login.email);
  const nowMs = useNow();
  // WPF's UsageSigmaLabel/UsageLambdaLabel (M.ORCH-T4923): Σ and λ unless the setting turns them off.
  const symbols = host.useHostState("preferences")?.symbolTabLabels !== false;
  const setColour = useSetLoginColour();
  const refreshProjects = useRefreshProjects();
  const lock = useLockLogin();
  const tip = [login.statusWord, login.said].filter(Boolean).join(" · ");
  return (
    <ContextMenu
      className={login.off ? "orch-sidebar-row orch-login-card orch-sidebar-row--dim" : "orch-sidebar-row orch-login-card"}
      items={loginMenuItems(login.email, card, setColour, refreshProjects, lock, under && { machine: under, signIn })}
      label={`${login.name}'s login`}
      title={tip || undefined}
    >
      <Avatar name={login.name} size="xs" square title={tip || login.name} aria-hidden className="orch-sidebar-login__icon" />
      {login.locked && <Badge kind={tabStatusKind("locked")} label={login.statusWord || "Locked"} />}
      {!login.locked && login.off && <Badge kind={tabStatusKind("idle")} label={login.statusWord || "Off"} />}
      <span className="orch-sidebar-row__label orch-sidebar-login__name">{login.name}</span>
      {login.said && <span className="orch-sidebar-row__muted orch-sidebar-row__note">{login.said}</span>}
      {login.showBars && card && (
        <span className="orch-login-card__bars">
          <UsageBar label={symbols ? "Σ" : "wk"} what="Weekly" window={card.weekly} cutoff={chart?.weeklyCutoffPercent} nowMs={nowMs} pace={card.weeklyPace} />
          {card.weeklyPace.noFiveHourWindow ? (
            <NoFiveHourWindow />
          ) : (
            chart?.fiveHour !== null && <UsageBar label={symbols ? "λ" : "5h"} what="5-hour" window={card.fiveHour} cutoff={chart?.fiveHourCutoffPercent} nowMs={nowMs} />
          )}
        </span>
      )}
      {card?.apiSpend && (
        <span className="orch-sidebar-row__muted orch-login-card__spend" title="Today's spend on the API key">
          {card.apiSpend}
        </span>
      )}
      <LoginMenu email={login.email} name={login.name} card={card} machine={under} />
    </ContextMenu>
  );
}
