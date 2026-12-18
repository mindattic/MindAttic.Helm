import { Badge, ContextMenu } from "@mindattic/electron-react";
import { isApiKey } from "../dialogs/newCli";
import { host } from "../host";
import { useNow } from "../live/LiveActivity";
import { tabStatusKind } from "../theme/variants";
import { loginWindowsOf, windowsFact } from "../people/people";
import { LoginMenu, loginMenuItems, useLockLogin, useLoginSignIns, useLoginTile, useRefreshProjects, useSetLoginColour, useSignInOnPeer, useUsageCredits } from "./LoginMenu";
import { cardOf, chartOf } from "./loginCards";
import type { SidebarLogin, SidebarMachine } from "./sidebarNodes";
import { UsageBar } from "./UsageBar";
import { UsageEnd } from "../terminal/UsageStrip";
import "./loginCard.css";
import { waitingCountOf } from "./finder";
import { useSnoozedIds } from "./cliPrefs";

/**
 * A login's card in the tree, as WPF's login tree header: its colour, its lock or off badge, its name and the last remote
 * start's or stop's answer, under them its weekly and 5-hour bars each with its percent and the time to its reset (M.ORCH-T5112;
 * from the logins slice, each tip with
 * its reset countdown, ticking here, and the login's own cutoff from the charts slice) and its menu, on "⋯" and on a right click.
 * Under another mesh machine the menu can sign the login in there (M.ORCH-T4991); the machine is `machine`, else the sidebar
 * slice's machine holding this row.
 * On this machine it says whether the login is signed in, and its CLI count with how many have their own window open; its menu
 * starts with Start CLIs… (the many-repos New CLI dialog), Sign in while signed out, and Sign in all (M.ORCH-T4986).
 */
export function LoginCard({
  login,
  machine,
  bars = true,
}: {
  readonly login: SidebarLogin;
  readonly machine?: SidebarMachine;
  /** False to leave the weekly and 5-hour bars off. */
  readonly bars?: boolean;
}) {
  const sidebar = host.useHostState("sidebar");
  const under = machine ?? sidebar?.machines.find((m) => m.logins.includes(login));
  const signIn = useSignInOnPeer();
  const card = cardOf(host.useHostState("logins"), login.email);
  const setColour = useSetLoginColour();
  const refreshProjects = useRefreshProjects();
  const lock = useLockLogin();
  const signIns = useLoginSignIns();
  const tile = useLoginTile(login.email);
  const usageCredits = useUsageCredits();
  const here = under === undefined || under.isThis;
  // Every CLI the sidebar lists under this person counts, chats too (M.ORCH-T5135); the tabs slice only has terminals.
  const windows = { ...loginWindowsOf(host.useHostState("tabs"), login.email), clis: login.clis.length };
  const waitingCount = waitingCountOf(login.clis, useSnoozedIds());
  const signedIn = card?.signedIn ?? false;
  const credits = card?.usageCredits?.running ? card.usageCredits : null;
  const creditsWord = credits
    ? `Running into usage credits: $${credits.spentUsd.toFixed(2)} / ${typeof credits.stopUsd === "number" ? `$${String(credits.stopUsd)}` : "balance"}`
    : "";
  const tip = [
    login.statusWord,
    creditsWord,
    login.said,
    ...(here ? [signedIn ? "Signed in" : "Signed out", ...(login.locked ? ["Locked"] : []), windowsFact(windows)] : []),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <ContextMenu
      native
      className={login.off ? "orch-sidebar-row orch-login-card orch-sidebar-row--dim" : "orch-sidebar-row orch-login-card"}
      items={loginMenuItems(login.email, card, setColour, refreshProjects, lock, under && { machine: under, signIn }, signIns, tile, usageCredits)}
      label={`${login.name}'s login`}
      title={tip || undefined}
    >
      {/* No avatar (M.ORCH-T5253): the name follows the chevron. */}
      <span className="orch-login-card__body">
        <span className="orch-login-card__top">
          {!login.locked && !login.off && credits && <Badge kind={tabStatusKind("busy")} label={creditsWord} />}
          {!login.locked && login.off && <Badge kind={tabStatusKind("idle")} label={login.statusWord || "Off"} />}
          <span className="orch-sidebar-row__label orch-sidebar-login__name">{login.name}</span>
          {/* Locked (M.ORCH-T5233): a small bare lock after the name, no badge circle, sized to sit inside the name's line. */}
          {login.locked && (
            <span className="orch-login-card__lock" role="img" aria-label={login.statusWord || "Locked"} title={login.statusWord || "Locked"}>
              {"\u{1F512}"}
            </span>
          )}
          {/* Disconnected (M.ORCH-T5244): signed out here, a broken link after the name; its menu's Login signs it in again. */}
          {here && card && !signedIn && !isApiKey(login.email) && (
            <span className="orch-login-card__disconnected" role="img" aria-label="Signed out" title="Signed out: right-click > Login to sign in again">
              <BrokenLinkIcon />
            </span>
          )}
          {login.said && <span className="orch-sidebar-row__muted orch-sidebar-row__note">{login.said}</span>}
          {/* No counters by the name (M.ORCH-T5256): its CLIs and windows are in the row's tooltip. */}
          {here && waitingCount > 0 && (
            <span className="orch-login-card__waiting" title="CLIs waiting on you">
              {`${String(waitingCount)} waiting`}
            </span>
          )}
          {card?.apiSpend && (
            <span className="orch-sidebar-row__muted orch-login-card__spend" title="Today's spend on the API key">
              {card.apiSpend}
            </span>
          )}
        </span>
        {bars && login.showBars && <LoginBars email={login.email} />}
        {/* The Team plan's monthly API credit (M.ORCH-T5356): credit, spent, left, next deposit, on the API key's card. */}
        {card?.teamCredit && (
          <span
            className="orch-sidebar-row__muted orch-login-card__credit"
            title={`Team API credit this cycle, spent before purchased credit: ${card.teamCredit}`}
          >
            {card.teamCredit}
          </span>
        )}
      </span>
      <LoginMenu email={login.email} name={login.name} card={card} machine={under} />
    </ContextMenu>
  );
}

/** A login's weekly and 5-hour bars, each with its percent and the time to its reset (M.ORCH-T5112). */
function LoginBars({ email }: { readonly email: string }) {
  const card = cardOf(host.useHostState("logins"), email);
  const chart = chartOf(host.useHostState("charts")?.charts, email);
  const nowMs = useNow();
  // WPF's UsageSigmaLabel/UsageLambdaLabel (M.ORCH-T4923): Σ and λ unless the setting turns them off.
  const symbols = host.useHostState("preferences")?.symbolTabLabels !== false;
  if (!card) return null;
  return (
    <span className="orch-login-card__bars">
      <UsageBar label={symbols ? "Σ" : "wk"} what="Weekly" window={card.weekly} cutoff={chart?.weeklyCutoffPercent} nowMs={nowMs} pace={card.weeklyPace} percent reset />
      {/* No 5-hour window (an Ultra login, M.ORCH-T5267): no words for it, and the weekly bar takes the whole line. */}
      {!card.weeklyPace.noFiveHourWindow && (
        <UsageBar label={symbols ? "λ" : "5h"} what="5-hour" window={card.fiveHour} cutoff={chart?.fiveHourCutoffPercent} nowMs={nowMs} percent reset />
      )}
    </span>
  );
}

/** A person's header in the Pacing pane (M.ORCH-T5414): their name at the left and their chart's projected percent at the right
 * of one line (M.ORCH-T5456), their cutoff chart in the rows under it; their bars are on their row in Users (M.ORCH-T5415). */
export function PacingHeader({ login }: { readonly login: SidebarLogin }) {
  const weeklyOnly = cardOf(host.useHostState("logins"), login.email)?.weeklyPace.noFiveHourWindow === true;
  return (
    <span className={login.off ? "orch-sidebar-row orch-login-card orch-sidebar-row--dim" : "orch-sidebar-row orch-login-card"} title={login.statusWord || undefined}>
      <span className="orch-login-card__body">
        <span className="orch-login-card__top orch-pacing-header__top">
          <span className="orch-sidebar-row__label orch-sidebar-login__name">{login.name}</span>
          {!isApiKey(login.email) && <UsageEnd login={login.email} weeklyOnly={weeklyOnly} className="orch-usage-side orch-pacing-header__end" />}
        </span>
      </span>
    </span>
  );
}

/** A broken chain link (M.ORCH-T5244): a login signed out here. Drawn, since the icon font doesn't load in the sidebar. */
function BrokenLinkIcon() {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" focusable="false">
      <g fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
        <path d="M6.5 9.5 4.8 11.2a2.1 2.1 0 0 1-3-3L3.5 6.5" />
        <path d="M9.5 6.5l1.7-1.7a2.1 2.1 0 0 1 3 3L12.5 9.5" />
        <path d="M5.5 2v2M2 5.5h2M10.5 14v-2M14 10.5h-2" />
      </g>
    </svg>
  );
}
